// Regras do sorteio e dos minigames (Fase 4). UM arquivo para o servidor e para o OBS:
//  - o servidor (Durable Object) sorteia a semente, roda a simulação e decide o vencedor;
//  - o OBS roda a MESMA simulação com a mesma semente e os mesmos comandos do chat, só para desenhar;
//  - qualquer pessoa com a semente, a lista de participantes e os comandos refaz o resultado (auditoria).
// Sem nada do navegador aqui e sem Math.random / Math.sin / Math.cos (ver games/rng.js).
//
// O jogo anda em "rodadas" de tempo fixo (ROUND_MS). frames[0] é o começo; a rodada r leva frames[r-1] a frames[r].
// Comando do chat = { r: rodada, i: índice do participante, c: 'atk' | 'def' | 'turbo' }.
import { makeRng, shuffle, DIRS } from './rng.js';
import { inputsByRound, aliveList, finish } from './sim-util.js';
import { simArena3, simShooter3, simRace3, CLASSES3, SHOOTER_WIN, SHOOTER_TIME } from './sim3.js';

export { CLASSES3, SHOOTER_WIN, SHOOTER_TIME };

// fo-games-1: Fase 4 (bônus = peso do sorteio). fo-games-2: Fase 6 (bônus configurável para sub/membro e
// arena de tiro com cobertura). fo-games-3: 0.7.0 (arena com guerreiro/arqueiro escolhidos no chat, tiro com
// colisão e modo "mais abates", corrida com batidas entre carros; ver sim3.js).
// Os registros antigos guardam o algo e continuam conferindo igual.
// fo-games-4: 0.10.5 (mesmas regras do 3, com ritmo variado: pausas, rajadas, esquivas e golpes em instantes diferentes).
export const ALGO = 'fo-games-4';
export const ALGOS = ['fo-games-1', 'fo-games-2', 'fo-games-3', 'fo-games-4'];
// bônus de sub da Twitch / membro do YouTube nos minigames (nível escolhido no sorteio)
export const GAME_BONUS = ['off', 'small', 'normal', 'big'];
export const BONUS_HP = [0, 10, 20, 35];
export const BONUS_SPEED = [0, 0.25, 0.5, 0.9];
export const GAME_MODES = ['arena', 'shooter', 'race'];
export const DRAW_MODES = ['classic', ...GAME_MODES];
export const MAX_GAME_PLAYERS = 200;
export const ROUND_MS = { arena: 1400, shooter: 1000, race: 500 };
export const COMMANDS = { arena: ['atk', 'def'], shooter: [], race: ['turbo'] };
export const CMD_COOLDOWN = { arena: 6, shooter: 0, race: 16 }; // em rodadas, por participante
export const CMD_LEAD = { arena: 1, shooter: 1, race: 2 };      // o comando vale daqui a N rodadas
export const INTRO_MS = 7000;
export const RACE = { laps: 3, lap: 1000 };
export const ARENA = { w: 1600, h: 800 };
export const SHOOTER = { w: 1700, h: 860 };

const MAX_ROUNDS = { arena: 260, shooter: 400, race: 500 };
export const CLASSES = ['sword', 'shield', 'bow'];
const SWORD = 0;
const SHIELD = 1;
const BOW = 2;

/** Bônus de quem tem peso extra (sub/membro): 0 a 3 (só no fo-games-1). */
export const bonusOf = (w) => Math.min(3, Math.max(0, Math.round(Number(w) || 1) - 1));
const bonusLevel = (b) => Math.min(3, Math.max(0, Math.round(Number(b) || 0)));

/** Vida e velocidade extra de cada jogador, conforme o algoritmo do jogo. */
function extras(game) {
  const players = game.players || [];
  if (game.algo === 'fo-games-1') {
    return { hp: players.map((p) => bonusOf(p.w) * 10), spd: players.map((p) => bonusOf(p.w) * 0.4) };
  }
  const lv = bonusLevel(game.bonus);
  return {
    hp: players.map((p) => (p.s ? BONUS_HP[lv] : 0)),
    spd: players.map((p) => (p.s ? BONUS_SPEED[lv] : 0)),
  };
}
const weightOf = (w) => Math.min(10, Math.max(1, Math.round(Number(w) || 1)));

