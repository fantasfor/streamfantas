// Simulações dos minigames, algoritmo fo-games-3 (versão 0.7.0). Mesmas regras de logic.js: roda igual no
// servidor e no OBS, só com + - * / e Math.sqrt (sem sin/cos/Math.random), para o resultado poder ser conferido.
//
//  - Arena medieval: duas classes, guerreiro (corpo a corpo, capacete) e arqueiro (de longe, chapéu). A pessoa
//    escolhe no chat (ex.: "!sorteio guerreiro"); sem escolha a classe é sorteada pela semente.
//  - Arena de tiro: obstáculos com formato de verdade (muro e caixote = retângulo, pedra = círculo), sem
//    sobreposição e com espaço entre eles; os personagens andam em passos curtos e não atravessam nada.
//    Vitória por "último sobrevivente" (zona que fecha) ou "mais abates" (tempo, com volta ao jogo).
//  - Corrida: cada carro tem posição na largura da pista; carros colidem, se empurram e tentam ultrapassar.
import { shuffle, DIRS } from './rng.js';
import { inputsByRound, aliveList, finish } from './sim-util.js';

export const CLASSES3 = ['warrior', 'archer'];
export const SHOOTER_WIN = ['survivor', 'kills'];
export const SHOOTER_TIME = { def: 120, min: 30, max: 600 };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ------------------------------------------------------------------ arena medieval
// Medidas iguais a ARENA em logic.js.
const AW = 1600;
const AH = 800;
const WAR = 0;
const ARC = 1;
// Números ajustados para as duas classes ganharem na mesma proporção (servidor/test/fase7.test.js confere).
export const AR = {
  hp: [153, 80],
  dmg: [[18, 28], [12, 20]],
  reach: [74, 470],
  speed: [167, 75],
  acc: [0.82, 0.74],
  crit: [0.12, 0.16],
  block: [0.2, 0.04],
  arrowBlock: [0.38, 0.04], // escudo do guerreiro segura flecha
  meleeBow: 1.0,            // dano do arco com o inimigo colado
  flee: 155,                // o arqueiro recua do guerreiro mais perto que isso
  killHeal: 0.23,           // quem derruba alguém recupera essa parte da vida
};

// 0.10.5 (fo-games-4, opt.rhythm): cada lutador tem o próprio ritmo. Depois de atacar pode parar para respirar (1 ou 2
// rodadas), às vezes dá uma rajada (2 golpes na mesma rodada) e, quando o golpe erra, às vezes o outro esquiva de lado.
// Cada golpe ganha f = instante dentro da rodada (0 a 1) para o desenho e o som não baterem sempre no mesmo tempo.
export const RHYTHM = { rest1: 0.17, rest2: 0.06, burst: 0.16, dodge: 0.5, dodgeStep: 26 };

