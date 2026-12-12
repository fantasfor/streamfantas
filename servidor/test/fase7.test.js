/** 0.7.0: minigames (classes da arena, arena de tiro com colisão e "mais abates", corrida com batidas). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, ALGO } from '../../assets/js/games/logic.js';
import { RACE3 } from '../../assets/js/games/sim3.js';
import { verifyRecord } from '../../assets/js/games/verify.js';
import { cleanGiveaway, classFromText } from '../../assets/js/games/giveaway-spec.js';
import { makeCore } from './fakes.js';

const chat = (id, name, text, platform = 'twitch', badges = []) => ({
  id: `c-${id}-${text}-${Math.random()}`, at: 0, platform, kind: 'chat', user: { id, name, color: '', badges }, parts: [{ t: 'text', v: text }],
});
const players = (n, extra = () => ({})) => Array.from({ length: n }, (_, i) => ({ n: `p${i}`, w: 1, ...extra(i) }));

// ------------------------------------------------------------------ arena medieval
test('arena: classe escolhida vale; sem escolha é sorteada; mesmo resultado no servidor e no OBS', () => {
  assert.equal(ALGO, 'fo-games-4'); // 0.10.5: ritmo variado
  const ps = players(30, (i) => ({ c: i % 3 }));
  const a = simulate({ mode: 'arena', seed: 'cls', players: ps, inputs: [] });
  const lite = simulate({ mode: 'arena', seed: 'cls', players: ps, inputs: [] }, { lite: true });
  assert.equal(a.winner, lite.winner);
  assert.equal(a.rounds, lite.rounds);
  assert.deepEqual(a.classes, ['warrior', 'archer']);
  for (let i = 0; i < 30; i += 1) {
    if (i % 3 === 1) assert.equal(a.cls[i], 0, 'guerreiro escolhido');
    if (i % 3 === 2) assert.equal(a.cls[i], 1, 'arqueiro escolhido');
  }
  const random = a.cls.filter((_, i) => i % 3 === 0);
  assert.ok(random.includes(0) && random.includes(1), 'sem escolha: as duas classes aparecem');
  // arqueiro ataca de longe (flecha) e guerreiro de perto
  const hits = a.events.flat().filter((e) => e.t === 'hit');
  assert.ok(hits.some((e) => e.rg === 1 && a.cls[e.a] === 1), 'flecha de longe');
  assert.ok(hits.some((e) => e.rg === 0 && a.cls[e.a] === 0), 'golpe de perto');
  assert.ok(!hits.some((e) => e.rg === 1 && a.cls[e.a] === 0), 'guerreiro não atira');
});

test('arena: guerreiro e arqueiro ganham na mesma proporção (partidas pequenas e grandes)', () => {
  for (const [size, games] of [[2, 600], [10, 300], [50, 80]]) {
    let war = 0;
    for (let g = 0; g < games; g += 1) {
      const res = simulate({ mode: 'arena', seed: `eq${size}-${g}`, players: players(size, (i) => ({ c: (i % 2) + 1 })), inputs: [] }, { lite: true });
      if (res.cls[res.winner] === 0) war += 1;
    }
    const rate = war / games;
    assert.ok(rate > 0.38 && rate < 0.62, `n=${size}: guerreiro venceu ${(rate * 100).toFixed(1)}%`);
  }
});

test('arena com 200: o bônus de sub continua (mais vida para quem é sub)', () => {
  const ps = players(200, (i) => ({ s: i < 20 ? 1 : 0, c: (i % 2) + 1 }));
  const res = simulate({ mode: 'arena', seed: 'b', players: ps, inputs: [], bonus: 3 }, { lite: true });
  assert.equal(res.maxHp[0] - res.maxHp[30], 35, 'guerreiro sub x guerreiro comum');
  assert.equal(res.maxHp[1] - res.maxHp[31], 35, 'arqueiro sub x arqueiro comum');
});

// ------------------------------------------------------------------ arena de tiro
/** Distância do ponto até a borda do obstáculo. */
function gap(c, x, y) {
  if (c.kind === 0) return Math.hypot(x - c.x, y - c.y) - c.r;
  const dx = Math.max(Math.abs(x - c.x) - c.w / 2, 0);
  const dy = Math.max(Math.abs(y - c.y) - c.h / 2, 0);
  return dx === 0 && dy === 0 ? -Math.min(c.w / 2 - Math.abs(x - c.x), c.h / 2 - Math.abs(y - c.y)) : Math.hypot(dx, dy);
}