// ------------------------------------------------------------------ sorteio comum
/** Índice sorteado com peso (pesos inteiros: a soma é exata). */
export function weightedIndex(rng, weights) {
  let total = 0;
  for (const w of weights) total += w;
  let r = rng.next() * total;
  for (let i = 0; i < weights.length; i += 1) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** Sorteio comum: entries = [{ w }] na ordem gravada. */
export function drawClassic(seed, entries) {
  if (!entries.length) return -1;
  return weightedIndex(makeRng(`${seed}|classic`), entries.map((e) => weightOf(e.w)));
}

/** Mais inscritos que o minigame aguenta: escolhe max deles (com peso), mantendo a ordem de inscrição. */
export function preselect(seed, entries, max = MAX_GAME_PLAYERS) {
  const idx = entries.map((_, i) => i);
  if (entries.length <= max) return idx;
  const rng = makeRng(`${seed}|pre`);
  const left = idx.slice();
  const out = [];
  while (out.length < max) {
    const j = weightedIndex(rng, left.map((i) => weightOf(entries[i].w)));
    out.push(left[j]);
    left.splice(j, 1);
  }
  return out.sort((a, b) => a - b);
}

/** Pequena amostra de nomes para a roleta do sorteio comum, com o vencedor na posição "at". */
export function reelNames(seed, entries, winner, size = 40, at = 32) {
  const rng = makeRng(`${seed}|reel`);
  const out = [];
  for (let i = 0; i < size; i += 1) {
    if (i === at) out.push(winner);
    else out.push(entries.length ? entries[rng.int(entries.length)] : winner);
  }
  return out;
}

/**
 * 0.7.0: nomes da roda e do "nomes desaparecendo" (sem repetir), com o vencedor numa posição sorteada.
 * Só para desenhar: o vencedor já foi decidido por drawClassic.
 */
export function pickNames(seed, entries, winner, size = 16) {
  const rng = makeRng(`${seed}|names`);
  const others = entries.filter((e) => e !== winner && e.k !== winner.k);
  const want = Math.min(size - 1, others.length);
  const pool = others.slice();
  const out = [];
  for (let i = 0; i < want; i += 1) {
    const j = i + rng.int(pool.length - i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
    out.push(pool[i]);
  }
  out.splice(rng.int(out.length + 1), 0, winner);
  return out;
}

// ------------------------------------------------------------------ arena medieval (todos contra todos)
function simArena(rng, players, inputs, lite, ex) {
  const n = players.length;
  const { w: W, h: H } = ARENA;
  const cx = W / 2;
  const cy = H / 2;
  const rx = W / 2 - 70;
  const ry = H / 2 - 50;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const hp = new Int32Array(n);
  const maxHp = new Int32Array(n);
  const cls = new Uint8Array(n);
  const kills = new Int32Array(n);
  const atkB = new Int32Array(n);
  const defB = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    cls[i] = rng.int(3);
    maxHp[i] = 100 + ex.hp[i];
    hp[i] = maxHp[i];
    for (let t = 0; t < 40; t += 1) {
      const px = Math.round(rng.range(cx - rx, cx + rx));
      const py = Math.round(rng.range(cy - ry, cy + ry));
      const ex = (px - cx) / rx;
      const ey = (py - cy) / ry;
      x[i] = px;
      y[i] = py;
      if (ex * ex + ey * ey <= 1) break;
    }
  }
  const frames = [];
  const events = [[]];
  const snap = () => { if (!lite) frames.push({ x: Float32Array.from(x), y: Float32Array.from(y), hp: Int16Array.from(hp) }); };
  snap();
  const order = [];
  const byRound = inputsByRound(inputs);
  let r = 0;
  let aliveCount = n;

  function attack(a, b, dist, s, ev, sudden) {
    if (hp[a] <= 0 || hp[b] <= 0) return;
    const reach = cls[a] === BOW ? 430 : 72;
    if (dist > reach) return;
    if (rng.next() > 0.8) { ev.push({ t: 'miss', a, b, s }); return; }
    let block = cls[b] === SHIELD ? 0.28 : 0.08;
    if (defB[b] > 0) block += 0.3;
    if (rng.next() < block) {
      ev.push({ t: 'block', a: b, b: a, s });
      if (cls[b] === SHIELD && dist <= 72 && rng.next() < 0.4) {
        const d = 8 + rng.int(7);
        hp[a] = Math.max(0, hp[a] - d);
        ev.push({ t: 'counter', a: b, b: a, d, s: s + 1 });
        if (hp[a] === 0) {
          kills[b] += 1;
          order.push(a);
          aliveCount -= 1;
          ev.push({ t: 'kill', a: b, b: a, s: s + 1 });
        }
      }
      return;
    }
    const range = cls[a] === SWORD ? [20, 32] : (cls[a] === SHIELD ? [12, 20] : [14, 24]);
    let d = range[0] + rng.int(range[1] - range[0] + 1);
    const crit = rng.next() < (cls[a] === BOW ? 0.2 : 0.12);
    if (crit) d = Math.floor(d * 1.8);
    if (cls[a] === SWORD && hp[a] < 35) d = Math.floor(d * 1.25); // fúria
    if (atkB[a] > 0) d = Math.floor(d * 1.4);
    if (sudden) d *= 2;
    hp[b] = Math.max(0, hp[b] - d);
    ev.push({ t: 'hit', a, b, d, crit: crit ? 1 : 0, s });
    if (hp[b] === 0) {
      kills[a] += 1;
      order.push(b);
      aliveCount -= 1;
      ev.push({ t: 'kill', a, b, s });
    }
  }

  while (aliveCount > 1 && r < MAX_ROUNDS.arena) {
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
      let sa = cls[a] === BOW ? 30 : 160;
      let sb = cls[b] === BOW ? 30 : 160;
      const need = Math.max(0, d - 56);
      if (sa + sb > need) {
        const k = need / (sa + sb);
        sa *= k;
        sb *= k;
      }
      x[a] = Math.round(x[a] + ux * sa);
      y[a] = Math.round(y[a] + uy * sa);
      x[b] = Math.round(x[b] - ux * sb);
      y[b] = Math.round(y[b] - uy * sb);
      const dist = Math.max(56, d - sa - sb);
      ev.push({ t: 'duel', a, b });
      // arco atira primeiro quando o outro ainda está longe; senão, a sorte decide quem ataca antes
      const aFirst = cls[a] === BOW && cls[b] !== BOW ? true : (cls[b] === BOW && cls[a] !== BOW ? false : rng.next() < 0.5);
      if (aFirst) { attack(a, b, dist, 0, ev, sudden); attack(b, a, dist, 1, ev, sudden); } else { attack(b, a, dist, 0, ev, sudden); attack(a, b, dist, 1, ev, sudden); }
    }
    for (let i = 0; i < n; i += 1) {
      if (atkB[i] > 0) atkB[i] -= 1;
      if (defB[i] > 0) defB[i] -= 1;
    }
    events.push(lite ? [] : ev);
    snap();
  }
  return { ...finish(order, hp, (i) => kills[i]), rounds: r, frames, events, cls: Array.from(cls), kills: Array.from(kills), maxHp: Array.from(maxHp) };
}

