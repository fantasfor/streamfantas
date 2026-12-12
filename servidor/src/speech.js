/**
 * 0.10.1: áudio das vozes online do TTS. GET /tts?l=<idioma>&t=<texto>
 *
 * O navegador (site e OBS) não consegue pedir a voz direto: a StreamElements passou a exigir chave e o Google
 * Tradutor recusa pedidos vindos de outros sites. Então o Worker pede ao serviço de voz do Google Tradutor
 * (sem chave) e devolve o MP3. Só o texto vai para o Google, sem nome nem conta.
 * Cada resposta fica 1 dia no cache da Cloudflare (o mesmo texto na mesma voz não pede de novo).
 */
import { TTS_VOICES, TTS_CHUNK } from '../../assets/js/tts.js';

const LANGS = new Set(TTS_VOICES.filter((v) => v.id.startsWith('g:')).map((v) => v.lang));
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };

const fail = (status, error) => new Response(JSON.stringify({ ok: false, error }), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...HEADERS },
});

export async function handleSpeech(request, url, { fetchFn = fetch, cache = globalThis.caches && globalThis.caches.default } = {}) {
  if (request.method !== 'GET') return fail(405, 'method_not_allowed');
  const lang = url.searchParams.get('l') || '';
  const text = String(url.searchParams.get('t') || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!LANGS.has(lang)) return fail(400, 'bad_voice');
  if (!text) return fail(400, 'no_text');
  if (text.length > TTS_CHUNK + 20) return fail(400, 'text_too_long');

  // chave do cache só com o que importa (ignora outros parâmetros)
  const key = new Request(`${url.origin}/tts?l=${encodeURIComponent(lang)}&t=${encodeURIComponent(text)}`);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  const g = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
  let r;
  try {
    r = await fetchFn(g, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StreamFantas TTS)' } });
  } catch (e) {
    return fail(502, 'voice_offline');
  }
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !/^audio\//.test(type)) return fail(502, 'voice_offline');
  const body = await r.arrayBuffer();
  const res = new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400', ...HEADERS },
  });
  if (cache) {
    try { await cache.put(key, res.clone()); } catch (e) { /* sem cache: segue */ }
  }
  return res;
}