test('arena de tiro: obstáculos sem sobreposição e com espaço; ninguém atravessa nenhum', () => {
  for (const seed of ['t1', 't2', 't3', 't4']) {
    const n = seed === 't1' ? 200 : 60;
    const a = simulate({ mode: 'shooter', seed, players: players(n), inputs: [] });
    const cs = a.covers;
    assert.ok(cs.some((c) => c.kind === 2) && cs.some((c) => c.kind === 1) && cs.some((c) => c.kind === 0), 'muro, caixote e pedra');
    for (let i = 0; i < cs.length; i += 1) {
      for (let j = i + 1; j < cs.length; j += 1) {
        const gx = Math.abs(cs[i].x - cs[j].x) - (cs[i].w + cs[j].w) / 2;
        const gy = Math.abs(cs[i].y - cs[j].y) - (cs[i].h + cs[j].h) / 2;
        assert.ok(gx >= 64 || gy >= 64, `obstáculos ${i} e ${j} colados (${seed})`);
      }
    }
    let worst = Infinity;
    for (const f of a.frames) {
      for (let i = 0; i < n; i += 1) {
        if (f.hp[i] <= 0) continue;
        for (const c of cs) worst = Math.min(worst, gap(c, f.x[i], f.y[i]));
      }
    }
    assert.ok(worst >= 12, `personagem entrou no obstáculo (${seed}): ${worst.toFixed(1)}`);
  }
});

test('arena de tiro: "mais abates" dura o tempo escolhido, quem cai volta, vence quem derrubou mais', () => {
  const ps = players(40);
  const a = simulate({ mode: 'shooter', seed: 'k', players: ps, inputs: [], win: 'kills', time: 90 });
  const lite = simulate({ mode: 'shooter', seed: 'k', players: ps, inputs: [], win: 'kills', time: 90 }, { lite: true });
  assert.equal(a.win, 'kills');
  assert.equal(a.rounds, 90, '90 s = 90 rodadas');
  assert.equal(lite.winner, a.winner);
  assert.ok(a.events.flat().some((e) => e.t === 'spawn'), 'volta ao jogo');
  assert.equal(a.kills[a.winner], Math.max(...a.kills));
  assert.equal(new Set(a.placements).size, 40);
  // "último sobrevivente" continua igual (zona) e é o padrão
  const s = simulate({ mode: 'shooter', seed: 'k', players: ps, inputs: [] });
  assert.equal(s.win, 'survivor');
  assert.ok(s.rounds < 400);
  assert.equal(cleanGiveaway({}).shooterWin, 'survivor');
  assert.equal(cleanGiveaway({ shooterTime: 5 }).shooterTime, 30);
});