export function simArena3(rng, players, inputs, lite, ex, opt = {}) {
  const rhythm = Boolean(opt.rhythm);
  const n = players.length;
  const cx = AW / 2;
  const cy = AH / 2;
  const rx = AW / 2 - 70;
  const ry = AH / 2 - 50;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const hp = new Int32Array(n);
  const maxHp = new Int32Array(n);
  const cls = new Uint8Array(n);
  const kills = new Int32Array(n);
  const atkB = new Int32Array(n);
  const defB = new Int32Array(n);
  const rest = new Int32Array(n); // 0.10.5: rodadas sem atacar (respirando)
  for (let i = 0; i < n; i += 1) {
    const c = players[i].c;
    cls[i] = c === 1 ? WAR : c === 2 ? ARC : rng.int(2);
    maxHp[i] = AR.hp[cls[i]] + ex.hp[i];
    hp[i] = maxHp[i];
    for (let t = 0; t < 40; t += 1) {
      const px = Math.round(rng.range(cx - rx, cx + rx));
      const py = Math.round(rng.range(cy - ry, cy + ry));
      const ex2 = (px - cx) / rx;
      const ey2 = (py - cy) / ry;
      x[i] = px;
      y[i] = py;
      if (ex2 * ex2 + ey2 * ey2 <= 1) break;
    }
  }
  /** Mantém dentro da arena (elipse). */
  function inside(i) {
    const ex2 = (x[i] - cx) / rx;
    const ey2 = (y[i] - cy) / ry;
    const q = ex2 * ex2 + ey2 * ey2;
    if (q > 1) {
      const k = 1 / Math.sqrt(q);
      x[i] = cx + (x[i] - cx) * k;
      y[i] = cy + (y[i] - cy) * k;
    }
    x[i] = Math.round(x[i]);
    y[i] = Math.round(y[i]);
  }
  const frames = [];
  const events = [[]];
  const snap = () => { if (!lite) frames.push({ x: Float32Array.from(x), y: Float32Array.from(y), hp: Int16Array.from(hp) }); };
  snap();
  const order = [];
  const byRound = inputsByRound(inputs);
  let r = 0;
  let aliveCount = n;

  function kill(a, b, ev, s, f) {
    kills[a] += 1;
    hp[a] = Math.min(maxHp[a], hp[a] + Math.floor(maxHp[a] * AR.killHeal));
    order.push(b);
    aliveCount -= 1;
    ev.push({ t: 'kill', a, b, s, ...(f === undefined ? {} : { f }) });
  }

  function attack(a, b, dist, s, ev, sudden, f) {
    if (hp[a] <= 0 || hp[b] <= 0) return;
    if (dist > AR.reach[cls[a]]) return;
    const melee = dist <= AR.reach[WAR];
    const rg = cls[a] === ARC && !melee ? 1 : 0;
    const ft = f === undefined ? {} : { f }; // 0.10.5: instante do golpe na rodada
    if (rng.next() > AR.acc[cls[a]]) {
      if (rhythm && rng.next() < RHYTHM.dodge) {
        // esquiva: quem ia apanhar pula de lado
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const dd = Math.sqrt(dx * dx + dy * dy) || 1;
        const side = rng.next() < 0.5 ? 1 : -1;
        x[b] += (-dy / dd) * RHYTHM.dodgeStep * side;
        y[b] += (dx / dd) * RHYTHM.dodgeStep * side;
        inside(b);
        ev.push({ t: 'miss', a, b, s, rg, dodge: 1, ...ft });
      } else ev.push({ t: 'miss', a, b, s, rg, ...ft });
      return;
    }
    let block = rg ? AR.arrowBlock[cls[b]] : AR.block[cls[b]];
    if (defB[b] > 0) block += 0.3;
    if (rng.next() < block) {
      ev.push({ t: 'block', a: b, b: a, s, rg, ...ft });
      if (cls[b] === WAR && melee && rng.next() < 0.35) {
        const d = 8 + rng.int(7);
        hp[a] = Math.max(0, hp[a] - d);
        ev.push({ t: 'counter', a: b, b: a, d, s: s + 1, ...(f === undefined ? {} : { f: Math.min(0.95, f + 0.1) }) });
        if (hp[a] === 0) kill(b, a, ev, s + 1, f === undefined ? undefined : Math.min(0.95, f + 0.1));
      }
      return;
    }
    const [lo, hi] = AR.dmg[cls[a]];
    let d = lo + rng.int(hi - lo + 1);
    if (cls[a] === ARC && melee) d = Math.floor(d * AR.meleeBow); // arco colado no inimigo rende pouco
    const crit = rng.next() < AR.crit[cls[a]];
    if (crit) d = Math.floor(d * 1.8);
    if (cls[a] === WAR && hp[a] * 10 < maxHp[a] * 3) d = Math.floor(d * 1.25); // fúria
    if (atkB[a] > 0) d = Math.floor(d * 1.4);
    if (sudden) d *= 2;
    hp[b] = Math.max(0, hp[b] - d);
    ev.push({ t: 'hit', a, b, d, crit: crit ? 1 : 0, s, rg, ...ft });
    if (hp[b] === 0) kill(a, b, ev, s, f);
  }

  /** 0.10.5: a ataca b no ritmo dele: pode estar respirando, atacar uma vez ou dar uma rajada. */
  function swing(a, b, dist, s, ev, sudden, f) {
    if (hp[a] <= 0 || hp[b] <= 0) return;
    if (rest[a] > 0) { rest[a] -= 1; return; }
    attack(a, b, dist, s, ev, sudden, f);
    if (rng.next() < RHYTHM.burst && f < 0.72) attack(a, b, dist, s, ev, sudden, f + 0.14);
    const p = rng.next();
    if (p < RHYTHM.rest2) rest[a] = 2;
    else if (p < RHYTHM.rest1 + RHYTHM.rest2) rest[a] = 1;
  }

  /** Quanto a anda na direção de b (negativo = recua). */
  function want(a, b, d) {
    if (cls[a] === WAR) return AR.speed[WAR]; // corre tudo; a trava dos 56 abaixo para na hora certa (mesmo se o outro foge)
    const reach = AR.reach[ARC];
    if (cls[b] === WAR && d < AR.flee) return -AR.speed[ARC]; // arqueiro foge do guerreiro
    if (d > reach * 0.85) return Math.min(AR.speed[ARC] * 1.6, d - reach * 0.7);
    return 0;
  }

  while (aliveCount > 1 && r < 260) {
    r += 1;
    const ev = [];
    for (const inp of byRound.get(r) || []) {
      if (inp.i >= n || hp[inp.i] <= 0) continue;
      if (inp.c === 'atk') atkB[inp.i] = 2;
      else if (inp.c === 'def') defB[inp.i] = 2;
      else continue;
      ev.push({ t: 'cmd', a: inp.i, c: inp.c });
    }
    const alive = shuffle(aliveList(hp), rng);
    const paired = new Uint8Array(n);
    const pairs = [];
    for (const a of alive) {
      if (paired[a]) continue;
      let best = -1;
      let bestD = Infinity;
      for (const b of alive) {
        if (b === a || paired[b]) continue;
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) { bestD = d2; best = b; }
      }
      paired[a] = 1;
      if (best < 0) {
        hp[a] = Math.min(maxHp[a], hp[a] + 6); // sem adversário: respira
        continue;
      }
      paired[best] = 1;
      pairs.push([a, best]);
    }
    const sudden = r > 60;
    for (const [a, b] of pairs) {
      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const ux = dx / d;
      const uy = dy / d;
      let va = want(a, b, d);
      let vb = want(b, a, d);
      // não passam um pelo outro: param a 56 de distância
      const after = d - va - vb;
      if (after < 56) {
        const pa = Math.max(0, va);
        const pb = Math.max(0, vb);
        const excess = 56 - after;
        if (pa + pb > 0) {
          va -= (excess * pa) / (pa + pb);
          vb -= (excess * pb) / (pa + pb);
        }
      }
      // quem recua anda um pouco de lado (para não ficar preso no muro)
      const sa = va < 0 ? (rng.next() < 0.5 ? 1 : -1) * AR.speed[ARC] * 0.7 : 0;
      const sb = vb < 0 ? (rng.next() < 0.5 ? 1 : -1) * AR.speed[ARC] * 0.7 : 0;
      x[a] += ux * va - uy * sa;
      y[a] += uy * va + ux * sa;
      x[b] -= ux * vb - uy * sb;
      y[b] -= uy * vb + ux * sb;
      inside(a);
      inside(b);
      const nx = x[b] - x[a];
      const ny = y[b] - y[a];
      const dist = Math.max(56, Math.sqrt(nx * nx + ny * ny));
      ev.push({ t: 'duel', a, b });
      // arqueiro atira primeiro quando o guerreiro ainda está longe; senão, a sorte decide quem ataca antes
      let aFirst;
      if (cls[a] !== cls[b] && dist > AR.reach[WAR]) aFirst = cls[a] === ARC;
      else aFirst = rng.next() < 0.5;
      const [p, q] = aFirst ? [a, b] : [b, a];
      if (!rhythm) { attack(p, q, dist, 0, ev, sudden); attack(q, p, dist, 1, ev, sudden); } else {
        // 0.10.5: cada um no seu tempo (pausas, rajadas e instantes diferentes)
        const f1 = 0.18 + rng.next() * 0.3;
        const f2 = Math.min(0.86, f1 + 0.12 + rng.next() * 0.3);
        swing(p, q, dist, 0, ev, sudden, f1);
        swing(q, p, dist, 1, ev, sudden, f2);
      }
    }
    for (let i = 0; i < n; i += 1) {
      if (atkB[i] > 0) atkB[i] -= 1;
      if (defB[i] > 0) defB[i] -= 1;
    }
    events.push(lite ? [] : ev);
    snap();
  }
  return {
    ...finish(order, hp, (i) => kills[i]), rounds: r, frames, events, classes: CLASSES3,
    cls: Array.from(cls), kills: Array.from(kills), maxHp: Array.from(maxHp),
  };
}

