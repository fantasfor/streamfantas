// Vozes do TTS. UMA lista para o site, o OBS e o servidor (validação).
//  - 'g:<idioma>' (0.10.1): voz online. O áudio vem do nosso servidor (rota /tts), que pede ao serviço de voz do
//    Google Tradutor. O navegador não pode pedir direto (o Google recusa pedidos vindos de outro site).
//  - 'sys:<idioma>': voz do próprio computador que roda o OBS (speechSynthesis; depende do Windows/OBS).
//  - 'se:<Nome>': vozes da StreamElements usadas na 0.10.0. Em 12/2026 a StreamElements passou a exigir chave
//    ("No API key was found"), então esses nomes viraram apelidos da voz do mesmo idioma (configs antigas e
//    "!tts brian ..." continuam valendo). Não aparecem mais na lista.
//  - 'pp:<modelo>' (0.10.6): voz Piper, gerada no próprio navegador/OBS (piper.js). Se não baixar, usa a 'g:' do idioma.
import { API_BASE } from './config.js';
import { TTS_EFFECTS, FX_SPEED, FX_SYS_PITCH, attachEffect } from './voice-fx.js';
import { piperSpeak, piperLoad, piperSupported, piperState } from './piper.js';

export { TTS_EFFECTS, effectFromWord } from './voice-fx.js';

const AZ_PLACE_PT = { 'pt-BR': 'Brasil', 'pt-PT': 'Portugal', 'en-US': 'EUA', 'es-MX': 'México', 'es-ES': 'Espanha' };
const AZ_PLACE_EN = { 'pt-BR': 'Brazil', 'pt-PT': 'Portugal', 'en-US': 'US', 'es-MX': 'Mexico', 'es-ES': 'Spain' };

// 0.10.6: vozes Piper (geradas no próprio navegador/OBS; o modelo de cada voz é baixado só quando ela é usada).
// [pasta no rhasspy/piper-voices v1.0.0, idioma, nome, código no chat, MB, licença do modelo]
// Só modelos com licença que permite uso em live monetizada (CC0, domínio público, CC BY 4.0, Unlicense).
export const PIPER_LIST = [
  ['pt/pt_BR/faber/medium/pt_BR-faber-medium', 'pt-BR', 'Faber', 'faber', 63, 'CC0'],
  ['pt/pt_BR/cadu/medium/pt_BR-cadu-medium', 'pt-BR', 'Cadu', 'cadu', 63, 'CC0'],
  ['pt/pt_BR/jeff/medium/pt_BR-jeff-medium', 'pt-BR', 'Jeff', 'jeff', 63, 'CC0'],
  ['pt/pt_BR/edresson/low/pt_BR-edresson-low', 'pt-BR', 'Edresson', 'edresson', 63, 'CC BY 4.0 (Edresson Casanova)'],
  ['pt/pt_PT/tugão/medium/pt_PT-tugão-medium', 'pt-PT', 'Tugão', 'tugao', 63, 'CC0'],
  ['en/en_US/kristin/medium/en_US-kristin-medium', 'en-US', 'Kristin', 'kristin', 64, 'domínio público / public domain'],
  ['en/en_US/kathleen/low/en_US-kathleen-low', 'en-US', 'Kathleen', 'kathleen', 63, 'CC0'],
  ['en/en_US/joe/medium/en_US-joe-medium', 'en-US', 'Joe', 'joe', 63, 'CC0'],
  ['en/en_US/john/medium/en_US-john-medium', 'en-US', 'John', 'john', 64, 'domínio público / public domain'],
  ['en/en_US/norman/medium/en_US-norman-medium', 'en-US', 'Norman', 'norman', 64, 'domínio público / public domain'],
  ['es/es_ES/davefx/medium/es_ES-davefx-medium', 'es-ES', 'Davefx', 'davefx', 63, 'CC0'],
  ['es/es_ES/carlfm/x_low/es_ES-carlfm-x_low', 'es-ES', 'Carlfm', 'carlfm', 28, 'domínio público / public domain'],
  ['es/es_MX/ald/medium/es_MX-ald-medium', 'es-MX', 'Ald', 'ald', 63, 'Unlicense'],
];
const PP_PLACE_PT = { 'pt-BR': 'Brasil', 'pt-PT': 'Portugal', 'en-US': 'EUA', 'es-ES': 'Espanha', 'es-MX': 'México' };
const PP_PLACE_EN = { 'pt-BR': 'Brazil', 'pt-PT': 'Portugal', 'en-US': 'US', 'es-ES': 'Spain', 'es-MX': 'Mexico' };
/** Voz do Google do mesmo idioma: usada se o modelo Piper não baixar ou não rodar. */
const PP_FALLBACK = { 'pt-BR': 'g:pt-BR', 'pt-PT': 'g:pt-PT', 'en-US': 'g:en-US', 'es-ES': 'g:es-ES', 'es-MX': 'g:es-US' };