// ------------------------------------------------------------------ arena de tiro (zona que encolhe)
function simShooterV1(rng, players, inputs, lite, ex) {
  const n = players.length;
  const { w: W, h: H } = SHOOTER;
  const covers = [];
  const nc = 10 + Math.min(10, Math.floor(n / 10));
  for (let i = 0; i < nc; i += 1) covers.push({ x: Math.round(rng.range(120, W - 120)), y: Math.round(rng.range(100, H - 100)), r: 34 + rng.int(31) });
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const hp = new Int32Array(n);
  const maxHp = new Int32Array(n);
  const kills = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    maxHp[i] = 100 + ex.hp[i];
    hp[i] = maxHp[i];
    for (let t = 0; t < 30; t += 1) {
      x[i] = Math.round(rng.range(40, W - 40));
      y[i] = Math.round(rng.range(40, H - 40));
      let ok = true;
      for (const c of covers) {
        const dx = x[i] - c.x;
        const dy = y[i] - c.y;
        if (dx * dx + dy * dy < (c.r + 20) * (c.r + 20)) { ok = false; break; }
      }
      if (ok) break;
    }
  }
  // zona: começa cobrindo tudo e encolhe até um ponto sorteado
  const zone = { x: W / 2, y: H / 2, r: 1000 };
  const fx = Math.round(rng.range(W * 0.3, W * 0.7));
  const fy = Math.round(rng.range(H * 0.3, H * 0.7));
  const shrinkStart = 5;
  const shrinkRounds = 22 + Math.floor(n / 5);
  const startR = 1000;
  const endR = 60;
  const frames = [];
  const events = [[]];
  const snap = () => {
    if (!lite) frames.push({ x: Float32Array.from(x), y: Float32Array.from(y), hp: Int16Array.from(hp), zone: { x: zone.x, y: zone.y, r: zone.r } });
  };
  snap();
  const order = [];
  let aliveCount = n;
  let r = 0;

  function blocked(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    for (const c of covers) {
      let t = ((c.x - ax) * dx + (c.y - ay) * dy) / len2;
      if (t <= 0 || t >= 1) continue;
      t = Math.max(0, Math.min(1, t));
      const px = ax + dx * t - c.x;
      const py = ay + dy * t - c.y;
      const rr = c.r * 0.8;
      if (px * px + py * py < rr * rr) return true;
    }
    return false;
  }

  function damage(b, d, a, ev, extra) {
    if (hp[b] <= 0) return;
    if (hp[b] - d <= 0 && aliveCount === 1) d = hp[b] - 1; // o último vivo não morre
    hp[b] = Math.max(0, hp[b] - d);
    if (hp[b] === 0) {
      aliveCount -= 1;
      order.push(b);
      if (a >= 0) kills[a] += 1;
      ev.push({ t: 'kill', a, b, ...extra });
    }
  }

  while (aliveCount > 1 && r < MAX_ROUNDS.shooter) {
    r += 1;
    const ev = [];
    if (r > shrinkStart) {
      const k = Math.min(1, (r - shrinkStart) / shrinkRounds);
      zone.r = startR + (endR - startR) * k;
      zone.x = W / 2 + (fx - W / 2) * k;
      zone.y = H / 2 + (fy - H / 2) * k;
      if (k === 1) zone.r = Math.max(20, endR - (r - shrinkStart - shrinkRounds) * 4);
    }
    const alive = shuffle(aliveList(hp), rng);
    const target = new Int32Array(n).fill(-1);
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
      if (zd > zone.r - 20) {
        const s = Math.min(85, zd);
        mx = (zx / zd) * s;
        my = (zy / zd) * s;
      } else if (target[a] >= 0) {
        const b = target[a];
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d > 330) { mx = (dx / d) * 60; my = (dy / d) * 60; } else if (d < 150) { mx = (-dx / d) * 40; my = (-dy / d) * 40; } else {
          const dir = DIRS[rng.int(16)];
          mx = dir[0] * 35;
          my = dir[1] * 35;
        }
      }
      let nx = x[a] + mx;
      let ny = y[a] + my;
      for (const c of covers) {
        const dx = nx - c.x;
        const dy = ny - c.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const min = c.r + 14;
        if (d < min) {
          if (d < 0.001) { nx = c.x + min; } else { nx = c.x + (dx / d) * min; ny = c.y + (dy / d) * min; }
        }
      }
      x[a] = Math.round(Math.max(20, Math.min(W - 20, nx)));
      y[a] = Math.round(Math.max(20, Math.min(H - 20, ny)));
    }
    // tiros
    for (const a of alive) {
      const b = target[a];
      if (hp[a] <= 0 || b < 0 || hp[b] <= 0) continue;
      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 560 || blocked(x[a], y[a], x[b], y[b])) continue;
      const chance = Math.max(0.2, 0.62 - d / 1600);
      if (rng.next() >= chance) { ev.push({ t: 'shot', a, b, hit: 0 }); continue; }
      const hs = rng.next() < 0.1;
      let dmg = 16 + rng.int(11);
      if (hs) dmg *= 2;
      ev.push({ t: 'shot', a, b, hit: 1, d: dmg, hs: hs ? 1 : 0 });
      damage(b, dmg, a, ev, { hs: hs ? 1 : 0 });
    }
    // fora da zona perde vida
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
    events.push(lite ? [] : ev);
    snap();
  }
  return { ...finish(order, hp, (i) => kills[i]), rounds: r, frames, events, covers, kills: Array.from(kills), maxHp: Array.from(maxHp) };
}