// ------------------------------------------------------------------ arena de tiro
// Medidas iguais a SHOOTER em logic.js. PR = raio do personagem.
const SW = 1700;
const SH = 860;
const PR = 14;
const GAP = 64; // espaço livre mínimo entre dois obstáculos (passa um personagem com folga)

/**
 * Obstáculos sem sobreposição: muro (kind 2) e caixote (kind 1) são retângulos { x, y, w, h } (centro);
 * pedra (kind 0) é círculo { x, y, r } (w = h = 2r). g = número do muro.
 */
function makeCovers(rng, n) {
  const covers = [];
  const fits = (o) => {
    if (o.x - o.w / 2 < 90 || o.x + o.w / 2 > SW - 90 || o.y - o.h / 2 < 80 || o.y + o.h / 2 > SH - 80) return false;
    for (const c of covers) {
      const gx = Math.abs(o.x - c.x) - (o.w + c.w) / 2;
      const gy = Math.abs(o.y - c.y) - (o.h + c.h) / 2;
      if (gx < GAP && gy < GAP) return false;
    }
    return true;
  };
  const nWalls = 3 + Math.min(4, Math.floor(n / 30));
  for (let k = 0; k < nWalls; k += 1) {
    for (let t = 0; t < 30; t += 1) {
      const vert = rng.int(2);
      const len = 140 + rng.int(4) * 30;
      const o = { kind: 2, g: k + 1, x: Math.round(rng.range(200, SW - 200)), y: Math.round(rng.range(160, SH - 160)), w: vert ? 30 : len, h: vert ? len : 30, r: 0 };
      if (fits(o)) { covers.push(o); break; }
    }
  }
  const nLoose = 8 + Math.min(10, Math.floor(n / 12));
  for (let k = 0; k < nLoose; k += 1) {
    for (let t = 0; t < 30; t += 1) {
      const crate = rng.int(2);
      const px = Math.round(rng.range(110, SW - 110));
      const py = Math.round(rng.range(90, SH - 90));
      let o;
      if (crate) { const s = 46 + rng.int(14); o = { kind: 1, g: 0, x: px, y: py, w: s, h: s, r: 0 }; } else { const rr = 26 + rng.int(20); o = { kind: 0, g: 0, x: px, y: py, w: rr * 2, h: rr * 2, r: rr }; }
      if (fits(o)) { covers.push(o); break; }
    }
  }
  return covers;
}