export const TTS_VOICES = [
  { id: 'g:pt-BR', name: 'Português (Brasil)', en: 'Portuguese (Brazil)', lang: 'pt-BR', word: 'br' },
  ...PIPER_LIST.map(([dir, lang, n, word, mb, lic]) => ({
    id: `pp:${dir.split('/').pop().normalize('NFD').replace(/[̀-ͯ]/g, '')}`, pp: true, // id só com ASCII (tugão -> tugao)
    path: `${dir}.onnx`, lang, word, mb, lic, fallback: PP_FALLBACK[lang],
    name: `${n} (${PP_PLACE_PT[lang]}, voz local)`, en: `${n} (${PP_PLACE_EN[lang]}, local voice)`,
  })),
  { id: 'g:pt-PT', name: 'Português (Portugal)', en: 'Portuguese (Portugal)', lang: 'pt-PT', word: 'pt' },
  { id: 'g:en-US', name: 'Inglês (EUA)', en: 'English (US)', lang: 'en-US', word: 'us' },
  { id: 'g:en-GB', name: 'Inglês (Reino Unido)', en: 'English (UK)', lang: 'en-GB', word: 'uk' },
  { id: 'g:en-AU', name: 'Inglês (Austrália)', en: 'English (Australia)', lang: 'en-AU', word: 'au' },
  { id: 'g:en-IN', name: 'Inglês (Índia)', en: 'English (India)', lang: 'en-IN', word: 'india' },
  { id: 'g:es-US', name: 'Espanhol (América Latina)', en: 'Spanish (Latin America)', lang: 'es-US', word: 'latino' },
  { id: 'g:es-ES', name: 'Espanhol (Espanha)', en: 'Spanish (Spain)', lang: 'es-ES', word: 'espanha' },
  { id: 'g:fr-FR', name: 'Francês', en: 'French', lang: 'fr-FR', word: 'fr' },
  { id: 'g:fr-CA', name: 'Francês (Canadá)', en: 'French (Canada)', lang: 'fr-CA', word: 'quebec' },
  { id: 'g:it-IT', name: 'Italiano', en: 'Italian', lang: 'it-IT', word: 'ita' },
  { id: 'g:de-DE', name: 'Alemão', en: 'German', lang: 'de-DE', word: 'ger' },
  { id: 'g:ja-JP', name: 'Japonês', en: 'Japanese', lang: 'ja-JP', word: 'jp' },
  { id: 'g:ko-KR', name: 'Coreano', en: 'Korean', lang: 'ko-KR', word: 'kr' },
  // 0.10.5: mais idiomas do mesmo serviço (cada um testado: devolve áudio). Código = nome por extenso, sem acento,
  // para não confundir com palavras comuns no começo da mensagem ("no", "da", "hi"...).
  { id: 'g:ru', name: 'Russo', en: 'Russian', lang: 'ru', word: 'russo' },
  { id: 'g:uk', name: 'Ucraniano', en: 'Ukrainian', lang: 'uk', word: 'ucraniano' },
  { id: 'g:pl', name: 'Polonês', en: 'Polish', lang: 'pl', word: 'polones' },
  { id: 'g:cs', name: 'Tcheco', en: 'Czech', lang: 'cs', word: 'tcheco' },
  { id: 'g:sk', name: 'Eslovaco', en: 'Slovak', lang: 'sk', word: 'eslovaco' },
  { id: 'g:hu', name: 'Húngaro', en: 'Hungarian', lang: 'hu', word: 'hungaro' },
  { id: 'g:ro', name: 'Romeno', en: 'Romanian', lang: 'ro', word: 'romeno' },
  { id: 'g:el', name: 'Grego', en: 'Greek', lang: 'el', word: 'grego' },
  { id: 'g:nl', name: 'Holandês', en: 'Dutch', lang: 'nl', word: 'holandes' },
  { id: 'g:sv', name: 'Sueco', en: 'Swedish', lang: 'sv', word: 'sueco' },
  { id: 'g:da', name: 'Dinamarquês', en: 'Danish', lang: 'da', word: 'dinamarques' },
  { id: 'g:no', name: 'Norueguês', en: 'Norwegian', lang: 'no', word: 'noruegues' },
  { id: 'g:fi', name: 'Finlandês', en: 'Finnish', lang: 'fi', word: 'finlandes' },
  { id: 'g:ca', name: 'Catalão', en: 'Catalan', lang: 'ca', word: 'catalao' },
  { id: 'g:tr', name: 'Turco', en: 'Turkish', lang: 'tr', word: 'turco' },
  { id: 'g:ar', name: 'Árabe', en: 'Arabic', lang: 'ar', word: 'arabe' },
  { id: 'g:iw', name: 'Hebraico', en: 'Hebrew', lang: 'iw', word: 'hebraico' },
  { id: 'g:hi', name: 'Hindi', en: 'Hindi', lang: 'hi', word: 'hindi' },
  { id: 'g:bn', name: 'Bengali', en: 'Bengali', lang: 'bn', word: 'bengali' },
  { id: 'g:ta', name: 'Tâmil', en: 'Tamil', lang: 'ta', word: 'tamil' },
  { id: 'g:th', name: 'Tailandês', en: 'Thai', lang: 'th', word: 'tailandes' },
  { id: 'g:vi', name: 'Vietnamita', en: 'Vietnamese', lang: 'vi', word: 'vietnamita' },
  { id: 'g:id', name: 'Indonésio', en: 'Indonesian', lang: 'id', word: 'indonesio' },
  { id: 'g:ms', name: 'Malaio', en: 'Malay', lang: 'ms', word: 'malaio' },
  { id: 'g:fil', name: 'Filipino', en: 'Filipino', lang: 'fil', word: 'filipino' },
  { id: 'g:zh-CN', name: 'Chinês (mandarim)', en: 'Chinese (Mandarin)', lang: 'zh-CN', word: 'chines' },
  { id: 'g:zh-TW', name: 'Chinês (Taiwan)', en: 'Chinese (Taiwan)', lang: 'zh-TW', word: 'taiwan' },
  { id: 'g:yue', name: 'Cantonês', en: 'Cantonese', lang: 'yue', word: 'cantones' },
  // 0.10.5: vozes neurais com nome (Microsoft Azure). Só funcionam com a chave configurada no servidor
  // (AZURE_SPEECH_KEY e AZURE_SPEECH_REGION); sem ela não aparecem nas listas e, se alguma config já usa uma,
  // o servidor responde com a voz do mesmo idioma acima (nunca fica mudo).
  ...[
    ['pt-BR', 'Francisca', 'F'], ['pt-BR', 'Antonio', 'M'], ['pt-BR', 'Thalita', 'F', 'ThalitaMultilingualNeural'],
    ['pt-BR', 'Brenda', 'F'], ['pt-BR', 'Donato', 'M'], ['pt-BR', 'Elza', 'F'], ['pt-BR', 'Fabio', 'M'],
    ['pt-BR', 'Giovanna', 'F'], ['pt-BR', 'Humberto', 'M'], ['pt-BR', 'Julio', 'M'], ['pt-BR', 'Leila', 'F'],
    ['pt-BR', 'Leticia', 'F'], ['pt-BR', 'Manuela', 'F'], ['pt-BR', 'Nicolau', 'M'], ['pt-BR', 'Valerio', 'M'], ['pt-BR', 'Yara', 'F'],
    ['pt-PT', 'Raquel', 'F'], ['pt-PT', 'Duarte', 'M'],
    ['en-US', 'Jenny', 'F'], ['en-US', 'Guy', 'M'], ['en-US', 'Aria', 'F'], ['en-US', 'Davis', 'M'],
    ['es-MX', 'Dalia', 'F'], ['es-MX', 'Jorge', 'M'], ['es-ES', 'Elvira', 'F'], ['es-ES', 'Alvaro', 'M'],
  ].map(([lang, n, g, full]) => ({
    id: `az:${lang}-${full || `${n}Neural`}`, az: true, lang, word: n.toLowerCase(), gender: g,
    name: `${n} (${AZ_PLACE_PT[lang]}, neural)`, en: `${n} (${AZ_PLACE_EN[lang]}, neural)`,
  })),
  { id: 'sys:pt-BR', name: 'Computador (português)', en: 'Computer (Portuguese)', lang: 'pt-BR' },
  { id: 'sys:en-US', name: 'Computador (inglês)', en: 'Computer (English)', lang: 'en-US' },
  { id: 'sys:es-ES', name: 'Computador (espanhol)', en: 'Computer (Spanish)', lang: 'es-ES' },
];
/** Nomes antigos (0.10.0) -> voz nova do mesmo idioma. */
export const LEGACY_VOICES = {
  'se:Vitoria': 'g:pt-BR', 'se:Ricardo': 'g:pt-BR', 'se:Cristiano': 'g:pt-PT',
  'se:Penelope': 'g:es-US', 'se:Mia': 'g:es-US', 'se:Enrique': 'g:es-ES',
  'se:Joanna': 'g:en-US', 'se:Ivy': 'g:en-US', 'se:Matthew': 'g:en-US', 'se:Justin': 'g:en-US',
  'se:Brian': 'g:en-GB', 'se:Amy': 'g:en-GB', 'se:Emma': 'g:en-GB', 'se:Nicole': 'g:en-AU', 'se:Hans': 'g:de-DE',
};
/** Vozes que aparecem nas listas. */
export const TTS_VOICE_IDS = TTS_VOICES.map((v) => v.id);
/** Vozes aceitas ao salvar (inclui os nomes antigos). */
export const TTS_VOICE_ALL = [...TTS_VOICE_IDS, ...Object.keys(LEGACY_VOICES)];
export const DEFAULT_VOICE = 'g:pt-BR';

