// Desenho dos minigames (Fase 4; cenários e movimentos novos na Fase 6) num canvas 1920x1080. Só DESENHA: o resultado vem de games/logic.js
// (a mesma simulação que o servidor roda). Aqui pode usar Math.random/sin/cos à vontade (confete, enfeites).
//
// createGameView(canvas, { lang, sound }) -> { setGame(game, serverNow), addInput(id, input), end(id, result, cancelled),
//                                        setProps(p), onShow(fn), destroy() }
// sound = false: nunca toca som (prévias do editor e do sorteio, para não somar com o OBS).
import { simulate, ARENA, SHOOTER, RACE, RACE_STATE, CLASSES } from './logic.js';
import { RACE3 } from './sim3.js';
import { createGameSound } from './sound.js';

const W = 1920;
const H = 1080;
const WIN_MS = 15000;
const PALETTE = ['#a970ff', '#ff4f5e', '#ffd166', '#4cc9f0', '#39d98a', '#ff8fd0', '#f77f00', '#9be564', '#c39bff', '#ff7a90', '#6fd3f5', '#ffe066'];

const TEXT = {
  pt: {
    arena: 'Arena Medieval', shooter: 'Arena de Tiro', race: 'Corrida de Carrinhos',
    players: '{n} participantes', starts: 'Começa em', go: 'JÁ!', winner: 'VENCEDOR', alive: 'Vivos', kills: 'abates',
    lap: 'Volta {a}/{b}', cmds: { arena: 'No chat: !atacar ou !defender (só quem está no jogo)', race: 'No chat: !turbo (só quem está no jogo)', shooter: '' },
    first: 'Primeiro sangue! {a} derrubou {b}', elim: '{a} eliminou {b}', left: 'Restam {n}!', duel: 'Duelo final: {a} x {b}!',
    crit: 'Golpe crítico de {a}!', block: '{a} bloqueou!', cmdAtk: '{a} usou !atacar', cmdDef: '{a} usou !defender', cmdTurbo: '{a} usou !turbo',
    zone: 'A zona está fechando!', outZone: '{b} ficou fora da zona', hs: '{a} eliminou {b} com tiro na cabeça',
    boost: '{a} pegou um turbo!', oil: '{a} derrapou no óleo!', crash: '{a} bateu!', lastLap: 'Última volta!', finish: '{a} cruzou a linha em {p}º!',
    place: '{p}º lugar', winKills: '{k} abate(s)', test: 'TESTE',
    time: 'Tempo: {t}', killsGoal: 'Quem tiver mais abates em {t} vence!', classes: 'Guerreiros: {w}  ·  Arqueiros: {a}',
  },
  en: {
    arena: 'Medieval Arena', shooter: 'Shooting Arena', race: 'Kart Race',
    players: '{n} players', starts: 'Starts in', go: 'GO!', winner: 'WINNER', alive: 'Alive', kills: 'kills',
    lap: 'Lap {a}/{b}', cmds: { arena: 'In chat: !attack or !defend (players only)', race: 'In chat: !turbo (players only)', shooter: '' },
    first: 'First blood! {a} took down {b}', elim: '{a} eliminated {b}', left: '{n} left!', duel: 'Final duel: {a} vs {b}!',
    crit: 'Critical hit by {a}!', block: '{a} blocked!', cmdAtk: '{a} used !attack', cmdDef: '{a} used !defend', cmdTurbo: '{a} used !turbo',
    zone: 'The zone is closing!', outZone: '{b} got caught outside the zone', hs: '{a} took out {b} with a headshot',
    boost: '{a} grabbed a turbo!', oil: '{a} slipped on oil!', crash: '{a} crashed!', lastLap: 'Final lap!', finish: '{a} crossed the line in {p}!',
    place: '{p} place', winKills: '{k} kill(s)', test: 'TEST',
    time: 'Time: {t}', killsGoal: 'Most kills in {t} wins!', classes: 'Warriors: {w}  ·  Archers: {a}',
  },
};

const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Curva suave que passa por p1 (t=0) e p2 (t=1), usando os vizinhos p0 e p3. */
const catmull = (p0, p1, p2, p3, t) => {
  const t2 = t * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t2 * t);
};
/** Números "aleatórios" repetíveis para o cenário (o mesmo jogo desenha o mesmo cenário). */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function colorOf(name) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** Cor mais clara (k > 0) ou mais escura (k < 0). */
function shade(hex, k) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  const c = m ? [1, 2, 3].map((j) => parseInt(m[j], 16)) : [169, 112, 255];
  const to = k > 0 ? 255 : 0;
  const a = Math.abs(k);
  return `rgb(${c.map((v) => Math.round(v + (to - v) * a)).join(',')})`;
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;
// classes antigas (fo-games-1/2) desenhadas com o visual novo
const OLD_CLS = { sword: 'warrior', shield: 'warrior', bow: 'archer' };

