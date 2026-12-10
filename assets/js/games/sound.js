// Sons dos minigames (0.7.0), gerados por código com WebAudio: sem arquivos para baixar e sem som de terceiros.
// Efeitos curtos (golpe, flecha, tiro, motor, vitória). Com 200 jogadores muita coisa acontece junto, então
// cada tipo de som tem um limite por instante e o volume geral passa por um compressor (não estoura no OBS).
//
// createGameSound() -> { set({ on, volume }), play(name, { at, gain, pitch }), engine(level), stop(), resume() }
//   at = segundos a partir de agora; volume = 0 a 100.

const LIMIT = {
  hit: [6, 0.05], clash: [3, 0.08], arrow: [5, 0.05], thud: [4, 0.06], shot: [8, 0.03], ricochet: [3, 0.08],
  kill: [3, 0.12], bump: [3, 0.09], boost: [2, 0.2], crash: [2, 0.25], spawn: [3, 0.1], finish: [3, 0.25],
  beep: [1, 0.3], go: [1, 0.5], win: [1, 2], cmd: [3, 0.1],
};

export function createGameSound() {
  let ac = null;
  let master = null;
  let noise = null;
  let on = true;
  let vol = 0.5;
  let eng = null;
  const recent = new Map(); // nome -> horários (do AudioContext) dos últimos sons

  function ensure() {
    if (ac) return ac;
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    try { ac = new AC(); } catch (e) { return null; }
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    master = ac.createGain();
    master.gain.value = vol;
    master.connect(comp);
    comp.connect(ac.destination);
    // 1 s de ruído branco, reaproveitado por todos os sons de "chiado"
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    return ac;
  }

  // o navegador só libera o som depois de um clique; no OBS ele já vem liberado
  const unlock = () => { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  function allowed(name, t) {
    const [max, win] = LIMIT[name] || [3, 0.1];
    const list = (recent.get(name) || []).filter((x) => x > t - win);
    if (list.length >= max) { recent.set(name, list); return false; }
    list.push(t);
    recent.set(name, list);
    return true;
  }

  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function tone(t, type, f0, f1, dur, peak, a = 0.005) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, a, peak, dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  function hiss(t, filter, f0, f1, q, dur, peak, a = 0.003) {
    const s = ac.createBufferSource();
    s.buffer = noise;
    const f = ac.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    const g = ac.createGain();
    env(g, t, a, peak, dur);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  const SOUNDS = {
    // golpe de espada que acerta: estalo + batida grave
    hit(t, k, p) { hiss(t, 'bandpass', 1800 * p, 900 * p, 1.2, 0.09, 0.5 * k); tone(t, 'sine', 160 * p, 60, 0.12, 0.45 * k); },
    // espada no escudo: metal
    clash(t, k, p) { tone(t, 'triangle', 1900 * p, 1700 * p, 0.18, 0.18 * k); tone(t, 'square', 2700 * p, 2500 * p, 0.12, 0.05 * k); hiss(t, 'highpass', 4000, 4000, 0.7, 0.06, 0.25 * k); },
    // flecha saindo: assobio que desce
    arrow(t, k, p) { hiss(t, 'bandpass', 3800 * p, 1300 * p, 4, 0.16, 0.35 * k, 0.01); },
    // flecha ou soco que acerta sem metal
    thud(t, k, p) { tone(t, 'sine', 210 * p, 70, 0.1, 0.5 * k); hiss(t, 'lowpass', 900, 400, 0.8, 0.05, 0.3 * k); },
    // tiro: estouro curto com soco grave
    shot(t, k, p) { hiss(t, 'lowpass', 5000 * p, 600, 0.9, 0.1, 0.6 * k, 0.001); tone(t, 'sine', 190 * p, 45, 0.09, 0.55 * k, 0.001); },
    ricochet(t, k, p) { tone(t, 'sine', 2600 * p, 900 * p, 0.14, 0.12 * k); hiss(t, 'highpass', 3000, 3000, 1, 0.04, 0.2 * k); },
    // alguém caiu: tom que desce
    kill(t, k, p) { tone(t, 'triangle', 420 * p, 110 * p, 0.28, 0.22 * k, 0.01); tone(t, 'sine', 120, 50, 0.2, 0.4 * k); },
    bump(t, k, p) { hiss(t, 'lowpass', 700 * p, 300, 1, 0.08, 0.5 * k, 0.002); tone(t, 'square', 90 * p, 60, 0.06, 0.08 * k); },
    boost(t, k, p) { tone(t, 'sawtooth', 220 * p, 880 * p, 0.32, 0.09 * k, 0.02); hiss(t, 'bandpass', 800, 3000, 1.5, 0.3, 0.2 * k, 0.03); },
    crash(t, k, p) { hiss(t, 'lowpass', 1500 * p, 200, 0.7, 0.4, 0.6 * k, 0.002); tone(t, 'square', 70, 40, 0.25, 0.12 * k); },
    spawn(t, k, p) { tone(t, 'sine', 500 * p, 1000 * p, 0.15, 0.12 * k, 0.01); },
    finish(t, k, p) { tone(t, 'triangle', 880 * p, 880 * p, 0.12, 0.2 * k); tone(t + 0.1, 'triangle', 1320 * p, 1320 * p, 0.2, 0.2 * k); },
    cmd(t, k, p) { tone(t, 'sine', 660 * p, 990 * p, 0.12, 0.12 * k, 0.01); },
    beep(t, k) { tone(t, 'sine', 660, 660, 0.16, 0.25 * k, 0.005); },
    go(t, k) { tone(t, 'sine', 990, 990, 0.45, 0.3 * k, 0.005); tone(t, 'triangle', 495, 495, 0.45, 0.15 * k, 0.005); },
    // vitória: arpejo e acorde final
    win(t, k) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(t + i * 0.12, 'triangle', f, f, 0.22, 0.22 * k, 0.01));
      for (const f of [523.25, 659.25, 783.99, 1046.5]) tone(t + 0.5, 'triangle', f, f, 1.1, 0.12 * k, 0.02);
      tone(t + 0.5, 'sine', 261.63, 261.63, 1.1, 0.2 * k, 0.02);
    },
  };

  function play(name, { at = 0, gain = 1, pitch = 1 } = {}) {
    if (!on || vol <= 0 || !SOUNDS[name]) return;
    if (!ensure() || ac.state !== 'running') { unlock(); if (!ac || ac.state !== 'running') return; }
    const t = ac.currentTime + Math.max(0, at);
    if (!allowed(name, t)) return;
    try { SOUNDS[name](t, gain, pitch); } catch (e) { /* som é enfeite: nunca derruba o jogo */ }
  }

  /** Motor da corrida: level 0 = desliga; 0..1 = mais rápido/agudo. */
  function engine(level) {
    if (!on || vol <= 0 || !level) {
      if (eng) {
        const e = eng;
        eng = null;
        try {
          e.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.15);
          setTimeout(() => { try { e.o1.stop(); e.o2.stop(); } catch (x) { /* já parou */ } }, 800);
        } catch (x) { /* sem áudio */ }
      }
      return;
    }
    if (!ensure() || ac.state !== 'running') { unlock(); return; }
    if (!eng) {
      const o1 = ac.createOscillator();
      const o2 = ac.createOscillator();
      const f = ac.createBiquadFilter();
      const g = ac.createGain();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      f.type = 'lowpass';
      f.frequency.value = 420;
      f.Q.value = 3;
      g.gain.value = 0.0001;
      o1.connect(f);
      o2.connect(f);
      f.connect(g).connect(master);
      o1.start();
      o2.start();
      eng = { o1, o2, f, g };
    }
    const t = ac.currentTime;
    const base = 48 + level * 55;
    eng.o1.frequency.setTargetAtTime(base, t, 0.3);
    eng.o2.frequency.setTargetAtTime(base * 1.51, t, 0.3);
    eng.f.frequency.setTargetAtTime(300 + level * 600, t, 0.3);
    eng.g.gain.setTargetAtTime(0.07, t, 0.3);
  }

  return {
    set({ on: o, volume } = {}) {
      if (o !== undefined) on = Boolean(o);
      if (volume !== undefined) vol = Math.max(0, Math.min(1, Number(volume) / 100 || 0));
      if (master) master.gain.setTargetAtTime(on ? vol : 0, ac.currentTime, 0.05);
      if (!on || vol <= 0) engine(0);
    },
    play,
    engine,
    resume: unlock,
    stop() { engine(0); },
    destroy() {
      engine(0);
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
      if (ac) ac.close().catch(() => {});
      ac = null;
    },
  };
}
