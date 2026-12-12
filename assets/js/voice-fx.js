// 0.10.4: efeitos engraçados por cima das vozes do TTS, feitos com Web Audio no próprio navegador/OBS (sem serviço externo).
//  - Vozes online: o áudio passa por filtros (distorção, eco, rádio, robô...). Os efeitos de tom (fina, grossa, monstro,
//    gigante, alien) tocam o áudio mais rápido/devagar sem segurar o tom, como os efeitos clássicos.
//  - Vozes do computador (speechSynthesis): o navegador não deixa passar o som por filtros; só dá para mudar o tom.
//    Por isso eco, rádio e caverna não mudam nada nelas, e robô/monstro ficam só no tom.
// Este arquivo também é lido pelo servidor (lista de efeitos e palavras do chat): nada de navegador fora das funções.

export const TTS_EFFECTS = ['none', 'esquilo', 'grossa', 'monstro', 'robo', 'eco', 'radio', 'alien', 'gigante', 'caverna'];

/** Palavras do chat (sem acento, minúsculas) -> efeito. Ex.: "!tts monstro oi". Não podem coincidir com as palavras de voz. */
export const EFFECT_WORDS = {
  esquilo: 'esquilo', fina: 'esquilo', grossa: 'grossa', monstro: 'monstro', robo: 'robo', robot: 'robo',
  eco: 'eco', radio: 'radio', telefone: 'radio', alien: 'alien', et: 'alien', gigante: 'gigante', caverna: 'caverna',
};

/** Efeito que a pessoa escreveu ("Robô", "rádio") -> id ou '' */
export function effectFromWord(word) {
  const w = String(word || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  return EFFECT_WORDS[w] || '';
}

/** Efeitos de tom: quanto o áudio da voz online acelera (fina) ou desacelera (grossa). */
export const FX_SPEED = { esquilo: 1.55, grossa: 0.78, monstro: 0.72, gigante: 0.62, alien: 1.12 };
/** Vozes do computador: só o tom (0 a 2; 1 = normal). */
export const FX_SYS_PITCH = { esquilo: 2, grossa: 0.45, monstro: 0.1, gigante: 0.05, alien: 1.7, robo: 0.6 };

export const fxDebug = { last: null }; // o último medidor (AnalyserNode), para testar se o efeito está soando

let ctx = null;
function audioCtx() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function distortion(c, amount) {
  const ws = c.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  ws.curve = curve;
  ws.oversample = '4x';
  return ws;
}

function reverb(c, seconds, decay) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
  }
  const conv = c.createConvolver();
  conv.buffer = buf;
  return conv;
}

function filter(c, type, freq, q = 1, gain = 0) {
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

function gainNode(c, v) {
  const g = c.createGain();
  g.gain.value = v;
  return g;
}

/** Liga src -> efeito -> out. Devolve os osciladores (para parar no fim). */
function buildChain(c, effect, src, out) {
  const oscs = [];
  const chain = (...nodes) => nodes.reduce((a, b) => { a.connect(b); return b; });
  const lfo = (type, freq) => {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start();
    oscs.push(o);
    return o;
  };
  switch (effect) {
    case 'esquilo':
      chain(src, filter(c, 'highshelf', 3000, 1, 4), out);
      break;
    case 'grossa':
      chain(src, filter(c, 'lowshelf', 250, 1, 6), out);
      break;
    case 'monstro':
      chain(src, filter(c, 'lowshelf', 200, 1, 8), distortion(c, 40), filter(c, 'lowpass', 2200, 0.7), gainNode(c, 0.6), out);
      break;
    case 'gigante': {
      const dry = chain(src, filter(c, 'lowshelf', 200, 1, 7), gainNode(c, 0.9));
      dry.connect(out);
      chain(dry, reverb(c, 1.4, 3), gainNode(c, 0.45), out);
      break;
    }
    case 'robo': {
      // modulação em anel (voz multiplicada por uma onda de 50 Hz) + um eco bem curto que soa metálico
      const ring = gainNode(c, 0);
      lfo('sine', 50).connect(ring.gain);
      src.connect(ring);
      const comb = c.createDelay(0.1);
      comb.delayTime.value = 0.011;
      const fb = gainNode(c, 0.5);
      ring.connect(comb);
      comb.connect(fb);
      fb.connect(comb);
      const mix = gainNode(c, 1.4);
      ring.connect(mix);
      comb.connect(mix);
      mix.connect(out);
      break;
    }
    case 'eco': {
      src.connect(out);
      const d = c.createDelay(1);
      d.delayTime.value = 0.32;
      const fb = gainNode(c, 0.42);
      src.connect(d);
      d.connect(fb);
      fb.connect(d);
      chain(d, gainNode(c, 0.7), out);
      break;
    }
    case 'radio':
      chain(src, filter(c, 'highpass', 500, 0.7), filter(c, 'lowpass', 3000, 0.7), filter(c, 'peaking', 1600, 1, 8), distortion(c, 12), gainNode(c, 0.8), out);
      break;
    case 'alien': {
      // vibrato rápido (atraso que oscila) + um pouco de anel agudo
      const d = c.createDelay(0.05);
      d.delayTime.value = 0.006;
      const depth = gainNode(c, 0.004);
      lfo('sine', 9).connect(depth);
      depth.connect(d.delayTime);
      const v = chain(src, d, filter(c, 'highshelf', 2500, 1, 5));
      v.connect(out);
      const ring = gainNode(c, 0);
      lfo('sine', 330).connect(ring.gain);
      v.connect(ring);
      chain(ring, gainNode(c, 0.35), out);
      break;
    }
    case 'caverna': {
      chain(src, gainNode(c, 0.9), out);
      chain(src, filter(c, 'lowpass', 2500, 0.7), reverb(c, 3.5, 2), gainNode(c, 1.1), out);
      break;
    }
    default:
      src.connect(out);
  }
  return oscs;
}

/**
 * Passa um <audio> pelo efeito. Chame ANTES de definir audio.src (precisa do crossOrigin) — ou use prepareAudio().
 * Devolve true se ligou (o volume passa a ser o do efeito: audio.volume fica 1).
 */
export function attachEffect(audio, effect, volume = 1) {
  if (!effect || effect === 'none' || !TTS_EFFECTS.includes(effect)) return false;
  const c = audioCtx();
  if (!c) return false;
  try {
    const src = c.createMediaElementSource(audio);
    const out = gainNode(c, volume);
    const meter = c.createAnalyser();
    meter.fftSize = 2048;
    const oscs = buildChain(c, effect, src, out);
    out.connect(meter);
    meter.connect(c.destination);
    fxDebug.last = { effect, meter, ctx: c };
    audio.volume = 1;
    const stop = () => { setTimeout(() => { for (const o of oscs) { try { o.stop(); } catch (e) { /* ignora */ } } }, 4000); };
    audio.addEventListener('ended', stop, { once: true });
    audio.addEventListener('pause', stop, { once: true });
    audio.addEventListener('error', stop, { once: true });
    return true;
  } catch (e) {
    return false;
  }
}