function hexA(hex, a) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return `rgba(169,112,255,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ------------------------------------------------------------------ pista da corrida (estádio)
const TRACK = { cx: 960, cy: 610, L: 520, R: 290, width: 220 };
TRACK.P = 4 * TRACK.L + 2 * Math.PI * TRACK.R;

/** Ponto da linha central a uma fração u (0..1) da volta, com a tangente. Largada no meio da reta de baixo. */
function trackPoint(u) {
  const { cx, cy, L, R, P } = TRACK;
  let d = (((u % 1) + 1) % 1) * P;
  if (d < L) return { x: cx + d, y: cy + R, tx: 1, ty: 0 };
  d -= L;
  if (d < Math.PI * R) { const a = Math.PI / 2 - d / R; return { x: cx + L + R * Math.cos(a), y: cy + R * Math.sin(a), tx: Math.sin(a), ty: -Math.cos(a) }; }
  d -= Math.PI * R;
  if (d < 2 * L) return { x: cx + L - d, y: cy - R, tx: -1, ty: 0 };
  d -= 2 * L;
  if (d < Math.PI * R) { const a = -Math.PI / 2 - d / R; return { x: cx - L + R * Math.cos(a), y: cy + R * Math.sin(a), tx: Math.sin(a), ty: -Math.cos(a) }; }
  d -= Math.PI * R;
  return { x: cx - L + d, y: cy + R, tx: 1, ty: 0 };
}

function stadiumPath(ctx, grow = 0) {
  ctx.beginPath();
  stadiumSub(ctx, grow);
}

/** Contorno do estádio sem abrir caminho novo (para juntar dois contornos num recorte). */
function stadiumSub(ctx, grow = 0) {
  const { cx, cy, L } = TRACK;
  const R = TRACK.R + grow;
  ctx.moveTo(cx - L, cy + R);
  ctx.lineTo(cx + L, cy + R);
  ctx.arc(cx + L, cy, R, Math.PI / 2, -Math.PI / 2, true);
  ctx.lineTo(cx - L, cy - R);
  ctx.arc(cx - L, cy, R, -Math.PI / 2, Math.PI / 2, true);
  ctx.closePath();
}

// ------------------------------------------------------------------ a vista
export function createGameView(canvas, { lang = 'pt', sound = true } = {}) {
  const ctx = canvas.getContext('2d');
  canvas.width = W;
  canvas.height = H;
  const L = TEXT[lang] || TEXT.pt;
  let props = { names: 'auto', nameSize: 18, showFeed: true, showBoard: true, sceneOpacity: 100, colorA: '#a970ff', colorB: '#ff4f5e', confetti: true, sound: true, volume: 50 };
  const snd = sound ? createGameSound() : null;
  const applySound = () => { if (snd) snd.set({ on: props.sound !== false, volume: props.volume ?? 50 }); };
  applySound();
  let game = null;
  let sim = null;
  let offset = 0;
  let raf = 0;
  let shown = false;
  let showCb = () => {};
  let st = null; // estado do desenho (feed, narração, contadores)
  const stars = Array.from({ length: 140 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.6 + 0.3 }));
  const crowd = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), c: PALETTE[Math.floor(Math.random() * PALETTE.length)] }));

  function resetState() {
    st = {
      done: 0, feed: [], narr: [], narrNow: null, kills: new Int32Array(game.players.length),
      atkUntil: new Int32Array(game.players.length), defUntil: new Int32Array(game.players.length), boostUntil: new Int32Array(game.players.length),
      firstBlood: false, zoneSaid: false, lastLapSaid: false, duelSaid: false, leftSaid: new Set(), confetti: [], confettiOn: false,
      colors: game.players.map((p) => colorOf(p.n)), sndDone: 0, beep: 99, goSaid: false, winSaid: false,
    };
  }

  // ---------------------------------------------------------------- som (0.7.0)
  const kills3 = () => sim && sim.win === 'kills';
  const clsName = (i) => (sim.classes ? sim.classes[sim.cls[i]] : OLD_CLS[CLASSES[sim.cls[i]]] || 'warrior');
  /** Toca os sons dos eventos da rodada r, cada um no instante em que aparece no desenho. */
  function soundRound(r, frac) {
    if (!snd) return;
    const ev = sim.events[r] || [];
    const ms = sim.roundMs / 1000;
    const at = (f) => (f - frac) * ms;
    const mode = game.mode;
    const many = game.players.length > 60 ? 0.6 : 1;
    for (const e of ev) {
      const jit = ((e.a * 13 + (e.b || 0) * 7) % 10) * 0.006; // espalha os sons que cairiam juntos
      if (e.t === 'cmd') snd.play('cmd', { at: at(0.05) });
      if (mode === 'arena') {
        const f = e.f !== undefined ? e.f : 0.5 + (e.s || 0) * 0.2 + jit; // 0.10.5: fo-games-4 traz o instante do golpe
        const ranged = e.rg !== undefined ? e.rg : (e.t === 'hit' || e.t === 'miss') && clsName(e.a) === 'archer';
        if ((e.t === 'hit' || e.t === 'miss') && ranged) snd.play('arrow', { at: at(f - 0.1), gain: 0.8 * many });
        if (e.t === 'hit') snd.play(ranged ? 'thud' : 'hit', { at: at(f), gain: (e.crit ? 1 : 0.75) * many, pitch: e.crit ? 0.85 : 0.9 + jit * 3 });
        if (e.t === 'block' && !e.rg) snd.play('clash', { at: at(f), gain: 0.8 * many, pitch: 0.9 + jit * 3 });
        if (e.t === 'counter') snd.play('hit', { at: at(f), gain: 0.7 * many });
        if (e.t === 'kill') snd.play('kill', { at: at(f + 0.05), gain: 0.8 });
      } else if (mode === 'shooter') {
        if (e.t === 'shot') {
          const f = e.f !== undefined ? e.f : 0.42 + ((e.a * 7) % 10) * 0.035;
          snd.play('shot', { at: at(f), gain: 0.55 * many, pitch: 0.85 + ((e.a * 3) % 7) * 0.05 });
          if (e.blk) snd.play('ricochet', { at: at(f + 0.08), gain: 0.6 * many });
        }
        if (e.t === 'kill') snd.play('kill', { at: at(0.7), gain: 0.7 });
        if (e.t === 'spawn') snd.play('spawn', { at: at(0.1), gain: 0.5 });
      } else {
        if (e.t === 'boost') snd.play('boost', { at: at(0.1) });
        if (e.t === 'crash') snd.play('crash', { at: at(0.1), gain: 0.8 });
        if (e.t === 'bump') snd.play('bump', { at: at(0.2 + jit * 8), gain: 0.7 });
        if (e.t === 'finish' && e.pos <= 3) snd.play('finish', { at: at(0.5) });
      }
    }
  }

  function show(on) {
    if (on === shown) return;
    shown = on;
    showCb(on);
  }

  function now() { return Date.now() + offset; }
  const name = (i) => (game.players[i] ? game.players[i].n : '?');

  // ---------------------------------------------------------------- narração e feed
  function say(text) {
    st.narr.push(text);
    if (st.narr.length > 3) st.narr.shift();
  }
  function feed(text, color) {
    st.feed.push({ text, color, at: performance.now() });
    if (st.feed.length > 7) st.feed.shift();
  }

  function aliveAt(r) {
    const f = sim.frames[Math.min(r, sim.frames.length - 1)];
    if (!f.hp) return game.players.length;
    let n = 0;
    for (let i = 0; i < f.hp.length; i += 1) if (f.hp[i] > 0) n += 1;
    return n;
  }

  function processRound(r, quiet) {
    const ev = sim.events[r] || [];
    const mode = game.mode;
    for (const e of ev) {
      if (e.t === 'kill' && e.a >= 0) st.kills[e.a] += 1;
      if (e.t === 'cmd') {
        if (e.c === 'atk') st.atkUntil[e.a] = r + 2;
        if (e.c === 'def') st.defUntil[e.a] = r + 2;
        if (e.c === 'turbo') st.boostUntil[e.a] = r + 4;
      }
      if (quiet) continue;
      if (e.t === 'cmd') feed(fill(e.c === 'atk' ? L.cmdAtk : e.c === 'def' ? L.cmdDef : L.cmdTurbo, { a: name(e.a) }), props.colorA);
      if (e.t === 'kill') {
        if (e.zone) feed(fill(L.outZone, { b: name(e.b) }), '#ff8a8a');
        else feed(fill(e.hs ? L.hs : L.elim, { a: name(e.a), b: name(e.b) }), st.colors[e.a]);
        if (!st.firstBlood && e.a >= 0) { st.firstBlood = true; say(fill(L.first, { a: name(e.a), b: name(e.b) })); }
      }
      if (mode === 'arena' && e.t === 'hit' && e.crit && e.d >= 40 && Math.random() < 0.15) say(fill(L.crit, { a: name(e.a) }));
      if (mode === 'race') {
        if (e.t === 'boost') feed(fill(L.boost, { a: name(e.a) }), '#ffd166');
        if (e.t === 'oil') feed(fill(L.oil, { a: name(e.a) }), '#c9a36b');
        if (e.t === 'crash') { feed(fill(L.crash, { a: name(e.a) }), '#ff8a8a'); if (Math.random() < 0.3) say(fill(L.crash, { a: name(e.a) })); }
        if (e.t === 'finish' && e.pos <= 3) say(fill(L.finish, { a: name(e.a), p: e.pos }));
      }
    }
    if (quiet) return;
    if (kills3()) {
      if (r === 1) say(fill(L.killsGoal, { t: mmss(sim.time) }));
    } else if (mode !== 'race') {
      const n = aliveAt(r);
      for (const k of [10, 5, 3]) if (n <= k && n > 2 && game.players.length > k && !st.leftSaid.has(k)) { st.leftSaid.add(k); say(fill(L.left, { n })); }
      if (n === 2 && !st.duelSaid && game.players.length > 2) {
        st.duelSaid = true;
        const f = sim.frames[r];
        const two = [];
        for (let i = 0; i < f.hp.length; i += 1) if (f.hp[i] > 0) two.push(name(i));
        say(fill(L.duel, { a: two[0], b: two[1] }));
      }
      if (mode === 'shooter' && r === 6 && !st.zoneSaid) { st.zoneSaid = true; say(L.zone); }
    } else if (!st.lastLapSaid) {
      const f = sim.frames[r];
      let max = -1e9;
      for (let i = 0; i < f.p.length; i += 1) max = Math.max(max, f.p[i]);
      if (max >= RACE.lap * (RACE.laps - 1)) { st.lastLapSaid = true; say(L.lastLap); }
    }
  }

  // ---------------------------------------------------------------- fundo e textos
  function background() {
    const a = props.sceneOpacity / 100;
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    const g = ctx.createRadialGradient(W / 2, H * 0.55, 100, W / 2, H * 0.55, 1200);
    g.addColorStop(0, '#2a1440');
    g.addColorStop(0.6, '#140a22');
    g.addColorStop(1, '#07040c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (const s of stars) { ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function text(str, x, y, { size = 24, color = '#fff', align = 'center', font = 'Barlow Condensed', weight = '700', stroke = true, base = 'middle' } = {}) {
    ctx.font = `${weight} ${size}px '${font}', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = base;
    if (stroke) {
      ctx.lineWidth = Math.max(3, size / 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineJoin = 'round';
      ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function titleBar() {
    const g = ctx.createLinearGradient(560, 0, 1360, 0);
    g.addColorStop(0, hexA(props.colorA, 0));
    g.addColorStop(0.5, hexA(props.colorA, 0.55));
    g.addColorStop(1, hexA(props.colorB, 0));
    ctx.fillStyle = g;
    ctx.fillRect(460, 22, 1000, 66);
    text(`${L[game.mode].toUpperCase()}${game.title ? `  ·  ${game.title}` : ''}`, W / 2, 56, { size: 40, font: 'Cinzel' });
    if (game.test) text(L.test, W / 2, 100, { size: 20, color: '#ffd166' });
  }

  function narration(dtNow) {
    if (!st.narrNow && st.narr.length) st.narrNow = { text: st.narr.shift(), at: dtNow };
    const n = st.narrNow;
    if (!n) return;
    const age = dtNow - n.at;
    if (age > 2200) { st.narrNow = null; return; }
    const a = Math.min(1, age / 200, (2200 - age) / 300);
    ctx.save();
    ctx.globalAlpha = a;
    const y = 150;
    ctx.fillStyle = 'rgba(12,8,20,0.78)';
    roundRect(ctx, W / 2 - 520, y - 32, 1040, 64, 32);
    ctx.fill();
    ctx.strokeStyle = props.colorB;
    ctx.lineWidth = 3;
    ctx.stroke();
    text(n.text, W / 2, y + 2, { size: 34 });
    ctx.restore();
  }

  function feedBox() {
    if (!props.showFeed) return;
    const t = performance.now();
    let y = H - 40;
    for (let i = st.feed.length - 1; i >= 0; i -= 1) {
      const f = st.feed[i];
      const age = t - f.at;
      if (age > 9000) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (9000 - age) / 1000);
      ctx.font = `600 24px 'Barlow Condensed', sans-serif`;
      const w = ctx.measureText(f.text).width + 28;
      ctx.fillStyle = 'rgba(12,8,20,0.72)';
      roundRect(ctx, W - 30 - w, y - 20, w, 38, 8);
      ctx.fill();
      ctx.fillStyle = f.color || props.colorA;
      ctx.fillRect(W - 30 - w, y - 20, 5, 38);
      text(f.text, W - 44, y, { size: 24, align: 'right', stroke: false, weight: '600' });
      ctx.restore();
      y -= 46;
    }
  }

  function board(r) {
    if (!props.showBoard) return;
    const x = 30;
    let y = 120;
    ctx.fillStyle = 'rgba(12,8,20,0.72)';
    if (game.mode === 'race') {
      const f = sim.frames[r];
      const order = raceOrder(f);
      const leaderLap = Math.min(RACE.laps, Math.floor(Math.max(0, f.p[order[0]]) / RACE.lap) + 1);
      const rows = Math.min(10, order.length);
      roundRect(ctx, x, y, 330, 60 + rows * 34, 12);
      ctx.fill();
      text(fill(L.lap, { a: leaderLap, b: RACE.laps }), x + 20, y + 30, { size: 30, align: 'left', color: props.colorA });
      for (let k = 0; k < rows; k += 1) {
        const i = order[k];
        text(`${k + 1}.`, x + 20, y + 76 + k * 34, { size: 24, align: 'left', color: k === 0 ? '#ffd166' : '#ccc', stroke: false });
        ctx.fillStyle = st.colors[i];
        ctx.fillRect(x + 62, y + 66 + k * 34, 10, 20);
        text(name(i).slice(0, 20), x + 82, y + 76 + k * 34, { size: 24, align: 'left', stroke: false, weight: '600' });
      }
      return;
    }
    const alive = aliveAt(r);
    const top = st.kills.length ? [...st.kills.keys()].filter((i) => st.kills[i] > 0).sort((a, b) => st.kills[b] - st.kills[a] || a - b).slice(0, 5) : [];
    // arena com classes: quantos de cada ainda estão de pé
    let extra = '';
    if (game.mode === 'arena' && sim.classes) {
      const f = sim.frames[Math.min(r, sim.frames.length - 1)];
      let w = 0;
      let a = 0;
      for (let i = 0; i < f.hp.length; i += 1) if (f.hp[i] > 0) { if (sim.cls[i] === 0) w += 1; else a += 1; }
      extra = fill(L.classes, { w, a });
    }
    const head = extra ? 34 : 0;
    roundRect(ctx, x, y, 330, 70 + head + top.length * 34, 12);
    ctx.fill();
    if (kills3()) {
      const left = Math.max(0, sim.time - (now() - game.startAt) / 1000);
      text(fill(L.time, { t: mmss(Math.ceil(left)) }), x + 20, y + 34, { size: 32, align: 'left', color: left < 10 ? '#ffd166' : props.colorA });
    } else text(`${L.alive}: ${alive}/${game.players.length}`, x + 20, y + 34, { size: 32, align: 'left', color: props.colorA });
    if (extra) text(extra, x + 20, y + 72, { size: 20, align: 'left', stroke: false, weight: '600', color: '#ddd' });
    top.forEach((i, k) => {
      text(name(i).slice(0, 18), x + 20, y + 84 + head + k * 34, { size: 24, align: 'left', stroke: false, weight: '600', color: st.colors[i] });
      text(`${st.kills[i]} ${L.kills}`, x + 310, y + 84 + head + k * 34, { size: 22, align: 'right', stroke: false, color: '#ccc' });
    });
  }

  function showNames(count) {
    if (props.names === 'all') return true;
    if (props.names === 'top') return false;
    return count <= 40;
  }

  // ---------------------------------------------------------------- cenário pré-desenhado (Fase 6)
  // O que não se mexe (chão, muros, arquibancada, coberturas) é desenhado UMA vez em canvas fora da tela
  // e só copiado a cada quadro: fica bonito sem pesar no OBS. "back" respeita a opacidade do cenário;
  // "field" (o chão onde se joga) aparece sempre.
  let scene = { key: '', back: null, field: null, torches: [] };
  function layer() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  }
  function sceneFor(mode) {
    const key = `${mode}|${game.id}|${props.colorA}|${props.colorB}`;
    if (scene.key === key) return scene;
    const back = layer();
    const field = layer();
    const rnd = prng(hashStr(key));
    const out = { key, back, field, torches: [] };
    if (mode === 'arena') paintArena(back.getContext('2d'), field.getContext('2d'), rnd, out);
    else if (mode === 'shooter') paintShooter(back.getContext('2d'), field.getContext('2d'), rnd);
    else paintRace(back.getContext('2d'), field.getContext('2d'), rnd);
    scene = out;
    return scene;
  }
  function drawScene(mode) {
    const s = sceneFor(mode);
    const a = props.sceneOpacity / 100;
    if (a > 0) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.drawImage(s.back, 0, 0);
      ctx.restore();
    }
    ctx.drawImage(s.field, 0, 0);
  }

  /** Pontinhos de textura dentro do caminho atual (já recortado). */
  function speckle(c, rnd, count, x0, y0, w, h, colors, size = 2) {
    for (let k = 0; k < count; k += 1) {
      c.fillStyle = colors[Math.floor(rnd() * colors.length)];
      const s = size * (0.5 + rnd());
      c.fillRect(x0 + rnd() * w, y0 + rnd() * h, s, s);
    }
  }

  /** Posição suave (Catmull-Rom entre as rodadas vizinhas): sem paradas bruscas entre uma rodada e outra. */
  const fr = (k) => sim.frames[Math.max(0, Math.min(sim.frames.length - 1, k))];
  function smooth(i, r, frac) {
    let a = fr(r - 2);
    let b = fr(r - 1);
    const c = fr(r);
    let d = fr(r + 1);
    if (c.lf) {
      // modo "mais abates": quem voltou ao jogo aparece no lugar novo, sem deslizar do lugar onde caiu
      const life = c.lf[i];
      if (b.lf[i] !== life) b = c;
      if (a.lf[i] !== life) a = b;
      if (d.lf[i] !== life) d = c;
    }
    return [catmull(a.x[i], b.x[i], c.x[i], d.x[i], frac), catmull(a.y[i], b.y[i], c.y[i], d.y[i], frac)];
  }

  // ---------------------------------------------------------------- arena medieval
  const AX = (W - ARENA.w) / 2;
  const AY = 220;
  const ACX = W / 2;
  const ACY = AY + ARENA.h / 2;

  function paintArena(b, f, rnd, out) {
    const rx = ARENA.w / 2;
    const ry = ARENA.h / 2;
    // fundo: noite e arquibancada de pedra com o público
    const sky = b.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#120a1c');
    sky.addColorStop(1, '#07050b');
    b.fillStyle = sky;
    b.fillRect(0, 0, W, H);
    for (let k = 7; k >= 0; k -= 1) {
      const g = 70 + k * 30;
      b.beginPath();
      b.ellipse(ACX, ACY, rx + g, ry + g * 0.75, 0, 0, Math.PI * 2);
      b.fillStyle = k % 2 ? '#2e2630' : '#3a3039';
      b.fill();
    }
    const skin = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
    const cloth = ['#7a2e3a', '#2e4a7a', '#4f6b2e', '#6b4f2e', '#5a2e6b', '#8a7a3a', props.colorA, props.colorB];
    for (let k = 0; k < 1800; k += 1) {
      const ang = rnd() * Math.PI * 2;
      const g = 80 + rnd() * 220;
      const x = ACX + Math.cos(ang) * (rx + g);
      const y = ACY + Math.sin(ang) * (ry + g * 0.75);
      if (y > H + 10 || y < -10 || x < -10 || x > W + 10) continue;
      const shade = 1 - (g - 80) / 400;
      b.globalAlpha = 0.5 + shade * 0.4;
      b.fillStyle = cloth[Math.floor(rnd() * cloth.length)];
      b.fillRect(x - 4, y - 1, 8, 7);
      b.fillStyle = skin[Math.floor(rnd() * skin.length)];
      b.beginPath();
      b.arc(x, y - 4, 3.2, 0, Math.PI * 2);
      b.fill();
    }
    b.globalAlpha = 1;
    // estandartes pendurados no muro
    for (let k = 0; k < 14; k += 1) {
      const ang = Math.PI + 0.12 + (k / 13) * (Math.PI - 0.24);
      const x = ACX + Math.cos(ang) * (rx + 62);
      const y = ACY + Math.sin(ang) * (ry + 62);
      b.fillStyle = k % 2 ? props.colorA : props.colorB;
      b.beginPath();
      b.moveTo(x - 13, y - 26);
      b.lineTo(x + 13, y - 26);
      b.lineTo(x + 13, y + 10);
      b.lineTo(x, y + 2);
      b.lineTo(x - 13, y + 10);
      b.closePath();
      b.fill();
      b.fillStyle = 'rgba(255,209,102,0.85)';
      b.fillRect(x - 15, y - 29, 30, 4);
    }
    // chão de areia com muro de pedra
    f.save();
    f.beginPath();
    f.ellipse(ACX, ACY, rx + 46, ry + 46, 0, 0, Math.PI * 2);
    f.fillStyle = '#5d5249';
    f.fill();
    // pedras do muro
    f.lineWidth = 2;
    f.strokeStyle = 'rgba(20,14,10,0.55)';
    for (let k = 0; k < 120; k += 1) {
      const ang = (k / 120) * Math.PI * 2;
      f.beginPath();
      f.moveTo(ACX + Math.cos(ang) * (rx + 12), ACY + Math.sin(ang) * (ry + 12));
      f.lineTo(ACX + Math.cos(ang) * (rx + 46), ACY + Math.sin(ang) * (ry + 46));
      f.stroke();
    }
    f.beginPath();
    f.ellipse(ACX, ACY, rx + 29, ry + 29, 0, 0, Math.PI * 2);
    f.stroke();
    f.beginPath();
    f.ellipse(ACX, ACY, rx + 46, ry + 46, 0, 0, Math.PI * 2);
    f.lineWidth = 5;
    f.strokeStyle = '#8a7d70';
    f.stroke();
    // areia
    f.beginPath();
    f.ellipse(ACX, ACY, rx + 12, ry + 12, 0, 0, Math.PI * 2);
    const sand = f.createRadialGradient(ACX, ACY - 60, 60, ACX, ACY, rx);
    sand.addColorStop(0, '#d8b87e');
    sand.addColorStop(0.7, '#bf9a62');
    sand.addColorStop(1, '#9a774a');
    f.fillStyle = sand;
    f.fill();
    f.clip();
    speckle(f, rnd, 5200, ACX - rx - 20, ACY - ry - 20, ARENA.w + 40, ARENA.h + 40, ['rgba(255,240,210,0.25)', 'rgba(90,60,30,0.22)', 'rgba(60,40,20,0.18)']);
    // marcas de rastelo e manchas
    f.strokeStyle = 'rgba(120,88,50,0.16)';
    f.lineWidth = 3;
    for (let k = 1; k <= 6; k += 1) {
      f.beginPath();
      f.ellipse(ACX, ACY, (rx * k) / 7, (ry * k) / 7, 0, 0, Math.PI * 2);
      f.stroke();
    }
    for (let k = 0; k < 26; k += 1) {
      f.fillStyle = `rgba(110,80,45,${0.06 + rnd() * 0.08})`;
      f.beginPath();
      f.ellipse(ACX + (rnd() - 0.5) * rx * 1.7, ACY + (rnd() - 0.5) * ry * 1.7, 30 + rnd() * 70, 14 + rnd() * 30, rnd() * 3, 0, Math.PI * 2);
      f.fill();
    }
    // sombra do muro na areia
    const vig = f.createRadialGradient(ACX, ACY, ry * 0.6, ACX, ACY, rx + 12);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(30,15,5,0.45)');
    f.fillStyle = vig;
    f.fillRect(0, 0, W, H);
    f.restore();
    // tochas (base desenhada aqui; o fogo é desenhado ao vivo)
    for (let k = 0; k < 10; k += 1) {
      const ang = (k / 10) * Math.PI * 2 + 0.31;
      const x = ACX + Math.cos(ang) * (rx + 29);
      const y = ACY + Math.sin(ang) * (ry + 29);
      if (y > H - 20) continue;
      f.fillStyle = '#3b2a1c';
      f.fillRect(x - 3, y - 18, 6, 20);
      f.fillStyle = '#6b5440';
      f.beginPath();
      f.moveTo(x - 9, y - 20);
      f.lineTo(x + 9, y - 20);
      f.lineTo(x + 5, y - 12);
      f.lineTo(x - 5, y - 12);
      f.closePath();
      f.fill();
      out.torches.push({ x, y: y - 22, p: rnd() * 10 });
    }
  }

  function torches(t) {
    for (const tc of scene.torches) {
      const fl = 0.85 + Math.sin(t / 90 + tc.p) * 0.08 + Math.sin(t / 37 + tc.p * 2) * 0.07;
      const g = ctx.createRadialGradient(tc.x, tc.y, 2, tc.x, tc.y, 90 * fl);
      g.addColorStop(0, 'rgba(255,190,90,0.35)');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(tc.x - 90, tc.y - 90, 180, 180);
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(tc.x - 7, tc.y + 2);
      ctx.quadraticCurveTo(tc.x - 6, tc.y - 12 * fl, tc.x + Math.sin(t / 60 + tc.p) * 3, tc.y - 22 * fl);
      ctx.quadraticCurveTo(tc.x + 6, tc.y - 12 * fl, tc.x + 7, tc.y + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff1b8';
      ctx.beginPath();
      ctx.ellipse(tc.x, tc.y - 4, 3, 7 * fl, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Soldado = cilindro estilizado (0.7.0). Corpo, rosto e chapéu/capacete ficam numa imagem guardada por
  // cor, classe, tamanho e lado; a cada quadro só a arma (que balança) e a vida são desenhadas.
  const sprites = new Map();
  function fighterSprite(color, cls, rad, face) {
    const key = `${color}|${cls}|${rad}|${face}|${props.colorA}|${props.colorB}`;
    let s = sprites.get(key);
    if (s) return s;
    if (sprites.size > 400) sprites.clear();
    const cw = Math.ceil(rad * 4.4);
    const ch = Math.ceil(rad * 4.6);
    const ox = cw / 2;
    const oy = Math.round(rad * 2.9);
    const cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;
    const c = cv.getContext('2d');
    c.translate(ox, oy);
    c.scale(face, 1);
    const hw = rad * 0.78;
    const top = -rad * 0.85;
    const bot = rad * 0.8;
    const cr = rad * 0.3;
    const line = '#140a1e';
    if (cls === 'archer') {
      // aljava nas costas
      c.save();
      c.rotate(-0.35);
      c.fillStyle = '#6b4424';
      roundRect(c, -hw - rad * 0.15, top - rad * 0.35, rad * 0.38, rad * 1.2, rad * 0.12);
      c.fill();
      c.strokeStyle = line;
      c.lineWidth = 1.5;
      c.stroke();
      c.strokeStyle = '#f3e3c3';
      c.lineWidth = 1.5;
      for (let k = 0; k < 3; k += 1) { c.beginPath(); c.moveTo(-hw + k * rad * 0.1, top - rad * 0.35); c.lineTo(-hw - rad * 0.05 + k * rad * 0.1, top - rad * 0.65); c.stroke(); }
      c.restore();
    }
    // corpo: lado do cilindro com luz vindo da frente-esquerda
    const g = c.createLinearGradient(-hw, 0, hw, 0);
    g.addColorStop(0, shade(color, -0.4));
    g.addColorStop(0.38, shade(color, 0.18));
    g.addColorStop(0.7, color);
    g.addColorStop(1, shade(color, -0.5));
    c.beginPath();
    c.moveTo(-hw, top);
    c.lineTo(-hw, bot);
    c.ellipse(0, bot, hw, cr, 0, Math.PI, 0, true);
    c.lineTo(hw, top);
    c.closePath();
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = line;
    c.stroke();
    // cinto (guerreiro) ou alça da aljava (arqueiro)
    if (cls === 'warrior') {
      c.fillStyle = '#3b2a1c';
      c.beginPath();
      c.moveTo(-hw, rad * 0.18);
      c.ellipse(0, rad * 0.18, hw, cr, 0, Math.PI, 0, true);
      c.lineTo(hw, rad * 0.36);
      c.ellipse(0, rad * 0.36, hw, cr, 0, 0, Math.PI, false);
      c.closePath();
      c.fill();
      c.fillStyle = '#ffd166';
      c.fillRect(hw * 0.25, rad * 0.32, rad * 0.22, rad * 0.22);
    } else {
      c.strokeStyle = '#6b4424';
      c.lineWidth = Math.max(2, rad * 0.16);
      c.beginPath();
      c.moveTo(-hw * 0.8, top + rad * 0.3);
      c.lineTo(hw * 0.75, bot - rad * 0.1);
      c.stroke();
    }
    // tampa de cima
    c.beginPath();
    c.ellipse(0, top, hw, cr, 0, 0, Math.PI * 2);
    c.fillStyle = shade(color, 0.32);
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = line;
    c.stroke();
    // olhos virados para a frente
    const ey = top + rad * 0.48;
    for (const ex of [hw * 0.18, hw * 0.62]) {
      c.fillStyle = '#fff';
      c.beginPath(); c.ellipse(ex, ey, rad * 0.13, rad * 0.17, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#140a1e';
      c.beginPath(); c.arc(ex + rad * 0.05, ey + rad * 0.02, rad * 0.075, 0, Math.PI * 2); c.fill();
    }
    if (cls === 'warrior') {
      // capacete de aço com aba, protetor de nariz e penacho
      const hg = c.createLinearGradient(-hw, 0, hw, 0);
      hg.addColorStop(0, '#7d8492');
      hg.addColorStop(0.4, '#eef1f6');
      hg.addColorStop(1, '#5c6370');
      c.beginPath();
      c.ellipse(0, top + rad * 0.02, hw * 1.08, rad * 0.95, 0, Math.PI, 0);
      c.closePath();
      c.fillStyle = hg;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#3b404a';
      c.stroke();
      c.fillStyle = '#9aa1ad';
      roundRect(c, -hw * 1.14, top - rad * 0.06, hw * 2.28, rad * 0.2, rad * 0.08);
      c.fill();
      c.stroke();
      c.fillStyle = '#9aa1ad';
      c.fillRect(hw * 0.36, top + rad * 0.1, rad * 0.12, rad * 0.42);
      c.fillStyle = props.colorB;
      c.beginPath();
      c.moveTo(-rad * 0.1, top - rad * 0.9);
      c.quadraticCurveTo(-rad * 0.9, top - rad * 1.45, -rad * 1.05, top - rad * 0.45);
      c.quadraticCurveTo(-rad * 0.55, top - rad * 0.95, rad * 0.12, top - rad * 0.78);
      c.closePath();
      c.fill();
      c.strokeStyle = line;
      c.lineWidth = 1.5;
      c.stroke();
      // escudo redondo na lateral
      c.beginPath();
      c.ellipse(-hw * 0.95, rad * 0.15, rad * 0.32, rad * 0.5, 0, 0, Math.PI * 2);
      c.fillStyle = props.colorA;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#ffd166';
      c.stroke();
    } else {
      // chapéu pontudo com aba e pena
      c.fillStyle = '#3f7a3a';
      c.beginPath();
      c.moveTo(hw * 1.2, top + rad * 0.02);
      c.quadraticCurveTo(hw * 0.4, top - rad * 0.95, -hw * 1.45, top - rad * 0.75);
      c.quadraticCurveTo(-hw * 0.6, top - rad * 0.2, -hw * 1.1, top + rad * 0.08);
      c.closePath();
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#1f3d1c';
      c.stroke();
      c.fillStyle = '#6b4424';
      c.beginPath();
      c.moveTo(-hw * 1.05, top + rad * 0.02);
      c.lineTo(hw * 1.15, top - rad * 0.04);
      c.lineTo(hw * 1.1, top + rad * 0.14);
      c.lineTo(-hw * 1.0, top + rad * 0.18);
      c.closePath();
      c.fill();
      c.strokeStyle = props.colorA;
      c.lineWidth = Math.max(2, rad * 0.14);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-hw * 0.2, top - rad * 0.2);
      c.quadraticCurveTo(-hw * 0.7, top - rad * 1.0, -hw * 1.5, top - rad * 1.25);
      c.stroke();
    }
    s = { cv, ox, oy };
    sprites.set(key, s);
    return s;
  }

  function drawFighter(i, x, y, hp, maxHp, rad, alpha, r, face, swing, bob) {
    const cls = clsName(i);
    ctx.save();
    ctx.globalAlpha = alpha;
    // sombra no chão (não pula junto)
    ctx.beginPath();
    ctx.ellipse(x, y + rad * 0.95, rad * 1.05, rad * 0.34, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40,20,5,0.38)';
    ctx.fill();
    if (st.atkUntil[i] >= r) { ctx.beginPath(); ctx.arc(x, y - bob, rad + 9, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,79,94,0.3)'; ctx.fill(); }
    if (st.defUntil[i] >= r) { ctx.beginPath(); ctx.arc(x, y - bob, rad + 9, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(76,201,240,0.9)'; ctx.lineWidth = 4; ctx.stroke(); }
    const sp = fighterSprite(st.colors[i], cls, rad, face);
    ctx.drawImage(sp.cv, Math.round(x - sp.ox), Math.round(y - bob - sp.oy));
    ctx.translate(x, y - bob);
    ctx.scale(face, 1);
    if (cls === 'warrior') {
      // espada na mão da frente
      ctx.save();
      ctx.translate(rad * 0.85, rad * 0.2);
      ctx.rotate(-0.5 + swing * 2.1);
      ctx.strokeStyle = '#3b2a1c';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -rad * 0.35); ctx.stroke();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-rad * 0.3, -rad * 0.35); ctx.lineTo(rad * 0.3, -rad * 0.35); ctx.stroke();
      ctx.strokeStyle = '#e8ecf4';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(0, -rad * 0.4); ctx.lineTo(0, -rad * 1.55); ctx.stroke();
      if (swing > 0.2) {
        ctx.strokeStyle = `rgba(255,255,255,${0.35 * swing})`;
        ctx.lineWidth = rad * 0.5;
        ctx.beginPath(); ctx.arc(0, 0, rad * 1.2, -2.1, -2.1 + swing * 2.1); ctx.stroke();
      }
      ctx.restore();
    } else {
      // arco na frente, corda puxada no disparo
      const pull = swing * rad * 0.45;
      ctx.strokeStyle = '#c98b4a';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(rad * 0.6, 0, rad * 0.95, -Math.PI / 2.4, Math.PI / 2.4); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(rad * 0.87, -rad * 0.88); ctx.lineTo(rad * 0.87 - pull, 0); ctx.lineTo(rad * 0.87, rad * 0.88); ctx.stroke();
    }
    ctx.restore();
    // vida
    ctx.save();
    ctx.globalAlpha = alpha;
    const bw = rad * 2.4;
    const by = y - bob - rad * 2.45;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x - bw / 2, by, bw, 6);
    const k = Math.max(0, hp / maxHp);
    ctx.fillStyle = k > 0.5 ? '#39d98a' : k > 0.25 ? '#ffd166' : '#ff4f5e';
    ctx.fillRect(x - bw / 2, by, bw * k, 6);
    ctx.restore();
  }

  function popText(str, x, y, k, color, size = 26) {
    if (k <= 0 || k >= 1) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
    text(str, x, y - 40 * k, { size, color });
    ctx.restore();
  }

  function drawArena(r, frac) {
    drawScene('arena');
    const tnow = performance.now();
    torches(tnow);
    const prev = sim.frames[r - 1];
    const cur = sim.frames[r];
    const n = game.players.length;
    if (!st.face || st.face.length !== n) st.face = new Float32Array(n).fill(1);
    const rad = n > 120 ? 11 : n > 60 ? 13 : n > 25 ? 16 : 20;
    const ev = sim.events[r] || [];
    // golpes: avanço de quem ataca e balanço da arma
    const lunge = new Map();
    for (const e of ev) {
      if (!['hit', 'miss', 'block', 'counter'].includes(e.t)) continue;
      const at = e.f !== undefined ? e.f : 0.5 + e.s * 0.2;
      const k = (frac - at + 0.06) / 0.2;
      if (k > 0 && k < 1) lunge.set(e.t === 'block' ? e.b : e.a, { to: e.t === 'block' ? e.a : e.b, k });
    }
    const base = new Map();
    const pos = (i) => {
      if (!base.has(i)) { const [px, py] = smooth(i, r, frac); base.set(i, [AX + px, AY + py]); }
      return base.get(i);
    };
    const names = showNames(aliveAt(r - 1));
    // mortos (lápides)
    for (let i = 0; i < n; i += 1) {
      if (prev.hp[i] > 0) continue;
      const x = AX + prev.x[i];
      const y = AY + prev.y[i];
      ctx.fillStyle = 'rgba(70,60,60,0.55)';
      roundRect(ctx, x - 7, y - 14, 14, 20, 6);
      ctx.fill();
      ctx.fillStyle = 'rgba(40,20,5,0.3)';
      ctx.fillRect(x - 9, y + 5, 18, 3);
    }
    const order = [];
    for (let i = 0; i < n; i += 1) if (prev.hp[i] > 0) order.push(i);
    order.sort((a, b) => pos(a)[1] - pos(b)[1]);
    for (const i of order) {
      let [x, y] = pos(i);
      const dxm = cur.x[i] - prev.x[i];
      const moving = Math.abs(dxm) + Math.abs(cur.y[i] - prev.y[i]) > 6;
      if (Math.abs(dxm) > 3) st.face[i] = dxm > 0 ? 1 : -1;
      const l = lunge.get(i);
      let swing = 0;
      if (l) {
        const [tx, ty] = pos(l.to);
        const dx = tx - x;
        const dy = ty - y;
        const d = Math.hypot(dx, dy) || 1;
        const reach = clsName(i) === 'archer' ? 6 : Math.min(26, d * 0.4);
        const push = Math.sin(l.k * Math.PI);
        x += (dx / d) * reach * push;
        y += (dy / d) * reach * push;
        if (Math.abs(dx) > 2) st.face[i] = dx > 0 ? 1 : -1;
        swing = ease(l.k);
      }
      const bob = moving && !l ? Math.abs(Math.sin(tnow / 85 + i * 1.7)) * rad * 0.18 : 0;
      const hp = frac < 0.55 ? prev.hp[i] : cur.hp[i];
      const dying = cur.hp[i] <= 0 ? clamp01((frac - 0.75) / 0.25) : 0;
      drawFighter(i, x, y, hp, sim.maxHp[i], rad, 1 - dying, r, st.face[i], swing, bob);
      if (names && !dying) text(name(i).slice(0, 16), x, y + rad + 16, { size: props.nameSize, weight: '600' });
    }
    // flechas, números de dano
    for (const e of ev) {
      const at = e.f !== undefined ? e.f : 0.5 + (e.s || 0) * 0.2;
      const k = (frac - at) / 0.35;
      if (e.t === 'hit' || e.t === 'miss') {
        const [ax, ay] = pos(e.a);
        const [bx, by] = pos(e.b);
        if (e.rg !== undefined ? e.rg : clsName(e.a) === 'archer') {
          const fk = (frac - (at - 0.1)) / 0.14;
          if (fk > 0 && fk < 1) {
            const x = lerp(ax, bx, fk);
            const y = lerp(ay, by, fk) - Math.sin(fk * Math.PI) * 40;
            const ang = Math.atan2(by - ay - 40 * Math.PI * Math.cos(fk * Math.PI), bx - ax);
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(ang);
            ctx.strokeStyle = '#f3e3c3';
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(0, 0); ctx.stroke();
            ctx.fillStyle = '#d0d4dc';
            ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(-2, -3); ctx.lineTo(-2, 3); ctx.closePath(); ctx.fill();
            ctx.restore();
          }
        }
        if (e.t === 'hit') {
          popText(e.crit ? `-${e.d}!` : `-${e.d}`, bx, by - rad - 20, k, e.crit ? '#ffd166' : '#ff6b7a', e.crit ? 32 : 24);
          const hk = (frac - at) / 0.15;
          if (hk > 0 && hk < 1) {
            ctx.save();
            ctx.globalAlpha = 1 - hk;
            ctx.strokeStyle = e.crit ? '#ffd166' : '#fff';
            ctx.lineWidth = 3;
            for (let s = 0; s < 6; s += 1) {
              const a = s * 1.05 + e.a;
              ctx.beginPath();
              ctx.moveTo(bx + Math.cos(a) * rad * (0.6 + hk), by + Math.sin(a) * rad * (0.6 + hk));
              ctx.lineTo(bx + Math.cos(a) * rad * (1.1 + hk * 1.4), by + Math.sin(a) * rad * (1.1 + hk * 1.4));
              ctx.stroke();
            }
            ctx.restore();
          }
        } else if (e.dodge && n <= 80) popText(lang === 'en' ? 'dodge!' : 'esquivou!', bx, by - rad - 20, k, '#9ef0c0', 18); // 0.10.5
        else if (n <= 60) popText('x', bx, by - rad - 20, k, '#aaa', 20);
      }
      if (e.t === 'block' && n <= 80) { const [bx, by] = pos(e.a); popText('🛡', bx, by - rad - 20, k, '#4cc9f0', 22); }
      if (e.t === 'counter') { const [bx, by] = pos(e.b); popText(`-${e.d}`, bx, by - rad - 20, k, '#ff6b7a', 22); }
    }
  }

  // ---------------------------------------------------------------- arena de tiro
  const SX = (W - SHOOTER.w) / 2;
  const SY = 190;
  const coverKind = (c, k) => (c.kind === undefined ? (k % 2 ? 1 : 0) : c.kind);

  /**
   * Obstáculos do fo-games-3: desenhados exatamente do tamanho da colisão (muro e caixote = retângulo sem girar,
   * pedra = círculo), para ninguém parecer atravessar nada.
   */
  function paintCovers3(f, covers, rnd) {
    f.fillStyle = 'rgba(0,0,0,0.35)';
    for (const c of covers) {
      if (c.kind === 0) { f.beginPath(); f.ellipse(SX + c.x + 8, SY + c.y + 10, c.r, c.r * 0.92, 0, 0, Math.PI * 2); f.fill(); } else f.fillRect(SX + c.x - c.w / 2 + 8, SY + c.y - c.h / 2 + 10, c.w, c.h);
    }
    for (const c of covers) {
      const x0 = SX + c.x - c.w / 2;
      const y0 = SY + c.y - c.h / 2;
      if (c.kind === 2) {
        // muro de tijolos
        f.save();
        f.fillStyle = '#6f7178';
        f.fillRect(x0, y0, c.w, c.h);
        f.beginPath(); f.rect(x0, y0, c.w, c.h); f.clip();
        f.fillStyle = '#878994';
        if (c.w > c.h) f.fillRect(x0, y0, c.w, c.h * 0.35); else f.fillRect(x0, y0, c.w * 0.35, c.h);
        f.strokeStyle = 'rgba(30,30,36,0.45)';
        f.lineWidth = 1.5;
        const bw = 26;
        const bh = 13;
        for (let yy = 0; yy < c.h; yy += bh) {
          f.beginPath(); f.moveTo(x0, y0 + yy); f.lineTo(x0 + c.w, y0 + yy); f.stroke();
          for (let xx = ((yy / bh) % 2) * (bw / 2); xx < c.w; xx += bw) { f.beginPath(); f.moveTo(x0 + xx, y0 + yy); f.lineTo(x0 + xx, y0 + yy + bh); f.stroke(); }
        }
        f.restore();
        f.strokeStyle = '#3d3f46';
        f.lineWidth = 2;
        f.strokeRect(x0, y0, c.w, c.h);
      } else if (c.kind === 1) {
        // caixote de madeira
        const s = c.w;
        f.fillStyle = '#8a5f36';
        f.fillRect(x0, y0, s, s);
        f.fillStyle = 'rgba(255,220,160,0.18)';
        f.fillRect(x0, y0, s, s * 0.22);
        f.strokeStyle = 'rgba(50,30,15,0.6)';
        f.lineWidth = 1.5;
        for (let p = 1; p < 4; p += 1) { f.beginPath(); f.moveTo(x0, y0 + (s * p) / 4); f.lineTo(x0 + s, y0 + (s * p) / 4); f.stroke(); }
        f.strokeStyle = '#5a3b1e';
        f.lineWidth = 5;
        f.strokeRect(x0 + 2.5, y0 + 2.5, s - 5, s - 5);
        f.beginPath(); f.moveTo(x0 + 4, y0 + 4); f.lineTo(x0 + s - 4, y0 + s - 4); f.stroke();
      } else {
        // pedra (contorno quase redondo, do tamanho da colisão)
        const x = SX + c.x;
        const y = SY + c.y;
        f.beginPath();
        const pts = 11;
        for (let p = 0; p <= pts; p += 1) {
          const a = (p / pts) * Math.PI * 2;
          const rr = c.r * (0.94 + rnd() * 0.08);
          if (p === 0) f.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else f.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        f.closePath();
        const rg = f.createRadialGradient(x - c.r * 0.35, y - c.r * 0.4, 3, x, y, c.r);
        rg.addColorStop(0, '#a5a2a0');
        rg.addColorStop(0.6, '#6e6a68');
        rg.addColorStop(1, '#45413f');
        f.fillStyle = rg;
        f.fill();
        f.strokeStyle = 'rgba(25,22,20,0.7)';
        f.lineWidth = 2;
        f.stroke();
        f.fillStyle = 'rgba(90,120,60,0.45)'; // musgo
        f.beginPath(); f.ellipse(x + c.r * 0.2, y + c.r * 0.45, c.r * 0.4, c.r * 0.18, 0, 0, Math.PI * 2); f.fill();
      }
    }
  }

  function paintShooter(b, f, rnd) {
    // em volta: mato escuro
    const g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#10160f');
    g.addColorStop(1, '#090c08');
    b.fillStyle = g;
    b.fillRect(0, 0, W, H);
    for (let k = 0; k < 90; k += 1) {
      const x = rnd() * W;
      const y = rnd() * H;
      b.fillStyle = `rgba(${30 + rnd() * 20},${50 + rnd() * 30},${25 + rnd() * 15},0.8)`;
      b.beginPath();
      b.arc(x, y, 18 + rnd() * 40, 0, Math.PI * 2);
      b.fill();
    }
    // terreno
    f.save();
    f.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(f, SX - 4, SY + 6, SHOOTER.w + 16, SHOOTER.h + 16, 20);
    f.fill();
    roundRect(f, SX - 10, SY - 10, SHOOTER.w + 20, SHOOTER.h + 20, 18);
    f.fillStyle = '#4b5a37';
    f.fill();
    f.clip();
    for (let k = 0; k < 70; k += 1) {
      f.fillStyle = rnd() < 0.5 ? `rgba(110,88,58,${0.25 + rnd() * 0.25})` : `rgba(60,82,44,${0.3 + rnd() * 0.3})`;
      f.beginPath();
      f.ellipse(SX + rnd() * SHOOTER.w, SY + rnd() * SHOOTER.h, 40 + rnd() * 120, 25 + rnd() * 70, rnd() * 3, 0, Math.PI * 2);
      f.fill();
    }
    speckle(f, rnd, 7000, SX - 10, SY - 10, SHOOTER.w + 20, SHOOTER.h + 20, ['rgba(140,160,100,0.35)', 'rgba(40,52,30,0.4)', 'rgba(120,100,70,0.3)']);
    // tufos de grama
    f.strokeStyle = 'rgba(120,150,80,0.55)';
    f.lineWidth = 1.5;
    for (let k = 0; k < 260; k += 1) {
      const x = SX + rnd() * SHOOTER.w;
      const y = SY + rnd() * SHOOTER.h;
      for (let s = -1; s <= 1; s += 1) { f.beginPath(); f.moveTo(x, y); f.lineTo(x + s * 4, y - 7 - rnd() * 4); f.stroke(); }
    }
    // trilha de terra
    f.strokeStyle = 'rgba(120,96,64,0.35)';
    f.lineWidth = 46;
    f.lineCap = 'round';
    f.beginPath();
    f.moveTo(SX, SY + SHOOTER.h * (0.2 + rnd() * 0.6));
    f.bezierCurveTo(SX + SHOOTER.w * 0.3, SY + rnd() * SHOOTER.h, SX + SHOOTER.w * 0.7, SY + rnd() * SHOOTER.h, SX + SHOOTER.w, SY + SHOOTER.h * (0.2 + rnd() * 0.6));
    f.stroke();
    f.restore();
    // cerca de sacos de areia na borda
    f.strokeStyle = '#8a7a58';
    f.lineWidth = 8;
    roundRect(f, SX - 10, SY - 10, SHOOTER.w + 20, SHOOTER.h + 20, 18);
    f.stroke();
    f.strokeStyle = 'rgba(40,30,20,0.6)';
    f.lineWidth = 2;
    f.setLineDash([22, 6]);
    f.stroke();
    f.setLineDash([]);
    // coberturas
    const covers = sim.covers || [];
    if (covers.length && covers[0].w) { paintCovers3(f, covers, rnd); return; }
    const walls = new Map();
    covers.forEach((c, k) => {
      if (coverKind(c, k) === 2) { if (!walls.has(c.g)) walls.set(c.g, []); walls.get(c.g).push(c); }
    });
    // sombras primeiro
    f.fillStyle = 'rgba(0,0,0,0.35)';
    covers.forEach((c) => { f.beginPath(); f.ellipse(SX + c.x + 9, SY + c.y + 11, c.r, c.r * 0.92, 0, 0, Math.PI * 2); f.fill(); });
    for (const segs of walls.values()) {
      const a = segs[0];
      const z = segs[segs.length - 1];
      const th = a.r * 1.7;
      f.lineCap = 'butt';
      f.strokeStyle = '#6f7178';
      f.lineWidth = th;
      f.beginPath(); f.moveTo(SX + a.x - (z.x !== a.x ? a.r : 0), SY + a.y - (z.y !== a.y ? a.r : 0)); f.lineTo(SX + z.x + (z.x !== a.x ? z.r : 0), SY + z.y + (z.y !== a.y ? z.r : 0)); f.stroke();
      // tijolos
      const horiz = z.x !== a.x;
      const x0 = SX + Math.min(a.x, z.x) - (horiz ? a.r : th / 2);
      const y0 = SY + Math.min(a.y, z.y) - (horiz ? th / 2 : a.r);
      const ww = horiz ? Math.abs(z.x - a.x) + a.r * 2 : th;
      const hh = horiz ? th : Math.abs(z.y - a.y) + a.r * 2;
      f.save();
      f.beginPath(); f.rect(x0, y0, ww, hh); f.clip();
      f.fillStyle = '#868892';
      f.fillRect(x0, y0, ww, hh * (horiz ? 0.35 : 1));
      if (!horiz) f.fillRect(x0, y0, ww * 0.35, hh);
      f.strokeStyle = 'rgba(30,30,36,0.45)';
      f.lineWidth = 1.5;
      const bw = 26;
      const bh = 13;
      for (let yy = 0; yy < hh; yy += bh) {
        f.beginPath(); f.moveTo(x0, y0 + yy); f.lineTo(x0 + ww, y0 + yy); f.stroke();
        for (let xx = ((yy / bh) % 2) * (bw / 2); xx < ww; xx += bw) { f.beginPath(); f.moveTo(x0 + xx, y0 + yy); f.lineTo(x0 + xx, y0 + yy + bh); f.stroke(); }
      }
      f.restore();
      f.strokeStyle = '#3d3f46';
      f.lineWidth = 2;
      f.strokeRect(x0, y0, ww, hh);
    }
    covers.forEach((c, k) => {
      const kind = coverKind(c, k);
      const x = SX + c.x;
      const y = SY + c.y;
      if (kind === 1) {
        const s = c.r * 1.6;
        f.save();
        f.translate(x, y);
        f.rotate((rnd() - 0.5) * 0.5);
        f.fillStyle = '#8a5f36';
        f.fillRect(-s / 2, -s / 2, s, s);
        f.fillStyle = 'rgba(255,220,160,0.18)';
        f.fillRect(-s / 2, -s / 2, s, s * 0.22);
        f.strokeStyle = 'rgba(50,30,15,0.6)';
        f.lineWidth = 1.5;
        for (let p = 1; p < 4; p += 1) { f.beginPath(); f.moveTo(-s / 2, -s / 2 + (s * p) / 4); f.lineTo(s / 2, -s / 2 + (s * p) / 4); f.stroke(); }
        f.strokeStyle = '#5a3b1e';
        f.lineWidth = 5;
        f.strokeRect(-s / 2 + 2.5, -s / 2 + 2.5, s - 5, s - 5);
        f.beginPath(); f.moveTo(-s / 2 + 4, -s / 2 + 4); f.lineTo(s / 2 - 4, s / 2 - 4); f.stroke();
        f.restore();
      } else if (kind === 0) {
        f.beginPath();
        const pts = 9;
        for (let p = 0; p <= pts; p += 1) {
          const a = (p / pts) * Math.PI * 2;
          const rr = c.r * (0.82 + rnd() * 0.2);
          if (p === 0) f.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else f.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        f.closePath();
        const rg = f.createRadialGradient(x - c.r * 0.35, y - c.r * 0.4, 3, x, y, c.r);
        rg.addColorStop(0, '#a5a2a0');
        rg.addColorStop(0.6, '#6e6a68');
        rg.addColorStop(1, '#45413f');
        f.fillStyle = rg;
        f.fill();
        f.strokeStyle = 'rgba(25,22,20,0.7)';
        f.lineWidth = 2;
        f.stroke();
        f.fillStyle = 'rgba(90,120,60,0.45)'; // musgo
        f.beginPath(); f.ellipse(x + c.r * 0.2, y + c.r * 0.45, c.r * 0.4, c.r * 0.18, 0, 0, Math.PI * 2); f.fill();
      }
    });
  }

  function drawShooter(r, frac) {
    drawScene('shooter');
    const prev = sim.frames[r - 1];
    const cur = sim.frames[r];
    const n = game.players.length;
    ctx.save();
    // zona (não existe no modo "mais abates")
    if (kills3()) ctx.globalAlpha = 0;
    const zx = SX + lerp(prev.zone.x, cur.zone.x, frac);
    const zy = SY + lerp(prev.zone.y, cur.zone.y, frac);
    const zr = lerp(prev.zone.r, cur.zone.r, frac);
    ctx.beginPath();
    ctx.rect(SX - 10, SY - 10, SHOOTER.w + 20, SHOOTER.h + 20);
    ctx.arc(zx, zy, Math.max(1, zr), 0, Math.PI * 2, true);
    ctx.fillStyle = hexA(props.colorB, 0.24);
    ctx.fill('evenodd');
    ctx.beginPath();
    ctx.arc(zx, zy, Math.max(1, zr), 0, Math.PI * 2);
    ctx.strokeStyle = props.colorA;
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 10]);
    ctx.lineDashOffset = -performance.now() / 40;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    const rad = n > 120 ? 9 : n > 50 ? 11 : 14;
    const base = new Map();
    const pos = (i) => {
      if (!base.has(i)) { const [px, py] = smooth(i, r, frac); base.set(i, [SX + px, SY + py]); }
      return base.get(i);
    };
    const ev = sim.events[r] || [];
    const aim = new Map();
    for (const e of ev) if (e.t === 'shot') aim.set(e.a, e.b);
    for (let i = 0; i < n; i += 1) {
      if (prev.hp[i] > 0) continue;
      ctx.strokeStyle = 'rgba(30,20,10,0.5)';
      ctx.lineWidth = 3;
      const x = SX + prev.x[i];
      const y = SY + prev.y[i];
      ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
    }
    const names = showNames(aliveAt(r - 1));
    for (let i = 0; i < n; i += 1) {
      // voltou ao jogo nesta rodada (modo "mais abates"): aparece aos poucos no lugar novo
      const born = cur.lf && cur.lf[i] !== prev.lf[i] && cur.hp[i] > 0;
      if (prev.hp[i] <= 0 && !born) continue;
      const [x, y] = pos(i);
      const dying = born ? 1 - clamp01(frac / 0.3) : cur.hp[i] <= 0 ? clamp01((frac - 0.6) / 0.3) : 0;
      // agachado atrás da cobertura (vem do servidor: frame.c)
      const covered = cur.c ? (frac < 0.5 ? (prev.c ? prev.c[i] : 0) : cur.c[i]) : 0;
      const rr = covered ? rad * 0.86 : rad;
      ctx.save();
      ctx.globalAlpha = 1 - dying;
      ctx.beginPath();
      ctx.ellipse(x + 3, y + 4, rr, rr * 0.85, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
      let t = aim.get(i);
      if (t === undefined && cur.tg && cur.tg[i] >= 0) t = cur.tg[i];
      if (t !== undefined && t >= 0) {
        const [tx, ty] = pos(t);
        const d = Math.hypot(tx - x, ty - y) || 1;
        ctx.strokeStyle = '#1d1f24';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ((tx - x) / d) * (rr + 11), y + ((ty - y) / d) * (rr + 11)); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fillStyle = st.colors[i];
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = covered ? '#ffd166' : '#0b0712';
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, rr * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40,50,30,0.75)'; // capacete
      ctx.fill();
      const hp = frac < 0.5 ? prev.hp[i] : cur.hp[i];
      const k = Math.max(0, hp / sim.maxHp[i]);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x - rad, y - rad - 10, rad * 2, 4);
      ctx.fillStyle = k > 0.5 ? '#39d98a' : k > 0.25 ? '#ffd166' : '#ff4f5e';
      ctx.fillRect(x - rad, y - rad - 10, rad * 2 * k, 4);
      if (names && !dying) text(name(i).slice(0, 16), x, y + rad + 14, { size: props.nameSize - 2, weight: '600' });
      ctx.restore();
    }
    // tiros (os que batem na cobertura soltam faíscas nela)
    let sparks = 0;
    for (const e of ev) {
      if (e.t !== 'shot') continue;
      const at = e.f !== undefined ? e.f : 0.42 + ((e.a * 7) % 10) * 0.035;
      const k = (frac - at) / 0.08;
      if (k <= 0 || k >= 1.6) continue;
      const [ax, ay] = pos(e.a);
      let [bx, by] = pos(e.b);
      if (e.blk) {
        if (sparks > 40) continue;
        sparks += 1;
        const c = sim.covers[e.blk - 1];
        const cx = SX + c.x;
        const cy = SY + c.y;
        const d = Math.hypot(ax - cx, ay - cy) || 1;
        if (c.w && c.kind !== 0) {
          // retângulo: ponto da borda virado para quem atirou
          const ux = (ax - cx) / d;
          const uy = (ay - cy) / d;
          const k = Math.min(Math.abs(ux) > 1e-6 ? c.w / 2 / Math.abs(ux) : 1e9, Math.abs(uy) > 1e-6 ? c.h / 2 / Math.abs(uy) : 1e9);
          bx = cx + ux * k;
          by = cy + uy * k;
        } else {
          bx = cx + ((ax - cx) / d) * c.r * 0.9;
          by = cy + ((ay - cy) / d) * c.r * 0.9;
        }
      } else if (!e.hit) { bx += ((e.a % 5) - 2) * 14; by += ((e.b % 5) - 2) * 14; }
      const kk = Math.min(1, k);
      if (k < 0.5) { ctx.fillStyle = 'rgba(255,220,120,0.9)'; ctx.beginPath(); ctx.arc(ax, ay, 5, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = e.hs ? '#ffd166' : 'rgba(255,240,200,0.9)';
      ctx.lineWidth = e.hs ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(lerp(ax, bx, Math.max(0, kk - 0.4)), lerp(ay, by, Math.max(0, kk - 0.4))); ctx.lineTo(lerp(ax, bx, kk), lerp(ay, by, kk)); ctx.stroke();
      if (k >= 1 && e.blk) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        for (let s = 0; s < 4; s += 1) {
          const a = Math.atan2(ay - by, ax - bx) + (s - 1.5) * 0.5;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(a) * (6 + (k - 1) * 22), by + Math.sin(a) * (6 + (k - 1) * 22)); ctx.stroke();
        }
        ctx.fillStyle = `rgba(200,190,170,${0.5 - (k - 1) * 0.8})`;
        ctx.beginPath(); ctx.arc(bx, by, 6 + (k - 1) * 16, 0, Math.PI * 2); ctx.fill();
      } else if (e.hit && k >= 1) { ctx.fillStyle = 'rgba(255,79,94,0.8)'; ctx.beginPath(); ctx.arc(bx, by, 6 + (k - 1) * 20, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  // ---------------------------------------------------------------- corrida
  function raceOrder(f) {
    const idx = game.players.map((_, i) => i);
    const fin = new Map(sim.placements.map((i, k) => [i, k]));
    return idx.sort((a, b) => {
      const da = f.s[a] === RACE_STATE.done;
      const db = f.s[b] === RACE_STATE.done;
      if (da && db) return fin.get(a) - fin.get(b);
      if (da !== db) return da ? -1 : 1;
      return f.p[b] - f.p[a] || a - b;
    });
  }

  function paintRace(b, f, rnd) {
    // grama cortada em faixas
    b.fillStyle = '#2f5a2a';
    b.fillRect(0, 0, W, H);
    for (let x = -H; x < W; x += 90) {
      b.fillStyle = 'rgba(255,255,255,0.035)';
      b.beginPath();
      b.moveTo(x, H); b.lineTo(x + 45, H); b.lineTo(x + 45 + H * 0.6, 0); b.lineTo(x + H * 0.6, 0);
      b.closePath();
      b.fill();
    }
    speckle(b, rnd, 6000, 0, 0, W, H, ['rgba(120,170,90,0.25)', 'rgba(20,50,20,0.3)']);
    // arquibancada coberta com o público
    b.fillStyle = 'rgba(0,0,0,0.35)';
    b.fillRect(290, 120, 1340, 112);
    b.fillStyle = '#3b3f4a';
    b.fillRect(280, 105, 1360, 112);
    for (let row = 0; row < 5; row += 1) {
      b.fillStyle = row % 2 ? '#4a4f5c' : '#555b69';
      b.fillRect(290, 125 + row * 18, 1340, 16);
    }
    const shirt = ['#e63946', '#f1faee', '#a8dadc', '#457b9d', '#ffd166', '#06d6a0', '#ef476f', props.colorA, props.colorB];
    for (let k = 0; k < 520; k += 1) {
      const x = 296 + rnd() * 1328;
      const row = Math.floor(rnd() * 5);
      const y = 132 + row * 18;
      b.fillStyle = shirt[Math.floor(rnd() * shirt.length)];
      b.fillRect(x - 3, y, 6, 6);
      b.fillStyle = ['#f1c27d', '#c68642', '#8d5524', '#ffdbac'][Math.floor(rnd() * 4)];
      b.beginPath(); b.arc(x, y - 2, 2.8, 0, Math.PI * 2); b.fill();
    }
    b.fillStyle = props.colorA;
    b.fillRect(270, 92, 1380, 16);
    b.fillStyle = 'rgba(255,255,255,0.25)';
    b.fillRect(270, 92, 1380, 4);
    // árvores
    for (let k = 0; k < 26; k += 1) {
      const side = k % 2;
      const x = side ? 40 + rnd() * 90 : W - 130 + rnd() * 90;
      const y = 120 + rnd() * (H - 160);
      const rr = 26 + rnd() * 22;
      b.fillStyle = 'rgba(0,0,0,0.3)';
      b.beginPath(); b.ellipse(x + 10, y + 12, rr, rr * 0.8, 0, 0, Math.PI * 2); b.fill();
      const tg = b.createRadialGradient(x - rr * 0.3, y - rr * 0.3, 3, x, y, rr);
      tg.addColorStop(0, '#5f9a4a');
      tg.addColorStop(1, '#244a20');
      b.fillStyle = tg;
      b.beginPath(); b.arc(x, y, rr, 0, Math.PI * 2); b.fill();
    }
    // pista
    f.save();
    stadiumPath(f, TRACK.width / 2 + 34);
    f.fillStyle = 'rgba(160,140,100,0.55)'; // brita da área de escape
    f.fill();
    stadiumPath(f, TRACK.width / 2 + 18);
    f.fillStyle = '#3d6b34';
    f.fill();
    stadiumPath(f, 0);
    f.lineWidth = TRACK.width;
    f.strokeStyle = '#34343c';
    f.stroke();
    f.restore();
    // textura do asfalto (recorta o anel da pista)
    f.save();
    f.beginPath();
    stadiumSub(f, TRACK.width / 2);
    stadiumSub(f, -TRACK.width / 2);
    f.clip('evenodd');
    speckle(f, rnd, 9000, TRACK.cx - TRACK.L - TRACK.R - 120, TRACK.cy - TRACK.R - 120, 2 * (TRACK.L + TRACK.R) + 240, 2 * TRACK.R + 240, ['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.25)'], 2);
    // marcas de pneu nas curvas
    f.strokeStyle = 'rgba(0,0,0,0.18)';
    f.lineWidth = 3;
    for (let k = 0; k < 10; k += 1) {
      const side = k % 2 ? 1 : -1;
      f.beginPath();
      f.arc(TRACK.cx + side * TRACK.L, TRACK.cy, TRACK.R + (rnd() - 0.5) * 120, side > 0 ? -1 : 2.1, side > 0 ? 1 : 4.2);
      f.stroke();
    }
    f.restore();
    // faixas das pistas
    f.save();
    f.setLineDash([30, 30]);
    f.strokeStyle = 'rgba(255,255,255,0.18)';
    f.lineWidth = 2;
    for (const g of [-TRACK.width / 4, TRACK.width / 4]) { stadiumPath(f, g); f.stroke(); }
    f.restore();
    // zebras
    for (const g of [TRACK.width / 2, -TRACK.width / 2]) {
      stadiumPath(f, g);
      f.lineWidth = 12;
      f.strokeStyle = '#f2f2f2';
      f.stroke();
      f.setLineDash([26, 26]);
      f.strokeStyle = props.colorB;
      f.stroke();
      f.setLineDash([]);
    }
    // gramado de dentro com o nome
    stadiumPath(f, -TRACK.width / 2 - 8);
    const inner = f.createLinearGradient(0, TRACK.cy - TRACK.R, 0, TRACK.cy + TRACK.R);
    inner.addColorStop(0, '#3f7536');
    inner.addColorStop(1, '#2e5a28');
    f.fillStyle = inner;
    f.fill();
    f.font = "700 90px 'Cinzel', serif";
    f.textAlign = 'center';
    f.textBaseline = 'middle';
    f.fillStyle = hexA(props.colorA, 0.45);
    f.fillText('STREAMFANTAS', TRACK.cx, TRACK.cy);
    // linha de chegada xadrez
    const x0 = TRACK.cx;
    const y0 = TRACK.cy + TRACK.R - TRACK.width / 2;
    for (let k = 0; k < 11; k += 1) {
      for (let j = 0; j < 2; j += 1) {
        f.fillStyle = (k + j) % 2 ? '#fff' : '#111';
        f.fillRect(x0 - 10 + j * 10, y0 + k * (TRACK.width / 11), 10, TRACK.width / 11);
      }
    }
  }

  function drawRace(r, frac) {
    drawScene('race');
    const prev = sim.frames[r - 1];
    const cur = sim.frames[r];
    const n = game.players.length;
    const lanes = sim.lanes;
    const laneW = (TRACK.width * 0.84) / lanes;
    const order = raceOrder(cur);
    const rank = new Map(order.map((i, k) => [i, k]));
    const names = props.names === 'all' || (props.names === 'auto' && n <= 24);
    const v3 = Boolean(sim.lat3);
    // fo-games-3: o carro é desenhado do tamanho da colisão da simulação (comprimento e largura)
    const unitPx = TRACK.P / RACE.lap;
    const latPx = TRACK.width * 0.42;
    const scale = v3 ? (RACE3.carLen * unitPx) / 34 : n > 100 ? 0.75 : n > 40 ? 0.9 : 1.1;
    const tnow = performance.now();
    const list = order.slice().reverse(); // os da frente por cima
    const spot = new Map();
    for (const i of list) {
      const p = lerp(prev.p[i], cur.p[i], frac);
      const u = p / RACE.lap;
      const pt = trackPoint(u);
      const off = v3 ? lerp(prev.l[i], cur.l[i], frac) * latPx : (sim.lane[i] - (lanes - 1) / 2) * laneW;
      let x = pt.x - pt.ty * off;
      let y = pt.y + pt.tx * off;
      let ang = Math.atan2(pt.ty, pt.tx);
      const s = cur.s[i];
      if (v3) {
        // sempre de frente para a pista; só inclina um pouco quando troca de faixa
        const dl = (cur.l[i] - prev.l[i]) * latPx;
        const dp = Math.max(8, (cur.p[i] - prev.p[i]) * unitPx);
        ang += Math.max(-0.28, Math.min(0.28, dl / dp));
        if (s === RACE_STATE.crash) { x += Math.sin(tnow / 23 + i) * 1.5; y += Math.cos(tnow / 29 + i) * 1.5; }
      } else if (s === RACE_STATE.crash) ang += tnow / 90;
      spot.set(i, [x, y]);
      ctx.save();
      if (v3 && s === RACE_STATE.done) ctx.globalAlpha = 0.45; // já cruzou a chegada: volta de desaceleração
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.scale(scale, scale);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(ctx, -15, -7, 34, 20, 6);
      ctx.fill();
      if (s === RACE_STATE.boost || s === RACE_STATE.chat || st.boostUntil[i] >= r) {
        ctx.fillStyle = s === RACE_STATE.chat || st.boostUntil[i] >= r ? props.colorA : '#ffb347';
        ctx.beginPath(); ctx.moveTo(-16, -6); ctx.lineTo(-34 - Math.random() * 12, 0); ctx.lineTo(-16, 6); ctx.closePath(); ctx.fill();
      }
      if (s === RACE_STATE.slow) { ctx.fillStyle = 'rgba(70,50,30,0.8)'; ctx.beginPath(); ctx.ellipse(-24, 0, 12, 7, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#111';
      ctx.fillRect(-12, -11, 7, 3); ctx.fillRect(6, -11, 7, 3); ctx.fillRect(-12, 8, 7, 3); ctx.fillRect(6, 8, 7, 3);
      ctx.fillStyle = '#0b0712';
      roundRect(ctx, -17, -10, 34, 20, 6);
      ctx.fill();
      ctx.fillStyle = st.colors[i];
      roundRect(ctx, -15, -8, 30, 16, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      roundRect(ctx, -13, -7, 26, 5, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(20,20,40,0.85)';
      roundRect(ctx, 2, -6, 8, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(14, -6, 3, 3); ctx.fillRect(14, 3, 3, 3);
      ctx.restore();
      if (s === RACE_STATE.crash) {
        if (v3) {
          // fumaça subindo do motor (o carro não gira nem capota)
          for (let k = 0; k < 3; k += 1) {
            const ph = ((tnow / 700 + k / 3 + i * 0.13) % 1);
            ctx.fillStyle = `rgba(90,90,96,${0.5 * (1 - ph)})`;
            ctx.beginPath(); ctx.arc(x + (k - 1) * 5, y - 8 - ph * 26, 5 + ph * 9, 0, Math.PI * 2); ctx.fill();
          }
        } else { ctx.fillStyle = '#ffd166'; for (let k = 0; k < 3; k += 1) { ctx.beginPath(); ctx.arc(x + Math.cos(tnow / 100 + k * 2) * 18, y + Math.sin(tnow / 100 + k * 2) * 18, 3, 0, Math.PI * 2); ctx.fill(); } }
      }
      if (names || rank.get(i) < 8 || st.boostUntil[i] >= r) text(name(i).slice(0, 14), x, y - 20 * scale, { size: props.nameSize - 2, weight: '600', color: rank.get(i) === 0 ? '#ffd166' : '#fff' });
    }
    // batidas entre carros: faíscas no ponto de contato
    if (v3) {
      for (const e of sim.events[r] || []) {
        if (e.t !== 'bump') continue;
        const at = 0.2 + ((e.a * 13 + e.b * 7) % 10) * 0.048;
        const k = (frac - at) / 0.18;
        if (k <= 0 || k >= 1) continue;
        const a = spot.get(e.a);
        const b = spot.get(e.b);
        if (!a || !b) continue;
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        for (let q = 0; q < 5; q += 1) {
          const ang = q * 1.26 + e.a;
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(ang) * 3, my + Math.sin(ang) * 3);
          ctx.lineTo(mx + Math.cos(ang) * (6 + k * 16), my + Math.sin(ang) * (6 + k * 16));
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  // ---------------------------------------------------------------- entrada e vencedor
  function intro(t) {
    background();
    titleBar();
    const n = game.players.length;
    text(fill(L.players, { n }), W / 2, 230, { size: 44, color: props.colorA });
    const cmd = game.chatCommands ? L.cmds[game.mode] : '';
    if (cmd) text(cmd, W / 2, 290, { size: 30, color: '#ddd' });
    if (game.mode === 'arena' && sim.classes) {
      let w = 0;
      for (const c of sim.cls) if (c === 0) w += 1;
      text(fill(L.classes, { w, a: sim.cls.length - w }), W / 2, cmd ? 328 : 290, { size: 26, color: '#ffd166' });
    } else if (kills3()) text(fill(L.killsGoal, { t: mmss(sim.time) }), W / 2, cmd ? 328 : 290, { size: 26, color: '#ffd166' });
    // nomes
    const shownN = Math.min(n, 120);
    const cols = shownN > 60 ? 8 : shownN > 24 ? 6 : 4;
    const cw = 1500 / cols;
    for (let k = 0; k < shownN; k += 1) {
      const appear = clamp01((t + 7000 - k * 35) / 400);
      if (appear <= 0) continue;
      ctx.save();
      ctx.globalAlpha = appear;
      const x = 210 + (k % cols) * cw + cw / 2;
      const y = 372 + Math.floor(k / cols) * 36;
      if (y > 900) { ctx.restore(); break; }
      text(name(k).slice(0, 18), x, y, { size: 26, weight: '600', color: st.colors[k] });
      ctx.restore();
    }
    const left = Math.ceil(-t / 1000);
    if (left <= 5) {
      const k = 1 - ((-t / 1000) % 1);
      ctx.save();
      ctx.globalAlpha = 0.9;
      text(`${left}`, W / 2, 980, { size: 120 + k * 30, font: 'Cinzel', color: props.colorB });
      ctx.restore();
    } else text(L.starts, W / 2, 980, { size: 40, color: '#ccc' });
  }

  function confettiFrame() {
    if (!props.confetti) return;
    if (!st.confettiOn) {
      st.confettiOn = true;
      for (let k = 0; k < 260; k += 1) {
        st.confetti.push({
          x: W / 2 + (Math.random() - 0.5) * 300, y: H / 2 - 100, vx: (Math.random() - 0.5) * 26, vy: -Math.random() * 22 - 6,
          r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4, c: [props.colorA, props.colorB, '#ffd166', '#ffffff'][k % 4], s: 8 + Math.random() * 8,
        });
      }
    }
    for (const p of st.confetti) {
      p.vy += 0.45;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      if (p.y > H + 20) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
  }

  function winnerCard(t) {
    const res = game.result || { winner: sim.winner };
    const i = res.winner;
    const k = clamp01(t / 600);
    ctx.save();
    ctx.fillStyle = `rgba(5,3,10,${0.55 * k})`;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = k;
    const s = 0.8 + 0.2 * ease(k);
    ctx.translate(W / 2, H / 2);
    ctx.scale(s, s);
    const g = ctx.createLinearGradient(-520, 0, 520, 0);
    g.addColorStop(0, props.colorA);
    g.addColorStop(1, props.colorB);
    ctx.fillStyle = 'rgba(12,8,20,0.92)';
    roundRect(ctx, -540, -200, 1080, 400, 30);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = g;
    ctx.stroke();
    text(L.winner, 0, -110, { size: 56, font: 'Cinzel', color: '#ffd166' });
    text(name(i), 0, 0, { size: 96, color: st.colors[i] || '#fff' });
    const sub = game.mode === 'race' ? fill(L.place, { p: 1 }) : fill(L.winKills, { k: st.kills[i] || 0 });
    text(`${L[game.mode]}  ·  ${sub}`, 0, 110, { size: 36, color: '#ddd' });
    ctx.restore();
    confettiFrame();
  }

  // ---------------------------------------------------------------- laço
  function frame() {
    raf = 0;
    if (!game || !sim) { show(false); return; }
    const t = now() - game.startAt;
    const total = sim.rounds * sim.roundMs;
    const pnow = performance.now();
    if (t > total + WIN_MS) { show(false); if (snd) snd.engine(0); return; }
    show(true);
    ctx.clearRect(0, 0, W, H);
    if (t < 0) {
      intro(t);
      const left = Math.ceil(-t / 1000);
      if (snd && left <= 3 && left < st.beep) { st.beep = left; snd.play('beep'); }
    } else {
      const r = Math.min(sim.rounds, Math.floor(t / sim.roundMs) + 1);
      const frac = t >= total ? 1 : (t - (r - 1) * sim.roundMs) / sim.roundMs;
      if (r - st.done > 4) { for (let k = st.done + 1; k < r - 1; k += 1) processRound(k, true); st.done = r - 2; }
      while (st.done < r && (st.done + 1 < r || frac > 0.55)) { st.done += 1; processRound(st.done, false); }
      if (snd && t < total) {
        if (!st.goSaid) { st.goSaid = true; if (t < 1500) snd.play('go'); }
        if (r - st.sndDone > 2) st.sndDone = r - 1; // atrasado (aba escondida): não toca tudo de uma vez
        while (st.sndDone < r) { st.sndDone += 1; soundRound(st.sndDone, st.sndDone === r ? frac : 1); }
        if (game.mode === 'race') snd.engine(0.35 + 0.65 * clamp01(t / 5000));
      }
      if (snd && t >= total && !st.winSaid) { st.winSaid = true; snd.engine(0); if (t - total < 3000) snd.play('win'); }
      if (game.mode === 'arena') drawArena(r, frac);
      else if (game.mode === 'shooter') drawShooter(r, frac);
      else drawRace(r, frac);
      titleBar();
      board(r);
      feedBox();
      if (t < 900) { ctx.save(); ctx.globalAlpha = 1 - t / 900; text(L.go, W / 2, H / 2, { size: 200, font: 'Cinzel', color: props.colorB }); ctx.restore(); }
      if (t >= total) winnerCard(t - total);
      else narration(pnow);
    }
    raf = requestAnimationFrame(frame);
  }

  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  return {
    setGame(g, serverNow) {
      if (!g || g.status === 'cancelled') { game = null; sim = null; show(false); if (snd) snd.engine(0); return; }
      const same = game && game.id === g.id;
      game = { ...g, inputs: (g.inputs || []).slice() };
      if (serverNow) offset = serverNow - Date.now();
      sim = simulate(game);
      if (!same) resetState();
      kick();
    },
    addInput(id, input) {
      if (!game || game.id !== id) return;
      if (game.inputs.some((x) => x.r === input.r && x.i === input.i && x.c === input.c)) return;
      game.inputs.push(input);
      sim = simulate(game);
      kick();
    },
    end(id, result, cancelled) {
      if (!game || game.id !== id) return;
      if (cancelled) { game = null; sim = null; show(false); if (snd) snd.engine(0); return; }
      game.result = result;
      game.status = 'done';
      kick();
    },
    setProps(p) { props = { ...props, ...p }; applySound(); kick(); },
    onShow(fn) { showCb = fn; },
    active() { return Boolean(game) && shown; },
    destroy() { if (raf) cancelAnimationFrame(raf); raf = 0; game = null; if (snd) snd.destroy(); },
  };
}