// ------------------------------------------------------------------ corrida
test('corrida: carros batem e se empurram, quase nunca ficam um dentro do outro', () => {
  const n = 120;
  const a = simulate({ mode: 'race', seed: 'r', players: players(n), inputs: [] });
  assert.ok(a.lat3);
  assert.ok(a.events.flat().some((e) => e.t === 'bump'), 'tem batida entre carros');
  let pairs = 0;
  let deep = 0;
  for (const f of a.frames.slice(3)) {
    const run = [];
    for (let i = 0; i < n; i += 1) if (f.s[i] !== 5) run.push(i);
    run.sort((x, y) => f.p[y] - f.p[x]);
    for (let k = 0; k < run.length; k += 1) {
      for (let m = k + 1; m < run.length && f.p[run[k]] - f.p[run[m]] < RACE3.carLen; m += 1) {
        pairs += 1;
        if (f.p[run[k]] - f.p[run[m]] < RACE3.carLen * 0.5 && Math.abs(f.l[run[k]] - f.l[run[m]]) < RACE3.carW * 0.5) deep += 1;
      }
    }
  }
  assert.ok(deep <= pairs * 0.02 + 2, `carros encavalados: ${deep} de ${pairs}`);
  for (const f of a.frames) for (let i = 0; i < n; i += 1) assert.ok(Math.abs(f.l[i]) <= RACE3.latMax + 1e-6, 'dentro da pista');
});

// ------------------------------------------------------------------ registros antigos e novos
test('conferir: registros fo-games-1, fo-games-2 e fo-games-3 (com classe e "mais abates")', () => {
  const entries = Array.from({ length: 16 }, (_, i) => [`p${i}`, 'twitch', 1, i < 3 ? 1 : 0, i % 3]);
  for (const algo of [undefined, 'fo-games-2', 'fo-games-3', 'fo-games-4']) {
    for (const mode of ['arena', 'shooter', 'race']) {
      const extra = mode === 'shooter' && (algo === 'fo-games-3' || algo === 'fo-games-4') ? { win: 'kills', time: 60 } : {};
      const ps = entries.map(([n, , w, s, c]) => ({ n, w, s, c }));
      const res = simulate({ mode, seed: 'v:0', players: ps, inputs: [], algo: algo || 'fo-games-1', bonus: 2, ...extra }, { lite: true });
      const item = { mode, seed: 'v:0', entries, picked: null, inputs: [], algo, bonus: 2, winnerIdx: res.winner, winner: { n: entries[res.winner][0] }, ...extra };
      assert.equal(verifyRecord(item), true, `${algo} ${mode}`);
      const other = (res.winner + 1) % 16;
      assert.equal(verifyRecord({ ...item, winnerIdx: other, winner: { n: entries[other][0] } }), false);
    }
  }
});

// ------------------------------------------------------------------ servidor
test('chat: "!sorteio guerreiro" escolhe a classe, dá para trocar, e o jogo e o histórico guardam', async () => {
  assert.equal(classFromText('!sorteio guerreiro'), 1);
  assert.equal(classFromText('!sorteio Arqueiro'), 2);
  assert.equal(classFromText('!sorteio archer agora'), 2);
  assert.equal(classFromText('!sorteio'), 0);
  assert.equal(classFromText('!sorteio mago'), 0);
  let t = Date.parse('2026-12-10T20:00:00Z');
  const replies = [];
  const { core } = makeCore({ now: () => t, twitchSend: async (uid, text) => { replies.push(text); return true; } });
  await core.rememberUid('u1');
  const r = await core.gw.open({ title: 'Arena', keyword: '!sorteio', mode: 'arena' });
  assert.equal(r.ok, true);
  assert.match(replies.at(-1), /!sorteio guerreiro/);
  await core.publish([
    chat('1', 'Ana', '!sorteio guerreiro'), chat('2', 'Beto', '!sorteio arqueiro'), chat('3', 'Caio', '!sorteio'),
    chat('2', 'Beto', '!sorteio guerreiro'), chat('3', 'Caio', '!sorteio'),
  ]);
  const view = (await core.gw.view()).gw;
  assert.equal(view.count, 3);
  const byName = Object.fromEntries(view.entries.map((e) => [e.n, e.c]));
  assert.deepEqual(byName, { Ana: 1, Beto: 1, Caio: 0 });
  const d = await core.gw.draw();
  assert.equal(d.ok, true);
  const g = core.gw.game;
  assert.equal(g.algo, 'fo-games-4');
  assert.deepEqual(g.players.map((p) => p.c), [1, 1, 0]);
  const sim = simulate(core.gw.publicGame(), { lite: true });
  assert.equal(sim.cls[0], 0);
  assert.equal(sim.cls[1], 0);
  t = g.endAt + 1000;
  await core.gw.onGameAlarm();
  const hist = await core.gw.history();
  const item = await core.gw.historyItem(hist[0].id);
  assert.deepEqual(item.entries.map((e) => e[4]), [1, 1, 0]);
  assert.equal(verifyRecord(item), true);
});