// ------------------------------------------------------------------ arena de tiro v2 (cobertura de verdade)
// Muros (vários círculos em linha), caixotes e pedras. Cada atirador escolhe por rodada:
//  - fora da zona: corre para dentro;
//  - ferido ou sem linha de tiro: vai para trás da cobertura mais perto, do lado oposto ao inimigo;
//  - com linha de tiro: atira; se está colado numa cobertura, fica nela (só "espia").
// Tiro cuja linha passa por uma cobertura acerta a cobertura (faíscas no desenho).
function simShooterV2(rng, players, inputs, lite, ex) {
  const n = players.length;
  const { w: W, h: H } = SHOOTER;
  const covers = [];
  const nWalls = 3 + Math.min(4, Math.floor(n / 30));
  for (let k = 0; k < nWalls; k += 1) {
    const cx = Math.round(rng.range(220, W - 220));
    const cy = Math.round(rng.range(170, H - 170));
    const vert = rng.int(2);
    const segs = 3 + rng.int(2);
    for (let s = 0; s < segs; s += 1) {
      const o = (s - (segs - 1) / 2) * 40;
      covers.push({ x: vert ? cx : cx + o, y: vert ? cy + o : cy, r: 24, g: k + 1, kind: 2 });
    }
  }
  const nLoose = 8 + Math.min(10, Math.floor(n / 12));
  for (let k = 0; k < nLoose; k += 1) {
    const crate = rng.int(2);
    covers.push({ x: Math.round(rng.range(110, W - 110)), y: Math.round(rng.range(90, H - 90)), r: crate ? 30 + rng.int(10) : 34 + rng.int(26), g: 0, kind: crate });
  }
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const hp = new Int32Array(n);
  const maxHp = new Int32Array(n);
  const kills = new Int32Array(n);
  const inCover = new Uint8Array(n);
  const target = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i += 1) {
    maxHp[i] = 100 + ex.hp[i];
    hp[i] = maxHp[i];
    for (let t = 0; t < 30; t += 1) {
      x[i] = Math.round(rng.range(40, W - 40));
      y[i] = Math.round(rng.range(40, H - 40));
      let ok = true;
      for (const c of covers) {
        const dx = x[i] - c.x;
        const dy = y[i] - c.y;
        if (dx * dx + dy * dy < (c.r + 20) * (c.r + 20)) { ok = false; break; }
      }
      if (ok) break;
    }
  }
  const zone = { x: W / 2, y: H / 2, r: 1000 };
  const fx = Math.round(rng.range(W * 0.3, W * 0.7));
  const fy = Math.round(rng.range(H * 0.3, H * 0.7));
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
        c: Uint8Array.from(inCover), tg: Int16Array.from(target),
      });
    }
  };
  snap();
  const order = [];
  let aliveCount = n;
  let r = 0;

  /** Cobertura que corta a linha a->b (índice) ou -1. */
  function blocker(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    let best = -1;
    let bestT = 2;
    for (let k = 0; k < covers.length; k += 1) {
      const c = covers[k];
      const t = ((c.x - ax) * dx + (c.y - ay) * dy) / len2;
      if (t <= 0.02 || t >= 0.98) continue;
      const px = ax + dx * t - c.x;
      const py = ay + dy * t - c.y;
      const rr = c.r * 0.85;
      if (px * px + py * py < rr * rr && t < bestT) { bestT = t; best = k; }
    }
    return best;
  }

  /** Lugar atrás da cobertura mais perto, do lado oposto ao inimigo (ou null). */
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
      const hx = c.x + (ex2 / el) * (c.r + 17);
      const hy = c.y + (ey2 / el) * (c.r + 17);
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
    if (hp[b] - d <= 0 && aliveCount === 1) d = hp[b] - 1;
    hp[b] = Math.max(0, hp[b] - d);
    if (hp[b] === 0) {
      aliveCount -= 1;
      order.push(b);
      if (a >= 0) kills[a] += 1;
      ev.push({ t: 'kill', a, b, ...extra });
    }
  }

  function moveTo(a, tx, ty, speed) {
    const dx = tx - x[a];
    const dy = ty - y[a];
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) return [0, 0];
    const s = Math.min(speed, d);
    return [(dx / d) * s, (dy / d) * s];
  }

  while (aliveCount > 1 && r < MAX_ROUNDS.shooter) {
    r += 1;
    const ev = [];
    if (r > shrinkStart) {
      const k = Math.min(1, (r - shrinkStart) / shrinkRounds);
      zone.r = startR + (endR - startR) * k;
      zone.x = W / 2 + (fx - W / 2) * k;
      zone.y = H / 2 + (fy - H / 2) * k;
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
      let nx = x[a] + mx;
      let ny = y[a] + my;
      for (const c of covers) {
        const dx = nx - c.x;
        const dy = ny - c.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const min = c.r + 14;
        if (d < min) {
          if (d < 0.001) { nx = c.x + min; } else { nx = c.x + (dx / d) * min; ny = c.y + (dy / d) * min; }
        }
      }
      x[a] = Math.round(Math.max(20, Math.min(W - 20, nx)));
      y[a] = Math.round(Math.max(20, Math.min(H - 20, ny)));
      inCover[a] = 0;
      for (const c of covers) {
        const dx = x[a] - c.x;
        const dy = y[a] - c.y;
        if (dx * dx + dy * dy < (c.r + 22) * (c.r + 22)) { inCover[a] = 1; break; }
      }
    }
    // tiros
    for (const a of alive) {
      const b = target[a];
      if (hp[a] <= 0 || b < 0 || hp[b] <= 0) continue;
      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 600) continue;
      const blk = blocker(x[a], y[a], x[b], y[b]);
      if (blk >= 0) {
        if (rng.next() < 0.3) ev.push({ t: 'shot', a, b, hit: 0, blk: blk + 1 });
        continue;
      }
      let chance = Math.max(0.2, 0.62 - d / 1600);
      if (inCover[b]) chance *= 0.7; // meio escondido
      if (rng.next() >= chance) { ev.push({ t: 'shot', a, b, hit: 0 }); continue; }
      const hs = rng.next() < 0.1;
      let dmg = 16 + rng.int(11);
      if (hs) dmg *= 2;
      ev.push({ t: 'shot', a, b, hit: 1, d: dmg, hs: hs ? 1 : 0 });
      damage(b, dmg, a, ev, { hs: hs ? 1 : 0 });
    }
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
    events.push(lite ? [] : ev);
    snap();
  }
  return { ...finish(order, hp, (i) => kills[i]), rounds: r, frames, events, covers, kills: Array.from(kills), maxHp: Array.from(maxHp) };
}