// 0.10.5 (fo-games-4): pausa para recarregar e rajadas; em média atira quase o mesmo tanto que antes.
export const SHOT_RHYTHM = { reload1: 0.26, reload2: 0.07, burst2: 0.3, burst3: 0.08 };

export function simShooter3(rng, players, inputs, lite, ex, opt = {}) {
  const n = players.length;
  const rhythm = Boolean(opt.rhythm);
  const reload = new Int32Array(n);
  const killsMode = opt.win === 'kills';
  const time = clamp(Math.round(Number(opt.time) || SHOOTER_TIME.def), SHOOTER_TIME.min, SHOOTER_TIME.max);
  const covers = makeCovers(rng, n);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const hp = new Int32Array(n);
  const maxHp = new Int32Array(n);
  const kills = new Int32Array(n);
  const deaths = new Int32Array(n);
  const life = new Uint16Array(n);
  const resp = new Int32Array(n);
  const inCover = new Uint8Array(n);
  const target = new Int32Array(n).fill(-1);

  // ---- colisão: px/py é o ponto sendo mexido
  let px = 0;
  let py = 0;
  function collide() {
    for (let pass = 0; pass < 2; pass += 1) {
      for (const c of covers) {
        const hw = c.w / 2;
        const hh = c.h / 2;
        if (px < c.x - hw - PR || px > c.x + hw + PR || py < c.y - hh - PR || py > c.y + hh + PR) continue;
        if (c.kind === 0) {
          const dx = px - c.x;
          const dy = py - c.y;
          const min = c.r + PR;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2);
          if (d < 1e-6) px = c.x + min; else { px = c.x + (dx / d) * min; py = c.y + (dy / d) * min; }
        } else {
          const qx = clamp(px, c.x - hw, c.x + hw);
          const qy = clamp(py, c.y - hh, c.y + hh);
          const dx = px - qx;
          const dy = py - qy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= PR * PR) continue;
          if (d2 > 1e-9) {
            const d = Math.sqrt(d2);
            px = qx + (dx / d) * PR;
            py = qy + (dy / d) * PR;
          } else {
            // centro dentro do retângulo: sai pelo lado mais perto
            const l = px - (c.x - hw);
            const rr = c.x + hw - px;
            const tt = py - (c.y - hh);
            const bb = c.y + hh - py;
            const m = Math.min(l, rr, tt, bb);
            if (m === l) px = c.x - hw - PR; else if (m === rr) px = c.x + hw + PR; else if (m === tt) py = c.y - hh - PR; else py = c.y + hh + PR;
          }
        }
      }
    }
    px = clamp(px, 20, SW - 20);
    py = clamp(py, 20, SH - 20);
  }
  /** Distância do ponto até a borda do obstáculo (negativa = dentro). */
  function gapTo(c, qx0, qy0) {
    if (c.kind === 0) {
      const dx = qx0 - c.x;
      const dy = qy0 - c.y;
      return Math.sqrt(dx * dx + dy * dy) - c.r;
    }
    const dx = Math.max(Math.abs(qx0 - c.x) - c.w / 2, 0);
    const dy = Math.max(Math.abs(qy0 - c.y) - c.h / 2, 0);
    if (dx === 0 && dy === 0) return -1;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function free(qx0, qy0) {
    for (const c of covers) if (gapTo(c, qx0, qy0) < PR + 6) return false;
    return true;
  }
  /** Anda em passos de até 10 px, resolvendo a colisão a cada passo: ninguém atravessa obstáculo. */
  function moveBy(a, mx, my) {
    const len = Math.sqrt(mx * mx + my * my);
    const steps = Math.max(1, Math.ceil(len / 10));
    px = x[a];
    py = y[a];
    for (let s = 0; s < steps; s += 1) {
      px += mx / steps;
      py += my / steps;
      collide();
    }
    x[a] = Math.round(px);
    y[a] = Math.round(py);
    px = x[a];
    py = y[a];
    collide(); // o arredondamento não pode deixar ninguém encostado dentro
    x[a] = px;
    y[a] = py;
  }

  for (let i = 0; i < n; i += 1) {
    maxHp[i] = 100 + ex.hp[i];
    hp[i] = maxHp[i];
    for (let t = 0; t < 30; t += 1) {
      x[i] = Math.round(rng.range(40, SW - 40));
      y[i] = Math.round(rng.range(40, SH - 40));
      if (free(x[i], y[i])) break;
    }
    px = x[i];
    py = y[i];
    collide();
    x[i] = px;
    y[i] = py;
  }
  const zone = { x: SW / 2, y: SH / 2, r: 1000 };
  const fx = Math.round(rng.range(SW * 0.3, SW * 0.7));
  const fy = Math.round(rng.range(SH * 0.3, SH * 0.7));
  const shrinkStart = 6;
  const shrinkRounds = 24 + Math.floor(n / 5);
  const startR = 1000;
  const endR = 70;
  const frames = [];
  const events = [[]];
  const snap = () => {
    if (!lite) {
      frames.push({
        x: Float32Array.from(x), y: Float32Array.from(y), hp: Int16Array.from(hp), zone: { x: zone.x, y: zone.y, r: zone.r },
        c: Uint8Array.from(inCover), tg: Int16Array.from(target), lf: Uint16Array.from(life),
      });
    }
  };
  snap();
  const order = [];
  let aliveCount = n;
  let r = 0;

  /** Obstáculo que corta a linha a->b (índice) ou -1. */
  function blocker(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    let best = -1;
    let bestT = 2;
    for (let k = 0; k < covers.length; k += 1) {
      const c = covers[k];
      let t;
      if (c.kind === 0) {
        t = ((c.x - ax) * dx + (c.y - ay) * dy) / len2;
        if (t <= 0.02 || t >= 0.98) continue;
        const qx = ax + dx * t - c.x;
        const qy = ay + dy * t - c.y;
        const rr = c.r * 0.85;
        if (qx * qx + qy * qy >= rr * rr) continue;
      } else {
        const hw = c.w / 2 - 2;
        const hh = c.h / 2 - 2;
        let t0 = 0;
        let t1 = 1;
        if (Math.abs(dx) < 1e-9) { if (ax < c.x - hw || ax > c.x + hw) continue; } else {
          let u0 = (c.x - hw - ax) / dx;
          let u1 = (c.x + hw - ax) / dx;
          if (u0 > u1) { const tmp = u0; u0 = u1; u1 = tmp; }
          if (u0 > t0) t0 = u0;
          if (u1 < t1) t1 = u1;
        }
        if (Math.abs(dy) < 1e-9) { if (ay < c.y - hh || ay > c.y + hh) continue; } else {
          let u0 = (c.y - hh - ay) / dy;
          let u1 = (c.y + hh - ay) / dy;
          if (u0 > u1) { const tmp = u0; u0 = u1; u1 = tmp; }
          if (u0 > t0) t0 = u0;
          if (u1 < t1) t1 = u1;
        }
        if (t0 > t1 || t0 <= 0 || t0 >= 0.98) continue;
        t = t0;
      }
      if (t < bestT) { bestT = t; best = k; }
    }
    return best;
  }

  /** Lugar atrás do obstáculo mais perto, do lado oposto ao inimigo (ou null). */
  function hideSpot(a, b) {
    let best = null;
    let bestD = 260 * 260;
    for (const c of covers) {
      const dx = c.x - x[a];
      const dy = c.y - y[a];
      const d2 = dx * dx + dy * dy;
      if (d2 >= bestD) continue;
      const ex2 = c.x - x[b];
      const ey2 = c.y - y[b];
      const el = Math.sqrt(ex2 * ex2 + ey2 * ey2) || 1;
      const ux = ex2 / el;
      const uy = ey2 / el;
      const ext = c.kind === 0 ? c.r : Math.abs(ux) * (c.w / 2) + Math.abs(uy) * (c.h / 2);
      const hx = c.x + ux * (ext + PR + 4);
      const hy = c.y + uy * (ext + PR + 4);
      if (hx < 20 || hx > SW - 20 || hy < 20 || hy > SH - 20) continue;
      const zx = hx - zone.x;
      const zy = hy - zone.y;
      if (zx * zx + zy * zy > (zone.r - 15) * (zone.r - 15)) continue; // não se esconde fora da zona
      bestD = d2;
      best = { x: hx, y: hy };
    }
    return best;
  }

  function damage(b, d, a, ev, extra) {
    if (hp[b] <= 0) return;
    if (!killsMode && hp[b] - d <= 0 && aliveCount === 1) d = hp[b] - 1;
    hp[b] = Math.max(0, hp[b] - d);
    if (hp[b] === 0) {
      aliveCount -= 1;
      deaths[b] += 1;
      if (killsMode) resp[b] = 3; else order.push(b);
      if (a >= 0) kills[a] += 1;
      ev.push({ t: 'kill', a, b, ...extra });
    }
  }

  /** Modo "mais abates": volta ao jogo no lugar livre mais longe dos inimigos. */
  function respawn(i, ev) {
    let bx = x[i];
    let by = y[i];
    let bestS = -1;
    for (let t = 0; t < 10; t += 1) {
      const qx = Math.round(rng.range(40, SW - 40));
      const qy = Math.round(rng.range(40, SH - 40));
      if (!free(qx, qy)) continue;
      let s = Infinity;
      for (let j = 0; j < n; j += 1) {
        if (j === i || hp[j] <= 0) continue;
        const dx = x[j] - qx;
        const dy = y[j] - qy;
        const d2 = dx * dx + dy * dy;
        if (d2 < s) s = d2;
      }
      if (s > bestS) { bestS = s; bx = qx; by = qy; }
    }
    x[i] = bx;
    y[i] = by;
    hp[i] = maxHp[i];
    life[i] += 1;
    inCover[i] = 0;
    aliveCount += 1;
    ev.push({ t: 'spawn', a: i });
  }

  function moveTo(a, tx, ty, speed) {
    const dx = tx - x[a];
    const dy = ty - y[a];
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) return [0, 0];
    const s = Math.min(speed, d);
    return [(dx / d) * s, (dy / d) * s];
  }

  const maxRounds = killsMode ? time : 400;
  while (r < maxRounds && (killsMode || aliveCount > 1)) {
    r += 1;
    const ev = [];
    if (killsMode) {
      for (let i = 0; i < n; i += 1) {
        if (hp[i] > 0) continue;
        resp[i] -= 1;
        if (resp[i] <= 0) respawn(i, ev);
      }
    } else if (r > shrinkStart) {
      const k = Math.min(1, (r - shrinkStart) / shrinkRounds);
      zone.r = startR + (endR - startR) * k;
      zone.x = SW / 2 + (fx - SW / 2) * k;
      zone.y = SH / 2 + (fy - SH / 2) * k;
      if (k === 1) zone.r = Math.max(24, endR - (r - shrinkStart - shrinkRounds) * 4);
    }
    const alive = shuffle(aliveList(hp), rng);
    target.fill(-1);
    for (const a of alive) {
      let best = -1;
      let bestD = Infinity;
      for (const b of alive) {
        if (b === a) continue;
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) { bestD = d2; best = b; }
      }
      target[a] = best;
    }
    // movimento
    for (const a of alive) {
      const zx = zone.x - x[a];
      const zy = zone.y - y[a];
      const zd = Math.sqrt(zx * zx + zy * zy) || 1;
      let mx = 0;
      let my = 0;
      const b = target[a];
      if (zd > zone.r - 20) {
        const s = Math.min(85, zd);
        mx = (zx / zd) * s;
        my = (zy / zd) * s;
      } else if (b >= 0) {
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const los = blocker(x[a], y[a], x[b], y[b]) < 0;
        const hurt = hp[a] < maxHp[a] * 0.45;
        const spot = hideSpot(a, b);
        const atSpot = spot && (spot.x - x[a]) * (spot.x - x[a]) + (spot.y - y[a]) * (spot.y - y[a]) < 30 * 30;
        if (spot && (hurt || (!los && rng.next() < 0.5) || (los && d < 420 && rng.next() < 0.55))) {
          if (!atSpot) [mx, my] = moveTo(a, spot.x, spot.y, 75);
          else if (los && rng.next() < 0.25) { const dir = DIRS[rng.int(16)]; mx = dir[0] * 12; my = dir[1] * 12; } // espia
        } else if (!los) {
          // contorna: anda para o inimigo puxando para o lado
          const side = rng.next() < 0.5 ? 1 : -1;
          mx = (dx / d) * 45 + (-dy / d) * 40 * side;
          my = (dy / d) * 45 + (dx / d) * 40 * side;
        } else if (d > 380) { mx = (dx / d) * 60; my = (dy / d) * 60; } else if (d < 140) { mx = (-dx / d) * 45; my = (-dy / d) * 45; } else {
          const dir = DIRS[rng.int(16)];
          mx = dir[0] * 30;
          my = dir[1] * 30;
        }
      }
      moveBy(a, mx, my);
      inCover[a] = 0;
      for (const c of covers) {
        if (gapTo(c, x[a], y[a]) < PR + 12) { inCover[a] = 1; break; }
      }
    }
    // tiros
    /** Um disparo de a em b. f = instante na rodada (0.10.5; sem ritmo = sem f, como antes). */
    const fire = (a, b, d, f) => {
      const ft = f === undefined ? {} : { f };
      const blk = blocker(x[a], y[a], x[b], y[b]);
      if (blk >= 0) {
        if (rng.next() < 0.3) ev.push({ t: 'shot', a, b, hit: 0, blk: blk + 1, ...ft });
        return;
      }
      let chance = Math.max(0.2, 0.62 - d / 1600);
      if (inCover[b]) chance *= 0.7; // meio escondido
      if (rng.next() >= chance) { ev.push({ t: 'shot', a, b, hit: 0, ...ft }); return; }
      const hs = rng.next() < 0.1;
      let dmg = 16 + rng.int(11);
      if (hs) dmg *= 2;
      ev.push({ t: 'shot', a, b, hit: 1, d: dmg, hs: hs ? 1 : 0, ...ft });
      damage(b, dmg, a, ev, { hs: hs ? 1 : 0 });
    };
    for (const a of alive) {
      const b = target[a];
      if (hp[a] <= 0 || b < 0 || hp[b] <= 0) continue;
      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 600) continue;
      if (!rhythm) { fire(a, b, d); continue; }
      // 0.10.5: recarregando / mirando (pula a rodada), rajada (2 ou 3 tiros) e instante diferente para cada um
      if (reload[a] > 0) { reload[a] -= 1; continue; }
      const f = 0.12 + rng.next() * 0.62;
      fire(a, b, d, f);
      const burst = rng.next();
      if (burst < SHOT_RHYTHM.burst3 && hp[b] > 0) { fire(a, b, d, f + 0.08); if (hp[b] > 0) fire(a, b, d, f + 0.16); } else if (burst < SHOT_RHYTHM.burst2 && hp[b] > 0) fire(a, b, d, f + 0.1);
      const p = rng.next();
      if (p < SHOT_RHYTHM.reload2) reload[a] = 2;
      else if (p < SHOT_RHYTHM.reload2 + SHOT_RHYTHM.reload1) reload[a] = 1;
    }
    if (!killsMode) {
      for (const a of alive) {
        if (hp[a] <= 0) continue;
        const zx = zone.x - x[a];
        const zy = zone.y - y[a];
        if (zx * zx + zy * zy > zone.r * zone.r) {
          const dmg = 6 + Math.floor(r / 5);
          ev.push({ t: 'zone', b: a, d: dmg });
          damage(a, dmg, -1, ev, { zone: 1 });
        }
      }
    }
    events.push(lite ? [] : ev);
    snap();
  }
  let res;
  if (killsMode) {
    const placements = players.map((_, i) => i).sort((a, b) => (kills[b] - kills[a]) || (deaths[a] - deaths[b]) || (a - b));
    res = { winner: placements[0], placements };
  } else res = finish(order, hp, (i) => kills[i]);
  return {
    ...res, rounds: r, frames, events, covers, win: killsMode ? 'kills' : 'survivor', time: killsMode ? time : 0,
    kills: Array.from(kills), deaths: Array.from(deaths), maxHp: Array.from(maxHp),
  };
}

