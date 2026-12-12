// 0.10.0: vozes do TTS. UMA lista para o site, o OBS e o servidor (validação).
//  - 'sys:<idioma>': voz do próprio computador que roda o OBS (speechSynthesis; depende do Windows/OBS).
//  - 'se:<Nome>': vozes online do serviço público de TTS da StreamElements (sem chave). O texto da mensagem vai
//    para esse serviço para virar áudio. Conferidas uma a uma em 11/12/2026 (as que davam erro ficaram de fora).

export const TTS_VOICES = [
  { id: 'se:Vitoria', name: 'Vitória', lang: 'pt-BR', g: 'f' },
  { id: 'se:Ricardo', name: 'Ricardo', lang: 'pt-BR', g: 'm' },
  { id: 'se:Cristiano', name: 'Cristiano', lang: 'pt-PT', g: 'm' },
  { id: 'se:Penelope', name: 'Penélope', lang: 'es-US', g: 'f' },
  { id: 'se:Mia', name: 'Mía', lang: 'es-MX', g: 'f' },
  { id: 'se:Enrique', name: 'Enrique', lang: 'es-ES', g: 'm' },
  { id: 'se:Joanna', name: 'Joanna', lang: 'en-US', g: 'f' },
  { id: 'se:Ivy', name: 'Ivy', lang: 'en-US', g: 'f' },
  { id: 'se:Matthew', name: 'Matthew', lang: 'en-US', g: 'm' },
  { id: 'se:Justin', name: 'Justin', lang: 'en-US', g: 'm' },
  { id: 'se:Brian', name: 'Brian', lang: 'en-GB', g: 'm' },
  { id: 'se:Amy', name: 'Amy', lang: 'en-GB', g: 'f' },
  { id: 'se:Emma', name: 'Emma', lang: 'en-GB', g: 'f' },
  { id: 'se:Nicole', name: 'Nicole', lang: 'en-AU', g: 'f' },
  { id: 'se:Hans', name: 'Hans', lang: 'de-DE', g: 'm' },
  { id: 'sys:pt-BR', name: 'Computador (português)', lang: 'pt-BR', g: '' },
  { id: 'sys:en-US', name: 'Computador (inglês)', lang: 'en-US', g: '' },
  { id: 'sys:es-ES', name: 'Computador (espanhol)', lang: 'es-ES', g: '' },
];
export const TTS_VOICE_IDS = TTS_VOICES.map((v) => v.id);
export const DEFAULT_VOICE = 'se:Vitoria';

const byId = (id) => TTS_VOICES.find((v) => v.id === id) || TTS_VOICES[0];

/** Nome curto para mostrar: "Vitória (pt-BR, feminina)". */
export function voiceLabel(id, lang = 'pt') {
  const v = byId(id);
  const g = v.g ? (lang === 'en' ? (v.g === 'f' ? 'female' : 'male') : (v.g === 'f' ? 'feminina' : 'masculina')) : '';
  const name = lang === 'en' ? v.name.replace('Computador', 'Computer').replace('português', 'Portuguese').replace('inglês', 'English').replace('espanhol', 'Spanish') : v.name;
  return v.id.startsWith('sys:') ? name : `${name} (${v.lang}${g ? `, ${g}` : ''})`;
}

/** Voz que a pessoa escreveu no começo do !tts ("!tts brian hello"). -> { voice, rest } ou null */
export function voiceFromWord(word) {
  const w = String(word || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const v = TTS_VOICES.find((x) => x.id.startsWith('se:') && x.id.slice(3).toLowerCase() === w);
  return v ? v.id : '';
}

/** Endereço do áudio da voz online. */
export function onlineVoiceUrl(id, text) {
  return `https://api.streamelements.com/kappa/v2/speech?voice=${encodeURIComponent(byId(id).id.slice(3))}&text=${encodeURIComponent(text)}`;
}

/**
 * Fala um texto. -> { ms (tempo estimado), stop(), done (promessa que termina quando a fala acaba) }
 * volume 0..1. Sem som disponível, devolve ms 0.
 */
export function speakText(text, voiceId, volume = 0.8) {
  const v = byId(TTS_VOICE_IDS.includes(voiceId) ? voiceId : DEFAULT_VOICE);
  const clean = String(text || '').trim();
  const nothing = { ms: 0, stop() {}, done: Promise.resolve() };
  if (!clean) return nothing;
  const est = Math.min(30_000, 1500 + clean.length * 75);
  try {
    if (v.id.startsWith('se:')) {
      const a = new Audio(onlineVoiceUrl(v.id, clean));
      a.volume = Math.max(0, Math.min(1, volume));
      const done = new Promise((ok) => {
        a.addEventListener('ended', ok, { once: true });
        a.addEventListener('error', ok, { once: true });
        setTimeout(ok, est + 4000);
      });
      a.play().catch(() => {});
      return { ms: est, stop() { try { a.pause(); } catch (e) { /* ignora */ } }, done, audio: a };
    }
    if (!('speechSynthesis' in globalThis)) return nothing;
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = v.lang;
    u.volume = Math.max(0, Math.min(1, volume));
    const voice = speechSynthesis.getVoices().find((x) => x.lang === v.lang);
    if (voice) u.voice = voice;
    const done = new Promise((ok) => { u.onend = ok; u.onerror = ok; setTimeout(ok, est + 2000); });
    speechSynthesis.speak(u);
    return { ms: est, stop() { try { speechSynthesis.cancel(); } catch (e) { /* ignora */ } }, done };
  } catch (e) {
    return nothing;
  }
}