// ------------------------------------------------------------------ corrida de carrinhos
export const RACE_STATE = { normal: 0, boost: 1, slow: 2, crash: 3, chat: 4, done: 5 };

function simRace(rng, players, inputs, lite, ex) {
  const n = players.length;
  const FIN = RACE.laps * RACE.lap;
  const lanes = Math.max(1, Math.min(n, 12));
  const spd = new Float64Array(n);
  const prog = new Float64Array(n);
  const lane = new Int32Array(n);
  const boost = new Int32Array(n);
  const slow = new Int32Array(n);
  const stun = new Int32Array(n);
  const chat = new Int32Array(n);
  const doneAt = new Int32Array(n);
  const over = new Float64Array(n);
  const grid = shuffle(players.map((_, i) => i), rng);
  grid.forEach((i, pos) => {
    lane[i] = pos % lanes;
    prog[i] = -Math.floor(pos / lanes) * 14; // largada em fila
  });
  for (let i = 0; i < n; i += 1) spd[i] = 30 + rng.range(0, 5) + ex.spd[i];
  const frames = [];
  const events = [[]];
  const state = new Uint8Array(n);
  const snap = () => { if (!lite) frames.push({ p: Float32Array.from(prog), s: Uint8Array.from(state) }); };
  snap();
  const byRound = inputsByRound(inputs);
  const finishers = [];
  let firstAt = 0;
  let r = 0;
  while (r < MAX_ROUNDS.race) {
    r += 1;
    const ev = [];
    for (const inp of byRound.get(r) || []) {
      if (inp.i >= n || inp.c !== 'turbo' || doneAt[inp.i]) continue;
      chat[inp.i] = 4;
      ev.push({ t: 'cmd', a: inp.i, c: 'turbo' });
    }
    for (let i = 0; i < n; i += 1) {
      if (doneAt[i]) { state[i] = RACE_STATE.done; continue; }
      let v = 0;
      if (stun[i] > 0) {
        stun[i] -= 1;
        state[i] = RACE_STATE.crash;
      } else {
        v = spd[i] + rng.range(-3, 3);
        const roll = rng.next();
        if (roll < 0.012) { boost[i] = 5; ev.push({ t: 'boost', a: i }); } else if (roll < 0.024) { slow[i] = 4; ev.push({ t: 'oil', a: i }); } else if (roll < 0.031) {
          stun[i] = 3;
          v = 0;
          ev.push({ t: 'crash', a: i });
        }
        state[i] = RACE_STATE.normal;
        if (v > 0) {
          if (boost[i] > 0) { v *= 1.6; state[i] = RACE_STATE.boost; }
          if (chat[i] > 0) { v *= 1.5; state[i] = RACE_STATE.chat; }
          if (slow[i] > 0) { v *= 0.5; state[i] = RACE_STATE.slow; }
        } else state[i] = RACE_STATE.crash;
      }
      if (boost[i] > 0) boost[i] -= 1;
      if (slow[i] > 0) slow[i] -= 1;
      if (chat[i] > 0) chat[i] -= 1;
      prog[i] += v;
      if (prog[i] >= FIN) {
        doneAt[i] = r;
        over[i] = prog[i] - FIN;
        finishers.push(i);
        state[i] = RACE_STATE.done;
      }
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
  return { winner: placements[0], placements, rounds: r, decidedAt: firstAt || r, frames, events, lanes, lane: Array.from(lane) };
}

/**
 * Simulação completa. game = { mode, seed, players: [{ n, w, s, c }], inputs, algo, bonus, win, time }.
 * s = 1 para sub/membro; bonus = nível do bônus (0 a 3); algo ausente = o atual.
 * c = classe escolhida no chat (arena, fo-games-3): 0 = sorteada, 1 = guerreiro, 2 = arqueiro.
 * win/time (arena de tiro, fo-games-3): 'survivor' (último vivo) ou 'kills' (mais abates em time segundos).
 * lite = true: sem frames (o servidor só precisa do vencedor e do número de rodadas).
 */
export function simulate(game, { lite = false } = {}) {
  const players = game.players || [];
  const rng = makeRng(`${game.seed}|${game.mode}|${players.length}`);
  const g = { ...game, algo: ALGOS.includes(game.algo) ? game.algo : ALGO };
  const ex = extras(g);
  const v3 = g.algo === 'fo-games-3' || g.algo === 'fo-games-4';
  const rhythm = g.algo === 'fo-games-4'; // 0.10.5
  let out;
  if (g.mode === 'arena') out = v3 ? simArena3(rng, players, g.inputs, lite, ex, { rhythm }) : simArena(rng, players, g.inputs, lite, ex);
  else if (g.mode === 'shooter') {
    if (v3) out = simShooter3(rng, players, g.inputs, lite, ex, { win: g.win, time: g.time, rhythm });
    else out = g.algo === 'fo-games-1' ? simShooterV1(rng, players, g.inputs, lite, ex) : simShooterV2(rng, players, g.inputs, lite, ex);
  } else out = v3 ? simRace3(rng, players, g.inputs, lite, ex) : simRace(rng, players, g.inputs, lite, ex);
  return { mode: game.mode, roundMs: ROUND_MS[game.mode], decidedAt: out.rounds, ...out };
}

/** Quando o jogo acaba de verdade (ms desde a largada). */
export function gameDuration(result) {
  return result.rounds * result.roundMs;
}

/** Rodada em andamento num instante (1 = primeira). */
export function roundAt(game, t) {
  return Math.floor((t - game.startAt) / ROUND_MS[game.mode]) + 1;
}
