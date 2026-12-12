// Vozes do TTS. UMA lista para o site, o OBS e o servidor (validação).
//  - 'g:<idioma>' (0.10.1): voz online. O áudio vem do nosso servidor (rota /tts), que pede ao serviço de voz do
//    Google Tradutor. O navegador não pode pedir direto (o Google recusa pedidos vindos de outro site).
//  - 'sys:<idioma>': voz do próprio computador que roda o OBS (speechSynthesis; depende do Windows/OBS).
//  - 'se:<Nome>': vozes da StreamElements usadas na 0.10.0. Em 12/2026 a StreamElements passou a exigir chave
//    ("No API key was found"), então esses nomes viraram apelidos da voz do mesmo idioma (configs antigas e
//    "!tts brian ..." continuam valendo). Não aparecem mais na lista.
import { API_BASE } from './config.js';
import { TTS_EFFECTS, FX_SPEED, FX_SYS_PITCH, attachEffect } from './voice-fx.js';

export { TTS_EFFECTS, effectFromWord } from './voice-fx.js';

export const TTS_VOICES = [
  { id: 'g:pt-BR', name: 'Português (Brasil)', en: 'Portuguese (Brazil)', lang: 'pt-BR', word: 'br' },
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

/** Voz que a pessoa escreveu no começo do !tts ("!tts us hello", "!tts brian hello"). -> id ou '' */
export function voiceFromWord(word) {
  const w = String(word || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  if (!w) return '';
  const v = TTS_VOICES.find((x) => x.word === w);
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
  return `${API_BASE}/tts?l=${encodeURIComponent(v.lang)}&t=${encodeURIComponent(text)}`;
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
  const online = v.id.startsWith('g:');
  // 0.10.4: efeitos de tom aceleram/desaceleram o áudio online (sem segurar o tom)
  const rate = rateOf(ratePct) * (online ? (FX_SPEED[fx] || 1) : 1);
  const est = Math.min(60_000, 1500 + (clean.length * 75) / rate);
  const vol = Math.max(0, Math.min(1, Number(volume) || 0));
  try {
    if (v.id.startsWith('g:')) {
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
