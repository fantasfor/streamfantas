// Desenho dos minigames (Fase 4) num canvas 1920x1080. Só DESENHA: o resultado vem de games/logic.js
// (a mesma simulação que o servidor roda). Aqui pode usar Math.random/sin/cos à vontade (confete, enfeites).
//
// createGameView(canvas, { lang }) -> { setGame(game, serverNow), addInput(id, input), end(id, result, cancelled),
//                                        setProps(p), onShow(fn), destroy() }
import { simulate, ARENA, SHOOTER, RACE, RACE_STATE, CLASSES } from './logic.js';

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
  },
};

const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

function colorOf(name) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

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
  const { cx, cy, L } = TRACK;
  const R = TRACK.R + grow;
  ctx.beginPath();
  ctx.moveTo(cx - L, cy + R);
  ctx.lineTo(cx + L, cy + R);
  ctx.arc(cx + L, cy, R, Math.PI / 2, -Math.PI / 2, true);
  ctx.lineTo(cx - L, cy - R);
  ctx.arc(cx - L, cy, R, -Math.PI / 2, Math.PI / 2, true);
  ctx.closePath();
}

// ------------------------------------------------------------------ a vista
export function createGameView(canvas, { lang = 'pt' } = {}) {
  const ctx = canvas.getContext('2d');
  canvas.width = W;
  canvas.height = H;
  const L = TEXT[lang] || TEXT.pt;
  let props = { names: 'auto', nameSize: 18, showFeed: true, showBoard: true, sceneOpacity: 100, colorA: '#a970ff', colorB: '#ff4f5e', confetti: true };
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
      colors: game.players.map((p) => colorOf(p.n)),
    };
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
    if (mode !== 'race') {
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
    roundRect(ctx, x, y, 330, 70 + top.length * 34, 12);
    ctx.fill();
    text(`${L.alive}: ${alive}/${game.players.length}`, x + 20, y + 34, { size: 32, align: 'left', color: props.colorA });
    top.forEach((i, k) => {
      text(name(i).slice(0, 18), x + 20, y + 84 + k * 34, { size: 24, align: 'left', stroke: false, weight: '600', color: st.colors[i] });
      text(`${st.kills[i]} ${L.kills}`, x + 310, y + 84 + k * 34, { size: 22, align: 'right', stroke: false, color: '#ccc' });
    });
  }

  function showNames(count) {
    if (props.names === 'all') return true;
    if (props.names === 'top') return false;
    return count <= 40;
  }

  // ---------------------------------------------------------------- arena medieval
  const AX = (W - ARENA.w) / 2;
  const AY = 220;

  function arenaFloor() {
    const cx = W / 2;
    const cy = AY + ARENA.h / 2;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, ARENA.w / 2 + 40, ARENA.h / 2 + 40, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1c1226';
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#3d2456';
    ctx.stroke();
    const g = ctx.createRadialGradient(cx, cy, 50, cx, cy, ARENA.w / 2);
    g.addColorStop(0, '#4a3646');
    g.addColorStop(1, '#2a1d2e');
    ctx.beginPath();
    ctx.ellipse(cx, cy, ARENA.w / 2 + 10, ARENA.h / 2 + 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let k = 1; k <= 3; k += 1) { ctx.beginPath(); ctx.ellipse(cx, cy, (ARENA.w / 2) * k / 4, (ARENA.h / 2) * k / 4, 0, 0, Math.PI * 2); ctx.stroke(); }
    // bandeirolas
    for (let k = 0; k < 24; k += 1) {
      const a = Math.PI + (k / 23) * Math.PI;
      const x = cx + Math.cos(a) * (ARENA.w / 2 + 40);
      const y = cy + Math.sin(a) * (ARENA.h / 2 + 40);
      ctx.fillStyle = k % 2 ? props.colorA : props.colorB;
      ctx.beginPath();
      ctx.moveTo(x - 14, y - 10);
      ctx.lineTo(x + 14, y - 10);
      ctx.lineTo(x, y + 18);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawFighter(i, x, y, hp, maxHp, rad, alpha, r) {
    const cls = CLASSES[sim.cls[i]];
    ctx.save();
    ctx.globalAlpha = alpha;
    if (st.atkUntil[i] >= r) { ctx.beginPath(); ctx.arc(x, y, rad + 9, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,79,94,0.35)'; ctx.fill(); }
    if (st.defUntil[i] >= r) { ctx.beginPath(); ctx.arc(x, y, rad + 9, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(76,201,240,0.9)'; ctx.lineWidth = 4; ctx.stroke(); }
    ctx.beginPath();
    ctx.ellipse(x, y + rad * 0.9, rad, rad * 0.35, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = st.colors[i];
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#140a1e';
    ctx.stroke();
    // capacete
    ctx.beginPath();
    ctx.arc(x, y - rad * 0.2, rad * 0.55, Math.PI, 0);
    ctx.fillStyle = '#cfd3dc';
    ctx.fill();
    ctx.lineWidth = 2;
    if (cls === 'sword') {
      ctx.strokeStyle = '#e8ecf4';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x + rad * 0.8, y + rad * 0.3); ctx.lineTo(x + rad * 1.7, y - rad * 0.9); ctx.stroke();
      ctx.strokeStyle = '#ffd166';
      ctx.beginPath(); ctx.moveTo(x + rad * 0.65, y - rad * 0.05); ctx.lineTo(x + rad * 1.15, y + rad * 0.45); ctx.stroke();
    } else if (cls === 'shield') {
      ctx.fillStyle = props.colorB;
      roundRect(ctx, x + rad * 0.55, y - rad * 0.6, rad * 0.9, rad * 1.2, 4);
      ctx.fill();
      ctx.strokeStyle = '#ffd166';
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#c98b4a';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x + rad * 0.6, y, rad * 0.95, -Math.PI / 2.4, Math.PI / 2.4); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + rad * 0.95, y - rad * 0.88); ctx.lineTo(x + rad * 0.95, y + rad * 0.88); ctx.stroke();
    }
    // vida
    const bw = rad * 2.4;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x - bw / 2, y - rad - 14, bw, 6);
    const k = Math.max(0, hp / maxHp);
    ctx.fillStyle = k > 0.5 ? '#39d98a' : k > 0.25 ? '#ffd166' : '#ff4f5e';
    ctx.fillRect(x - bw / 2, y - rad - 14, bw * k, 6);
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
    arenaFloor();
    const prev = sim.frames[r - 1];
    const cur = sim.frames[r];
    const n = game.players.length;
    const rad = n > 120 ? 11 : n > 60 ? 13 : n > 25 ? 16 : 20;
    const mv = ease(frac / 0.45);
    const ev = sim.events[r] || [];
    // lunges: deslocamento de quem ataca
    const lunge = new Map();
    for (const e of ev) {
      if (!['hit', 'miss', 'block', 'counter'].includes(e.t)) continue;
      const at = 0.5 + e.s * 0.2;
      const k = (frac - at) / 0.12;
      if (k > 0 && k < 1) lunge.set(e.t === 'block' ? e.b : e.a, { to: e.t === 'block' ? e.a : e.b, k: Math.sin(k * Math.PI) });
    }
    const pos = (i) => [AX + lerp(prev.x[i], cur.x[i], mv), AY + lerp(prev.y[i], cur.y[i], mv)];
    const names = showNames(aliveAt(r - 1));
    // mortos (lápides)
    for (let i = 0; i < n; i += 1) {
      if (prev.hp[i] > 0) continue;
      ctx.fillStyle = 'rgba(160,150,170,0.35)';
      ctx.fillRect(AX + prev.x[i] - 3, AY + prev.y[i] - 10, 6, 18);
      ctx.fillRect(AX + prev.x[i] - 8, AY + prev.y[i] - 5, 16, 5);
    }
    const order = [];
    for (let i = 0; i < n; i += 1) if (prev.hp[i] > 0) order.push(i);
    order.sort((a, b) => cur.y[a] - cur.y[b]);
    for (const i of order) {
      let [x, y] = pos(i);
      const l = lunge.get(i);
      if (l) {
        const [tx, ty] = pos(l.to);
        const dx = tx - x;
        const dy = ty - y;
        const d = Math.hypot(dx, dy) || 1;
        const reach = CLASSES[sim.cls[i]] === 'bow' ? 6 : Math.min(26, d * 0.4);
        x += (dx / d) * reach * l.k;
        y += (dy / d) * reach * l.k;
      }
      const hp = frac < 0.55 ? prev.hp[i] : cur.hp[i];
      const dying = cur.hp[i] <= 0 ? clamp01((frac - 0.75) / 0.25) : 0;
      drawFighter(i, x, y, hp, sim.maxHp[i], rad, 1 - dying, r);
      if (names && !dying) text(name(i).slice(0, 16), x, y + rad + 16, { size: props.nameSize, weight: '600' });
    }
    // flechas, números de dano
    for (const e of ev) {
      const at = 0.5 + (e.s || 0) * 0.2;
      const k = (frac - at) / 0.35;
      if (e.t === 'hit' || e.t === 'miss') {
        const [ax, ay] = pos(e.a);
        const [bx, by] = pos(e.b);
        if (CLASSES[sim.cls[e.a]] === 'bow') {
          const fk = (frac - (at - 0.1)) / 0.12;
          if (fk > 0 && fk < 1) {
            const x = lerp(ax, bx, fk);
            const y = lerp(ay, by, fk) - Math.sin(fk * Math.PI) * 40;
            ctx.strokeStyle = '#f3e3c3';
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - (bx - ax) * 0.03, y - (by - ay) * 0.03); ctx.stroke();
          }
        }
        if (e.t === 'hit') popText(e.crit ? `-${e.d}!` : `-${e.d}`, bx, by - rad - 20, k, e.crit ? '#ffd166' : '#ff6b7a', e.crit ? 32 : 24);
        else if (n <= 60) popText('x', bx, by - rad - 20, k, '#aaa', 20);
      }
      if (e.t === 'block' && n <= 80) { const [bx, by] = pos(e.a); popText('🛡', bx, by - rad - 20, k, '#4cc9f0', 22); }
      if (e.t === 'counter') { const [bx, by] = pos(e.b); popText(`-${e.d}`, bx, by - rad - 20, k, '#ff6b7a', 22); }
    }
  }

  // ---------------------------------------------------------------- arena de tiro
  const SX = (W - SHOOTER.w) / 2;
  const SY = 190;

  function drawShooter(r, frac) {
    const prev = sim.frames[r - 1];
    const cur = sim.frames[r];
    const n = game.players.length;
    const mv = ease(frac / 0.5);
    ctx.save();
    ctx.fillStyle = '#17111f';
    roundRect(ctx, SX - 10, SY - 10, SHOOTER.w + 20, SHOOTER.h + 20, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(169,112,255,0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= SHOOTER.w; x += 60) { ctx.beginPath(); ctx.moveTo(SX + x, SY); ctx.lineTo(SX + x, SY + SHOOTER.h); ctx.stroke(); }
    for (let y = 0; y <= SHOOTER.h; y += 60) { ctx.beginPath(); ctx.moveTo(SX, SY + y); ctx.lineTo(SX + SHOOTER.w, SY + y); ctx.stroke(); }
    // coberturas
    sim.covers.forEach((c, k) => {
      if (k % 2) {
        ctx.fillStyle = '#5a3d2a';
        roundRect(ctx, SX + c.x - c.r * 0.85, SY + c.y - c.r * 0.85, c.r * 1.7, c.r * 1.7, 6);
        ctx.fill();
        ctx.strokeStyle = '#8a5f3c';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(SX + c.x - c.r * 0.85, SY + c.y - c.r * 0.85); ctx.lineTo(SX + c.x + c.r * 0.85, SY + c.y + c.r * 0.85); ctx.stroke();
      } else {
        const g = ctx.createRadialGradient(SX + c.x - c.r * 0.3, SY + c.y - c.r * 0.3, 4, SX + c.x, SY + c.y, c.r);
        g.addColorStop(0, '#6d6580');
        g.addColorStop(1, '#3a3346');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(SX + c.x, SY + c.y, c.r, 0, Math.PI * 2); ctx.fill();
      }
    });
    // zona
    const zx = SX + lerp(prev.zone.x, cur.zone.x, frac);
    const zy = SY + lerp(prev.zone.y, cur.zone.y, frac);
    const zr = lerp(prev.zone.r, cur.zone.r, frac);
    ctx.beginPath();
    ctx.rect(SX - 10, SY - 10, SHOOTER.w + 20, SHOOTER.h + 20);
    ctx.arc(zx, zy, Math.max(1, zr), 0, Math.PI * 2, true);
    ctx.fillStyle = hexA(props.colorB, 0.22);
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
    const pos = (i) => [SX + lerp(prev.x[i], cur.x[i], mv), SY + lerp(prev.y[i], cur.y[i], mv)];
    const ev = sim.events[r] || [];
    const aim = new Map();
    for (const e of ev) if (e.t === 'shot') aim.set(e.a, e.b);
    for (let i = 0; i < n; i += 1) {
      if (prev.hp[i] > 0) continue;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      const x = SX + prev.x[i];
      const y = SY + prev.y[i];
      ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
    }
    const names = showNames(aliveAt(r - 1));
    for (let i = 0; i < n; i += 1) {
      if (prev.hp[i] <= 0) continue;
      const [x, y] = pos(i);
      const dying = cur.hp[i] <= 0 ? clamp01((frac - 0.6) / 0.3) : 0;
      ctx.save();
      ctx.globalAlpha = 1 - dying;
      const t = aim.get(i);
      if (t !== undefined) {
        const [tx, ty] = pos(t);
        const d = Math.hypot(tx - x, ty - y) || 1;
        ctx.strokeStyle = '#dfe3ea';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ((tx - x) / d) * (rad + 10), y + ((ty - y) / d) * (rad + 10)); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = st.colors[i];
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0b0712';
      ctx.stroke();
      const hp = frac < 0.5 ? prev.hp[i] : cur.hp[i];
      const k = Math.max(0, hp / sim.maxHp[i]);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x - rad, y - rad - 10, rad * 2, 4);
      ctx.fillStyle = k > 0.5 ? '#39d98a' : k > 0.25 ? '#ffd166' : '#ff4f5e';
      ctx.fillRect(x - rad, y - rad - 10, rad * 2 * k, 4);
      if (names && !dying) text(name(i).slice(0, 16), x, y + rad + 14, { size: props.nameSize - 2, weight: '600' });
      ctx.restore();
    }
    // tiros
    for (const e of ev) {
      if (e.t !== 'shot') continue;
      const at = 0.42 + ((e.a * 7) % 10) * 0.035;
      const k = (frac - at) / 0.08;
      if (k <= 0 || k >= 1.6) continue;
      const [ax, ay] = pos(e.a);
      let [bx, by] = pos(e.b);
      if (!e.hit) { bx += ((e.a % 5) - 2) * 14; by += ((e.b % 5) - 2) * 14; }
      const kk = Math.min(1, k);
      ctx.strokeStyle = e.hs ? '#ffd166' : 'rgba(255,240,200,0.9)';
      ctx.lineWidth = e.hs ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(lerp(ax, bx, Math.max(0, kk - 0.4)), lerp(ay, by, Math.max(0, kk - 0.4))); ctx.lineTo(lerp(ax, bx, kk), lerp(ay, by, kk)); ctx.stroke();
      if (e.hit && k >= 1) { ctx.fillStyle = 'rgba(255,79,94,0.8)'; ctx.beginPath(); ctx.arc(bx, by, 6 + (k - 1) * 20, 0, Math.PI * 2); ctx.fill(); }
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

  function raceScene() {
    // arquibancada
    ctx.fillStyle = '#1d1229';
    roundRect(ctx, 300, 150, 1320, 120, 16);
    ctx.fill();
    for (const c of crowd) {
      ctx.fillStyle = c.c;
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.arc(320 + c.x * 1280, 165 + c.y * 90, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // grama de dentro e de fora
    stadiumPath(ctx, TRACK.width / 2 + 30);
    ctx.fillStyle = '#1a2a1f';
    ctx.fill();
    stadiumPath(ctx, 0);
    ctx.lineWidth = TRACK.width;
    ctx.strokeStyle = '#2b2733';
    ctx.stroke();
    // zebras
    for (const g of [TRACK.width / 2, -TRACK.width / 2]) {
      stadiumPath(ctx, g);
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#f2f2f2';
      ctx.stroke();
      ctx.setLineDash([26, 26]);
      ctx.strokeStyle = props.colorB;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    stadiumPath(ctx, -TRACK.width / 2 - 6);
    ctx.fillStyle = '#21142f';
    ctx.fill();
    text('STREAMFANTAS', TRACK.cx, TRACK.cy, { size: 90, font: 'Cinzel', color: hexA(props.colorA, 0.35), stroke: false });
    // linha de chegada xadrez
    const x0 = TRACK.cx;
    const y0 = TRACK.cy + TRACK.R - TRACK.width / 2;
    for (let k = 0; k < 11; k += 1) {
      for (let j = 0; j < 2; j += 1) {
        ctx.fillStyle = (k + j) % 2 ? '#fff' : '#111';
        ctx.fillRect(x0 - 10 + j * 10, y0 + k * (TRACK.width / 11), 10, TRACK.width / 11);
      }
    }
  }

  function drawRace(r, frac) {
    raceScene();
    const prev = sim.frames[r - 1];
    const cur = sim.frames[r];
    const n = game.players.length;
    const lanes = sim.lanes;
    const laneW = (TRACK.width * 0.84) / lanes;
    const order = raceOrder(cur);
    const rank = new Map(order.map((i, k) => [i, k]));
    const names = props.names === 'all' || (props.names === 'auto' && n <= 24);
    const scale = n > 100 ? 0.75 : n > 40 ? 0.9 : 1.1;
    const list = order.slice().reverse(); // os da frente por cima
    for (const i of list) {
      const p = lerp(prev.p[i], cur.p[i], frac);
      const u = p / RACE.lap;
      const pt = trackPoint(u);
      const off = (sim.lane[i] - (lanes - 1) / 2) * laneW;
      const x = pt.x - pt.ty * off;
      const y = pt.y + pt.tx * off;
      let ang = Math.atan2(pt.ty, pt.tx);
      const s = cur.s[i];
      if (s === RACE_STATE.crash) ang += performance.now() / 90;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.scale(scale, scale);
      if (s === RACE_STATE.boost || s === RACE_STATE.chat || st.boostUntil[i] >= r) {
        ctx.fillStyle = s === RACE_STATE.chat || st.boostUntil[i] >= r ? props.colorA : '#ffb347';
        ctx.beginPath(); ctx.moveTo(-16, -6); ctx.lineTo(-34 - Math.random() * 12, 0); ctx.lineTo(-16, 6); ctx.closePath(); ctx.fill();
      }
      if (s === RACE_STATE.slow) { ctx.fillStyle = 'rgba(70,50,30,0.8)'; ctx.beginPath(); ctx.ellipse(-24, 0, 12, 7, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#0b0712';
      roundRect(ctx, -17, -10, 34, 20, 6);
      ctx.fill();
      ctx.fillStyle = st.colors[i];
      roundRect(ctx, -15, -8, 30, 16, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(20,20,40,0.85)';
      roundRect(ctx, 2, -6, 8, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.fillRect(-12, -11, 7, 3); ctx.fillRect(6, -11, 7, 3); ctx.fillRect(-12, 8, 7, 3); ctx.fillRect(6, 8, 7, 3);
      ctx.restore();
      if (s === RACE_STATE.crash) { ctx.fillStyle = '#ffd166'; for (let k = 0; k < 3; k += 1) { ctx.beginPath(); ctx.arc(x + Math.cos(performance.now() / 100 + k * 2) * 18, y + Math.sin(performance.now() / 100 + k * 2) * 18, 3, 0, Math.PI * 2); ctx.fill(); } }
      if (names || rank.get(i) < 8 || st.boostUntil[i] >= r) text(name(i).slice(0, 14), x, y - 20 * scale, { size: props.nameSize - 2, weight: '600', color: rank.get(i) === 0 ? '#ffd166' : '#fff' });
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
      const y = 360 + Math.floor(k / cols) * 36;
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
    if (t > total + WIN_MS) { show(false); return; }
    show(true);
    ctx.clearRect(0, 0, W, H);
    if (t < 0) {
      intro(t);
    } else {
      const r = Math.min(sim.rounds, Math.floor(t / sim.roundMs) + 1);
      const frac = t >= total ? 1 : (t - (r - 1) * sim.roundMs) / sim.roundMs;
      if (r - st.done > 4) { for (let k = st.done + 1; k < r - 1; k += 1) processRound(k, true); st.done = r - 2; }
      while (st.done < r && (st.done + 1 < r || frac > 0.55)) { st.done += 1; processRound(st.done, false); }
      background();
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
      if (!g || g.status === 'cancelled') { game = null; sim = null; show(false); return; }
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
      if (cancelled) { game = null; sim = null; show(false); return; }
      game.result = result;
      game.status = 'done';
      kick();
    },
    setProps(p) { props = { ...props, ...p }; kick(); },
    onShow(fn) { showCb = fn; },
    active() { return Boolean(game) && shown; },
    destroy() { if (raf) cancelAnimationFrame(raf); raf = 0; game = null; },
  };
}
