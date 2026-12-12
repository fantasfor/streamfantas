/**
 * 0.10.1: áudio das vozes online do TTS. GET /tts?l=<idioma>&t=<texto>[&v=az:<voz>]
 *
 * O navegador (site e OBS) não consegue pedir a voz direto: a StreamElements passou a exigir chave e o Google
 * Tradutor recusa pedidos vindos de outros sites. Então o Worker pede ao serviço de voz do Google Tradutor
 * (sem chave) e devolve o MP3. Só o texto vai para o Google, sem nome nem conta.
 * Cada resposta fica 1 dia no cache da Cloudflare (o mesmo texto na mesma voz não pede de novo).
 *
 * 0.10.5: vozes com nome (Microsoft Azure, "az:pt-BR-FranciscaNeural"...). Ficam DESLIGADAS até existirem os
 * segredos AZURE_SPEECH_KEY e AZURE_SPEECH_REGION no Worker. Sem eles, ou se a Azure falhar (limite grátis do mês,
 * chave errada), a resposta é a voz do Google do mesmo idioma (l=): o alerta nunca fica mudo.
 * GET /tts/info -> { azure: true|false } (o site usa para mostrar ou esconder as vozes com nome).
 */
import { TTS_VOICES, TTS_CHUNK } from '../../assets/js/tts.js';

const LANGS = new Set(TTS_VOICES.filter((v) => v.id.startsWith('g:') || v.az).map((v) => v.lang));
const AZ_VOICES = new Set(TTS_VOICES.filter((v) => v.az).map((v) => v.id));
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };

const fail = (status, error) => new Response(JSON.stringify({ ok: false, error }), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...HEADERS },
});

/** As vozes com nome estão ligadas? (os dois segredos existem e a região tem formato válido) */
export function azureOn(env) {
  return Boolean(env && env.AZURE_SPEECH_KEY && /^[a-z0-9]{3,30}$/.test(String(env.AZURE_SPEECH_REGION || '')));
}

const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Pede o áudio à Azure. -> ArrayBuffer (MP3) ou null se não deu. */
async function azureSpeak(env, fetchFn, voiceId, lang, text) {
  const name = voiceId.slice(3); // "pt-BR-FranciscaNeural"
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${name}">${xmlEsc(text)}</voice></speak>`;
  try {
    const r = await fetchFn(`https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': String(env.AZURE_SPEECH_KEY),
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'StreamFantas',
      },
      body: ssml,
    });
    if (!r.ok || !/^audio\//.test(r.headers.get('content-type') || '')) {
      console.error('OVL_TTS_AZURE', r.status);
      return null;
    }
    return await r.arrayBuffer();
  } catch (e) {
    console.error('OVL_TTS_AZURE', e && e.message);
    return null;
  }
}

/** Voz do Google Tradutor. -> ArrayBuffer (MP3) ou null. */
async function googleSpeak(fetchFn, lang, text) {
  const g = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
  let r;
  try {
    r = await fetchFn(g, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StreamFantas TTS)' } });
  } catch (e) {
    return null;
  }
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !/^audio\//.test(type)) return null;
  return r.arrayBuffer();
}

export async function handleSpeech(request, url, { fetchFn = fetch, cache = globalThis.caches && globalThis.caches.default, env = {} } = {}) {
  if (request.method !== 'GET') return fail(405, 'method_not_allowed');
  if (url.pathname.endsWith('/tts/info')) {
    return new Response(JSON.stringify({ ok: true, azure: azureOn(env) }), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...HEADERS },
    });
  }
  const lang = url.searchParams.get('l') || '';
  const text = String(url.searchParams.get('t') || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  const voice = url.searchParams.get('v') || '';
  if (!LANGS.has(lang)) return fail(400, 'bad_voice');
  if (voice && !AZ_VOICES.has(voice)) return fail(400, 'bad_voice');
  if (!text) return fail(400, 'no_text');
  if (text.length > TTS_CHUNK + 20) return fail(400, 'text_too_long');
  const useAzure = Boolean(voice) && azureOn(env);
  // idioma de reserva da voz com nome: o Google não tem "es-MX" separado do "es-US"
  const gLang = lang === 'es-MX' ? 'es-US' : lang;

  // chave do cache só com o que importa (ignora outros parâmetros); com a Azure desligada, a voz com nome
  // usa o mesmo áudio da voz do idioma
  const key = new Request(`${url.origin}/tts?l=${encodeURIComponent(useAzure ? lang : gLang)}${useAzure ? `&v=${encodeURIComponent(voice)}` : ''}&t=${encodeURIComponent(text)}`);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  let body = useAzure ? await azureSpeak(env, fetchFn, voice, lang, text) : null;
  const fromAzure = Boolean(body);
  if (!body) body = await googleSpeak(fetchFn, gLang, text);
  if (!body) return fail(502, 'voice_offline');
  const res = new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400', 'X-Voice': fromAzure ? 'azure' : 'google', ...HEADERS },
  });
  // reserva (Azure falhou) não vai para o cache: na próxima vez tenta a Azure de novo
  if (cache && (fromAzure || !useAzure)) {
    try { await cache.put(key, res.clone()); } catch (e) { /* sem cache: segue */ }
  }
  return res;
}