// ------------------------------------------------------------------ corrida
// Posição de cada carro = progresso na pista (1000 por volta) + lat (de -1 a 1 na largura da pista).
// Medidas do carro em unidades da simulação; view.js desenha o carro do mesmo tamanho.
export const RACE3 = { lanes: 8, carLen: 8, carW: 0.2, latMax: 0.9, sub: 4 };
const RS = { normal: 0, boost: 1, slow: 2, crash: 3, chat: 4, done: 5 }; // igual a RACE_STATE em logic.js

export function simRace3(rng, players, inputs, lite, ex) {
  const n = players.length;
  const FIN = 3 * 1000;
  const { carLen: CL, carW: CW, latMax: LM, sub: SUB } = RACE3;
  const lanes = Math.max(1, Math.min(n, RACE3.lanes));
  const spd = new Float64Array(n);
  const prog = new Float64Array(n);
  const lat = new Float64Array(n);
  const tgt = new Float64Array(n);
  const v = new Float64Array(n);
  const boost = new Int32Array(n);
  const slow = new Int32Array(n);
  const stun = new Int32Array(n);
  const chat = new Int32Array(n);
  const doneAt = new Int32Array(n);
  const over = new Float64Array(n);
  const grid = shuffle(players.map((_, i) => i), rng);
  grid.forEach((i, pos) => {
    const ln = pos % lanes;
    lat[i] = lanes === 1 ? 0 : -0.84 + (1.68 * ln) / (lanes - 1);
    tgt[i] = lat[i];
    prog[i] = -Math.floor(pos / lanes) * 12; // largada em fila
  });
  for (let i = 0; i < n; i += 1) spd[i] = 30 + rng.range(0, 5) + ex.spd[i];
  const frames = [];
  const events = [[]];
  const state = new Uint8Array(n);
  const snap = () => { if (!lite) frames.push({ p: Float32Array.from(prog), l: Float32Array.from(lat), s: Uint8Array.from(state) }); };
  snap();
  const byRound = inputsByRound(inputs);
  const finishers = [];
  const act = [];
  let firstAt = 0;
  let r = 0;
  const byProg = (a, b) => (prog[b] - prog[a]) || (a - b);
  while (r < 500) {
    r += 1;
    const ev = [];
    for (const inp of byRound.get(r) || []) {
      if (inp.i >= n || inp.c !== 'turbo' || doneAt[inp.i]) continue;
      chat[inp.i] = 4;
      ev.push({ t: 'cmd', a: inp.i, c: 'turbo' });
    }
    for (let i = 0; i < n; i += 1) {
      if (doneAt[i]) { state[i] = RS.done; v[i] = spd[i] * 0.5; continue; } // volta de desaceleração
      let vi = 0;
      if (stun[i] > 0) {
        stun[i] -= 1;
        state[i] = RS.crash;
      } else {
        vi = spd[i] + rng.range(-3, 3);
        const roll = rng.next();
        if (roll < 0.012) { boost[i] = 5; ev.push({ t: 'boost', a: i }); } else if (roll < 0.024) { slow[i] = 4; ev.push({ t: 'oil', a: i }); } else if (roll < 0.031) {
          stun[i] = 3;
          vi = 0;
          ev.push({ t: 'crash', a: i });
        }
        state[i] = RS.normal;
        if (vi > 0) {
          if (boost[i] > 0) { vi *= 1.6; state[i] = RS.boost; }
          if (chat[i] > 0) { vi *= 1.5; state[i] = RS.chat; }
          if (slow[i] > 0) { vi *= 0.5; state[i] = RS.slow; }
        } else state[i] = RS.crash;
        if (rng.next() < 0.04) tgt[i] = rng.range(-0.8, 0.8); // troca de faixa
      }
      if (boost[i] > 0) boost[i] -= 1;
      if (slow[i] > 0) slow[i] -= 1;
      if (chat[i] > 0) chat[i] -= 1;
      v[i] = vi;
    }
    const bumped = new Set();
    for (let s = 0; s < SUB; s += 1) {
      act.length = 0;
      for (let i = 0; i < n; i += 1) {
        prog[i] += v[i] / SUB;
        if (doneAt[i]) continue;
        const dl = tgt[i] - lat[i];
        lat[i] += dl > 0.05 ? 0.05 : dl < -0.05 ? -0.05 : dl;
        act.push(i);
      }
      act.sort(byProg);
      // batidas: quem vem atrás é empurrado para trás (e empurra um pouco o da frente); lado a lado, se afastam
      for (let k = 0; k < act.length; k += 1) {
        const i = act[k];
        for (let m = k + 1; m < act.length; m += 1) {
          const j = act[m];
          const gap = prog[i] - prog[j];
          if (gap >= CL) break;
          const dl = lat[j] - lat[i];
          const adl = Math.abs(dl);
          if (adl >= CW) continue;
          if ((CL - gap) / CL <= (CW - adl) / CW) {
            const push = CL - gap;
            prog[j] -= push * 0.75;
            prog[i] += push * 0.25;
            const side = dl > 0.001 ? 1 : dl < -0.001 ? -1 : (lat[i] > 0 ? -1 : 1);
            tgt[j] = clamp(lat[i] + side * CW * 1.3, -LM, LM);
          } else {
            const side = dl > 0 ? 1 : dl < 0 ? -1 : (j > i ? 1 : -1);
            const push = (CW - adl) / 2;
            lat[j] = clamp(lat[j] + side * push, -LM, LM);
            lat[i] = clamp(lat[i] - side * push, -LM, LM);
          }
          const key = j * 256 + i;
          if (!lite && !bumped.has(key) && bumped.size < 12) { bumped.add(key); ev.push({ t: 'bump', a: j, b: i }); }
        }
      }
    }
    for (let i = 0; i < n; i += 1) {
      if (doneAt[i] || prog[i] < FIN) continue;
      doneAt[i] = r;
      over[i] = prog[i] - FIN;
      finishers.push(i);
      state[i] = RS.done;
    }
    // quem cruzou na mesma rodada: quem passou mais da linha chegou antes
    const thisRound = finishers.filter((i) => doneAt[i] === r).sort((a, b) => (over[b] - over[a]) || (a - b));
    if (thisRound.length) {
      finishers.splice(finishers.length - thisRound.length, thisRound.length, ...thisRound);
      for (const i of thisRound) ev.push({ t: 'finish', a: i, pos: finishers.indexOf(i) + 1 });
      if (!firstAt) firstAt = r;
    }
    events.push(lite ? [] : ev);
    snap();
    if (finishers.length === n || (firstAt && r >= firstAt + 8)) break;
  }
  const rest = players.map((_, i) => i).filter((i) => !doneAt[i]).sort((a, b) => (prog[b] - prog[a]) || (a - b));
  const placements = [...finishers, ...rest];
  return { winner: placements[0], placements, rounds: r, decidedAt: firstAt || r, frames, events, lanes, lat3: true };
}
