// 0.10.8: sons padrão dos alertas, sintetizados na hora com Web Audio (nenhum arquivo, nada de terceiros).
// Cada tipo de alerta tem uma vinheta curta (cerca de 1 a 1,5 s). Toca quando o alerta não tem som escolhido
// e não está marcado "Sem som". Só para o navegador (página e OBS).

let ctx = null;
function audio() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// notas em Hz
const N = { G3: 196, C4: 261.63, E4: 329.63, F4: 349.23, G4: 392, A4: 440, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, C7: 2093 };

/**
 * Cada som é uma lista de notas: [tempo (s), nota, duração (s), timbre, volume relativo].
 * Timbres: bell (sino suave), pluck (dedilhado), pad (quente), brass (metal), coin (moeda), pop (estalo).
 */
export const DEFAULT_SOUNDS = {
  follow: [[0, 'E5', 0.5, 'bell', 1], [0.12, 'B5', 0.8, 'bell', 0.9]],
  sub: [[0, 'C5', 0.35, 'pluck', 0.9], [0.1, 'E5', 0.35, 'pluck', 0.9], [0.2, 'G5', 0.35, 'pluck', 0.9], [0.32, 'C6', 0.9, 'bell', 1]],
  resub: [[0, 'G4', 0.3, 'pluck', 0.8], [0.1, 'C5', 0.3, 'pluck', 0.85], [0.2, 'E5', 0.3, 'pluck', 0.9], [0.3, 'G5', 0.3, 'pluck', 0.95], [0.42, 'E6', 0.9, 'bell', 0.8], [0.42, 'C6', 0.9, 'bell', 0.8]],
  gift: [[0, 'C6', 0.25, 'bell', 0.7], [0.07, 'E6', 0.25, 'bell', 0.7], [0.14, 'G6', 0.25, 'bell', 0.7], [0.21, 'C7', 0.35, 'bell', 0.6], [0.32, 'G6', 0.3, 'bell', 0.5], [0.4, 'C7', 0.7, 'bell', 0.6], [0, 'C5', 0.9, 'pad', 0.5]],
  bits: [[0, 'B5', 0.09, 'coin', 0.8], [0.09, 'E6', 0.5, 'coin', 0.8], [0.32, 'B5', 0.09, 'coin', 0.5], [0.41, 'E6', 0.5, 'coin', 0.5]],
  raid: [[0, 'G4', 0.16, 'brass', 0.9], [0.18, 'G4', 0.16, 'brass', 0.9], [0.36, 'G4', 0.16, 'brass', 0.9], [0.54, 'C5', 0.9, 'brass', 1], [0.54, 'E5', 0.9, 'brass', 0.6], [0.54, 'C4', 0.9, 'brass', 0.6]],
  superchat: [[0, 'C5', 1.1, 'bell', 0.6], [0, 'E5', 1.1, 'bell', 0.6], [0, 'G5', 1.1, 'bell', 0.6], [0.22, 'C6', 1, 'bell', 0.9]],
  supersticker: [[0, 'C5', 0.12, 'pop', 1], [0.1, 'G5', 0.6, 'bell', 0.8], [0.22, 'C6', 0.7, 'bell', 0.7]],
  member: [[0, 'F4', 1.3, 'pad', 0.6], [0, 'A4', 1.3, 'pad', 0.6], [0, 'C5', 1.3, 'pad', 0.6], [0.25, 'F5', 0.9, 'bell', 0.8]],
  milestone: [[0, 'C5', 0.3, 'pluck', 0.8], [0.12, 'F5', 0.3, 'pluck', 0.85], [0.24, 'A5', 0.3, 'pluck', 0.9], [0.38, 'C6', 1, 'bell', 1], [0.38, 'F4', 1.1, 'pad', 0.5]],
  redeem: [[0, 'G4', 0.1, 'pop', 1], [0.08, 'D6', 0.6, 'bell', 0.8]],
  tts: [[0, 'A5', 0.4, 'bell', 0.6]],
};

/** Toca uma nota com o timbre pedido. */
function note(ac, out, at, freq, dur, timbre, vol) {
  const g = ac.createGain();
  g.connect(out);
  const osc = (type, f, gain = 1) => {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    const og = ac.createGain();
    og.gain.value = gain;
    o.connect(og);
    og.connect(g);
    o.start(at);
    o.stop(at + dur + 0.1);
    return o;
  };
  const env = (attack, peak) => {
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * vol), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  };
  switch (timbre) {
    case 'bell': // seno + harmônico agudo leve, ataque rápido, queda longa
      osc('sine', freq);
      osc('sine', freq * 2.01, 0.25);
      osc('sine', freq * 3.98, 0.08);
      env(0.008, 0.32);
      break;
    case 'pluck': // triângulo curto
      osc('triangle', freq);
      osc('sine', freq * 2, 0.2);
      env(0.005, 0.3);
      break;
    case 'pad': { // quente: dois serrotes levemente desafinados com filtro
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1400;
      f.connect(out);
      g.disconnect();
      g.connect(f);
      osc('sawtooth', freq * 0.997, 0.5);
      osc('sawtooth', freq * 1.003, 0.5);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.12 * vol, at + 0.15);
      g.gain.setValueAtTime(0.12 * vol, at + Math.max(0.16, dur - 0.4));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      break;
    }
    case 'brass': { // serrote com filtro que abre (sopro)
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(600, at);
      f.frequency.linearRampToValueAtTime(2600, at + 0.06);
      f.frequency.exponentialRampToValueAtTime(900, at + dur);
      f.connect(out);
      g.disconnect();
      g.connect(f);
      osc('sawtooth', freq);
      osc('square', freq * 0.5, 0.25);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.2 * vol, at + 0.03);
      g.gain.setValueAtTime(0.18 * vol, at + Math.max(0.04, dur - 0.12));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      break;
    }
    case 'coin': // quadrada curta e brilhante
      osc('square', freq, 0.5);
      env(0.004, 0.16);
      break;
    case 'pop': { // estalo: seno que cai de tom bem rápido
      const o = osc('sine', freq * 2);
      o.frequency.exponentialRampToValueAtTime(freq * 0.5, at + dur);
      env(0.003, 0.45);
      break;
    }
    default:
      osc('sine', freq);
      env(0.01, 0.3);
  }
}

/** Duração aproximada do som padrão de um tipo (em ms). */
export function defaultSoundMs(type) {
  const list = DEFAULT_SOUNDS[type] || DEFAULT_SOUNDS.follow;
  return Math.round(Math.max(...list.map(([t, , d]) => t + d)) * 1000);
}

/**
 * Toca o som padrão do tipo de alerta. volume 0-100. Devolve { pause() } (igual a um <audio>) ou null.
 */
export function playDefaultSound(type, volume = 70) {
  const ac = audio();
  if (!ac) return null;
  const list = DEFAULT_SOUNDS[type] || DEFAULT_SOUNDS.follow;
  const master = ac.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume / 100));
  // compressor leve: notas juntas não estouram
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.ratio.value = 4;
  master.connect(comp);
  comp.connect(ac.destination);
  const t0 = ac.currentTime + 0.03;
  for (const [t, n, dur, timbre, vol] of list) note(ac, master, t0 + t, N[n] || 440, dur, timbre, vol);
  let stopped = false;
  return {
    pause() {
      if (stopped) return;
      stopped = true;
      const now = ac.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + 0.08);
      } catch (e) { /* ignora */ }
      setTimeout(() => { try { master.disconnect(); } catch (e) { /* ignora */ } }, 150);
    },
  };
}