test('teste com bots: arena de tiro no modo "mais abates" com tempo', async () => {
  let t = Date.parse('2026-12-10T20:00:00Z');
  const { core } = makeCore({ now: () => t });
  await core.rememberUid('u1');
  const r = await core.gw.testGame('shooter', 30, 'normal', 'kills', 60);
  assert.equal(r.ok, true);
  assert.equal(r.game.win, 'kills');
  assert.equal(r.game.time, 60);
  assert.equal(core.gw.game.rounds, 60);
  t = core.gw.game.endAt + 1000;
  await core.gw.onGameAlarm();
  assert.equal(core.gw.game.status, 'done');
  const b = await core.gw.testGame('arena', 20);
  assert.equal(b.ok, true);
  assert.ok(b.game.players.some((p) => p.c === 1) && b.game.players.some((p) => p.c === 2), 'bots com classe escolhida');
});

test('0.10.5 (fo-games-4): ataques em ritmo variado (instantes diferentes, pausas, rajadas e esquivas)', () => {
  const ps = players(12, (i) => ({ c: (i % 2) + 1 }));
  const a = simulate({ mode: 'arena', seed: 'ritmo', players: ps, inputs: [] });
  const atk = a.events.flat().filter((e) => ['hit', 'miss', 'block'].includes(e.t));
  const fs = new Set(atk.map((e) => Math.round(e.f * 20)));
  assert.ok(atk.every((e) => e.f > 0 && e.f < 1), 'todo golpe tem o instante na rodada');
  assert.ok(fs.size >= 10, `instantes variados (${fs.size})`);
  assert.ok(atk.some((e) => e.dodge), 'tem esquiva');
  // rajada: o mesmo atacante duas vezes na mesma rodada contra o mesmo alvo
  const burst = a.events.some((ev) => {
    const seen = new Set();
    return ev.filter((e) => ['hit', 'miss', 'block'].includes(e.t)).some((e) => { const k = `${e.t === 'block' ? e.b : e.a}`; if (seen.has(k)) return true; seen.add(k); return false; });
  });
  assert.ok(burst, 'tem rajada');
  // pausa: alguém num duelo que não atacou na rodada
  const pause = a.events.some((ev) => ev.filter((e) => e.t === 'duel').some((d) => !ev.some((e) => ['hit', 'miss', 'block'].includes(e.t) && ((e.t === 'block' ? e.b : e.a) === d.a))));
  assert.ok(pause, 'tem pausa');
  const s = simulate({ mode: 'shooter', seed: 'ritmo', players: players(20), inputs: [] });
  const shots = s.events.flat().filter((e) => e.t === 'shot');
  assert.ok(new Set(shots.map((e) => Math.round(e.f * 20))).size >= 10, 'tiros em instantes variados');
  const perRound = s.events.map((ev) => ev.filter((e) => e.t === 'shot').length);
  assert.ok(new Set(perRound.slice(1, 30)).size > 3, 'quantidade de tiros muda de rodada para rodada');
  // o servidor (sem frames) e o OBS (com frames) continuam iguais
  const lite = simulate({ mode: 'arena', seed: 'ritmo', players: ps, inputs: [] }, { lite: true });
  assert.equal(lite.winner, a.winner);
  assert.equal(lite.rounds, a.rounds);
});