/** Voz atual para um id (nome antigo vira a voz nova; desconhecido vira a padrão). */
export function resolveVoice(id) {
  const k = LEGACY_VOICES[id] || id;
  return TTS_VOICES.find((v) => v.id === k) || TTS_VOICES[0];
}

/** Nome para mostrar: "Português (Brasil)". */
export function voiceLabel(id, lang = 'pt') {
  const v = resolveVoice(id);
  return lang === 'en' ? v.en : v.name;
}

// ---------------------------------------------------------------- 0.10.5: vozes com nome (Azure)
/** O servidor tem a chave da Azure? (o site pergunta em /tts/info; fica guardado para a próxima visita) */
export const voiceInfo = { azure: false };
try { voiceInfo.azure = Boolean(globalThis.localStorage) && localStorage.getItem('fo_voice_az') === '1'; } catch (e) { /* sem localStorage */ }
let infoAsk = null;
/** Pergunta uma vez ao servidor se as vozes com nome estão ligadas. -> promessa de voiceInfo */
export function loadVoiceInfo() {
  if (!infoAsk) {
    infoAsk = fetch(`${API_BASE}/tts/info`).then((r) => r.json()).then((d) => {
      voiceInfo.azure = Boolean(d && d.azure);
      try { localStorage.setItem('fo_voice_az', voiceInfo.azure ? '1' : '0'); } catch (e) { /* ignora */ }
      return voiceInfo;
    }).catch(() => voiceInfo);
  }
  return infoAsk;
}
/** A voz aparece nas listas? (as com nome só quando a chave existe) */
export const visibleVoice = (id, azure = voiceInfo.azure) => !String(id).startsWith('az:') || azure;

/**
 * Voz que a pessoa escreveu no começo do !tts ("!tts us hello", "!tts brian hello"). -> id ou ''
 * azure = vozes com nome ligadas (sem a chave, "!tts francisca oi" não troca a voz e a palavra continua na mensagem).
 */
export function voiceFromWord(word, azure = voiceInfo.azure) {
  const w = String(word || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  if (!w) return '';
  const v = TTS_VOICES.find((x) => x.word === w && (!x.az || azure));
  if (v) return v.id;
  const old = Object.keys(LEGACY_VOICES).find((k) => k.slice(3).toLowerCase() === w);
  return old ? LEGACY_VOICES[old] : '';
}

/** Limite de letras por pedaço de áudio (o serviço de voz aceita até ~200). */
export const TTS_CHUNK = 180;

/** Corta o texto em pedaços de até TTS_CHUNK letras, sem partir palavras quando dá. */
export function splitForVoice(text) {
  const out = [];
  let rest = String(text || '').replace(/\s+/g, ' ').trim();
  while (rest.length > TTS_CHUNK) {
    let cut = rest.lastIndexOf(' ', TTS_CHUNK);
    for (const p of ['. ', '! ', '? ', ', ']) {
      const i = rest.lastIndexOf(p, TTS_CHUNK);
      if (i > TTS_CHUNK / 2) { cut = i + 1; break; }
    }
    if (cut < 20) cut = TTS_CHUNK;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Endereço do áudio de um pedaço (rota /tts do nosso servidor). */
export function onlineVoiceUrl(id, text) {
  const v = resolveVoice(id);
  // 0.10.5: voz com nome vai junto (v=); o idioma (l=) serve de reserva se a Azure não responder
  const az = v.az ? `&v=${encodeURIComponent(v.id)}` : '';
  return `${API_BASE}/tts?l=${encodeURIComponent(v.lang)}${az}&t=${encodeURIComponent(text)}`;
}

/**
 * Fala um texto. -> { ms (tempo estimado), stop(), done (promessa que termina quando a fala acaba) }
 * volume 0..1. Sem som disponível, devolve ms 0.
 */
export const TTS_RATE = { def: 100, min: 50, max: 200 }; // 0.10.4: velocidade da fala em % (100 = normal)
/** Velocidade em % -> multiplicador (0,5 a 2). */
export const rateOf = (pct) => Math.max(TTS_RATE.min, Math.min(TTS_RATE.max, Number(pct) || TTS_RATE.def)) / 100;

export function speakText(text, voiceId, volume = 0.8, ratePct = TTS_RATE.def, effect = 'none') {
  const v = resolveVoice(voiceId || DEFAULT_VOICE);
  const clean = String(text || '').trim();
  const nothing = { ms: 0, stop() {}, done: Promise.resolve() };
  if (!clean) return nothing;
  const fx = TTS_EFFECTS.includes(effect) ? effect : 'none';
  const online = v.id.startsWith('g:') || v.id.startsWith('az:') || Boolean(v.pp); // 0.10.5: az (Azure); 0.10.6: pp (Piper)
  // 0.10.4: efeitos de tom aceleram/desaceleram o áudio online (sem segurar o tom)
  const rate = rateOf(ratePct) * (online ? (FX_SPEED[fx] || 1) : 1);
  const est = Math.min(60_000, 1500 + (clean.length * 75) / rate);
  const vol = Math.max(0, Math.min(1, Number(volume) || 0));
  try {
    if (v.pp) return speakPiper(v, clean, { vol, rate, fx, est, volume, ratePct, effect });
    if (online) {
      // pedaços tocados um depois do outro; o próximo já começa a baixar enquanto o atual toca
      const parts = splitForVoice(clean).map((p) => {
        const a = new Audio();
        a.preload = 'auto';
        // 0.10.4: efeito com Web Audio (precisa pedir o áudio com CORS antes de definir o src)
        if (fx !== 'none') a.crossOrigin = 'anonymous';
        a.src = onlineVoiceUrl(v.id, p);
        a.volume = vol;
        if (fx !== 'none') attachEffect(a, fx, vol);
        // 0.10.4: velocidade sem mudar o tom da voz (os efeitos de tom mudam de propósito)
        a.preservesPitch = !FX_SPEED[fx];
        a.playbackRate = rate;
        a.defaultPlaybackRate = rate;
        return a;
      });
      let stopped = false;
      let current = null;
      const h = {
        ms: est,
        failed: false, // true se algum pedaço não tocou (servidor fora, sem internet, navegador bloqueou o som)
        stop() { stopped = true; try { if (current) current.pause(); } catch (e) { /* ignora */ } },
        audio: parts[0],
      };
      h.done = (async () => {
        for (const a of parts) {
          if (stopped) break;
          current = a;
          await new Promise((ok) => {
            const end = () => { clearTimeout(t); ok(); };
            const bad = () => { if (!stopped) h.failed = true; end(); };
            const t = setTimeout(end, 25_000);
            a.addEventListener('ended', end, { once: true });
            a.addEventListener('error', bad, { once: true });
            a.play().catch(bad);
          });
        }
      })();
      return h;
    }
    if (!('speechSynthesis' in globalThis)) return nothing;
    // 0.10.1: o Chrome às vezes fica "preso" depois de um cancel(); limpar a fila antes evita a fala muda
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = v.lang;
    u.volume = vol;
    u.rate = rate; // 0.10.4
    if (FX_SYS_PITCH[fx]) u.pitch = FX_SYS_PITCH[fx]; // voz do computador: o efeito só muda o tom
    const voice = speechSynthesis.getVoices().find((x) => x.lang === v.lang)
      || speechSynthesis.getVoices().find((x) => x.lang.slice(0, 2) === v.lang.slice(0, 2));
    if (voice) u.voice = voice;
    const done = new Promise((ok) => { u.onend = ok; u.onerror = ok; setTimeout(ok, est + 2000); });
    speechSynthesis.speak(u);
    if (speechSynthesis.paused) speechSynthesis.resume();
    return { ms: est, stop() { try { speechSynthesis.cancel(); } catch (e) { /* ignora */ } }, done };
  } catch (e) {
    return nothing;
  }
}

// ---------------------------------------------------------------- 0.10.6: vozes Piper (locais)
/** Quanto a fala espera a voz local terminar de baixar antes de usar a do Google (OBS: 8 s; páginas: sem limite). */
let piperWaitMs = 8000;
export function setPiperWait(ms) { piperWaitMs = ms; }

/** Avisos de voz local que não funcionou e caiu na voz do Google (as páginas mostram). fn({ voice, fallback, msg }) */
const fallbackListeners = new Set();
export function onVoiceFallback(fn) {
  fallbackListeners.add(fn);
  return () => fallbackListeners.delete(fn);
}

/**
 * Fala com uma voz Piper: gera um pedaço enquanto o anterior toca. Se o modelo não baixar ou não rodar, o que falta
 * é falado pela voz do Google do mesmo idioma (com a mesma velocidade e efeito) e quem escuta recebe um aviso.
 */
function speakPiper(v, text, o) {
  const chunks = splitForVoice(text);
  let stopped = false;
  let current = null;
  let sub = null;
  const h = {
    ms: o.est + (piperSupported() ? 1500 : 0),
    failed: false,
    fellBack: false,
    stop() {
      stopped = true;
      try { if (current) current.pause(); } catch (e) { /* ignora */ }
      if (sub) sub.stop();
    },
    audio: null,
  };
  const make = (i) => piperSpeak(v, chunks[i]);
  h.done = (async () => {
    let i = 0;
    try {
      // ainda baixando: no OBS espera no máximo alguns segundos (o alerta não pode ficar parado); o download segue
      if ((piperState.get(v.id) || {}).state !== 'ready' && Number.isFinite(piperWaitMs)) {
        let timer = 0;
        const slow = new Promise((ok, bad) => { timer = setTimeout(() => bad(new Error('still_downloading')), piperWaitMs); });
        try { await Promise.race([piperLoad(v), slow]); } finally { clearTimeout(timer); }
      }
      let next = make(0);
      for (; i < chunks.length; i++) {
        const { url } = await next;
        if (stopped) { URL.revokeObjectURL(url); break; }
        if (i + 1 < chunks.length) next = make(i + 1);
        const a = new Audio(url);
        a.volume = o.vol;
        if (o.fx !== 'none') attachEffect(a, o.fx, o.vol);
        a.preservesPitch = !FX_SPEED[o.fx];
        a.playbackRate = o.rate;
        a.defaultPlaybackRate = o.rate;
        current = a;
        h.audio = h.audio || a;
        await new Promise((ok) => {
          const end = () => { clearTimeout(t); URL.revokeObjectURL(url); ok(); };
          const bad = () => { if (!stopped) h.failed = true; end(); };
          const t = setTimeout(end, 60_000);
          a.addEventListener('ended', end, { once: true });
          a.addEventListener('error', bad, { once: true });
          a.play().catch(bad);
        });
      }
    } catch (e) {
      if (stopped) return;
      // voz local falhou: o resto do texto vai na voz do Google do mesmo idioma
      h.fellBack = true;
      for (const fn of fallbackListeners) { try { fn({ voice: v.id, fallback: v.fallback, msg: String((e && e.message) || e) }); } catch (x) { /* ignora */ } }
      const rest = chunks.slice(i).join(' ');
      sub = speakText(rest, v.fallback || DEFAULT_VOICE, o.volume, o.ratePct, o.effect);
      await sub.done;
      h.failed = Boolean(sub.failed);
    }
  })();
  return h;
}

/** Ids de vozes Piper usadas numa configuração (qualquer campo de voz, em qualquer lugar). */
export function piperVoicesIn(obj, out = new Set(), depth = 0) {
  if (depth > 6 || !obj) return out;
  if (typeof obj === 'string') {
    const v = obj.startsWith('pp:') ? TTS_VOICES.find((x) => x.id === obj) : null;
    if (v) out.add(v.id);
  } else if (typeof obj === 'object') {
    for (const x of Object.values(obj)) piperVoicesIn(x, out, depth + 1);
  }
  return out;
}

/** Baixa/prepara as vozes Piper de uma lista de ids (o OBS chama ao abrir, para o 1º alerta não atrasar). */
export function preloadPiper(ids) {
  for (const id of ids) {
    const v = TTS_VOICES.find((x) => x.id === id && x.pp);
    if (v) piperLoad(v).catch(() => { /* fica marcado como erro; na hora de falar usa a voz do Google */ });
  }
}