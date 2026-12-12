/** Fase 4: lógica determinística dos minigames, sorteio comum e minigame no Durable Object. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, drawClassic, preselect, GAME_MODES, INTRO_MS } from '../../assets/js/games/logic.js';
import { cleanGiveaway } from '../../assets/js/games/giveaway-spec.js';
import { makeCore } from './fakes.js';

const chat = (id, name, text, platform = 'twitch', badges = []) => ({
  id: `c-${id}-${text}-${Math.random()}`, at: 0, platform, kind: 'chat', user: { id, name, color: '', badges }, parts: [{ t: 'text', v: text }],
});

test('minigames: mesma semente = mesmo vencedor; leve = completo; 2 a 200 participantes', () => {
  for (const mode of GAME_MODES) {
    for (const n of [2, 10, 50, 100, 200]) {
      const g = { mode, seed: `s${n}`, players: Array.from({ length: n }, (_, i) => ({ n: `p${i}`, w: 1 })), inputs: [] };
      const a = simulate(g);
      const b = simulate(g, { lite: true });
      assert.equal(a.winner, b.winner);
      assert.equal(a.rounds, b.rounds);
      assert.equal(a.frames.length, a.rounds + 1);
      assert.equal(new Set(a.placements).size, n);
    }
  }
  assert.equal(drawClassic('x', [{ w: 1 }, { w: 1 }]), drawClassic('x', [{ w: 1 }, { w: 1 }]));
  assert.equal(preselect('x', Array.from({ length: 300 }, () => ({ w: 1 })), 200).length, 200);
  assert.equal(cleanGiveaway({ keyword: '  !Participar agora', mode: 'xx' }).keyword, '!participar');
});

test('sorteio comum: inscrição pela palavra-chave, filtro de subs, custo em pontos, histórico conferível', async () => {
  let t = Date.parse('2026-12-09T20:00:00Z');
  const replies = [];
  const { core } = makeCore({ now: () => t, twitchSend: async (uid, text) => { replies.push(text); return true; } });
  await core.rememberUid('u1');
  await core.setConfig({ points: { perMessage: 10, messageCooldown: 0 } });
  await core.publish([chat('1', 'Ana', 'oi'), chat('2', 'Beto', 'oi')]);
  const r = await core.gw.open({ title: 'Chave', keyword: '!entrar', cost: 5, onlySubs: false });
  assert.equal(r.ok, true);
  assert.match(replies.at(-1), /!entrar/);
  await core.publish([chat('1', 'Ana', '!entrar'), chat('1', 'Ana', '!entrar'), chat('2', 'Beto', '!ENTRAR'), chat('3', 'SemPontos', '!entrar')]);
  const view = (await core.gw.view()).gw;
  assert.deepEqual(view.entries.map((e) => e.n), ['Ana', 'Beto', 'SemPontos']);
  assert.equal(core.points.get('tw:1').pts, 30 - 5, 'Ana: 3 mensagens de 10 pontos, pagou 5 uma vez só');
  const d = await core.gw.draw();
  assert.equal(d.ok, true);
  assert.equal(d.gw.status, 'done');
  const hist = await core.gw.history();
  assert.equal(hist.length, 1);
  const item = await core.gw.historyItem(hist[0].id);
  const entries = item.entries.map(([n, p, w]) => ({ n, p, w }));
  assert.equal(entries[drawClassic(item.seed, entries)].n, item.winner.n, 'refazer com a semente dá o mesmo ganhador');
  assert.ok(d.gw.seed && d.gw.seedHash);
  t += 8000;
  await core.alarm();
  assert.match(replies.at(-1), /Parabéns/);
});

test('modelo de overlay "giveaway" traz os dois widgets', async () => {
  const { makeOverlays } = await import('../src/overlays.js');
  const { MemoryStore } = await import('../src/memory-store.js');
  const { makeVault } = await import('../src/crypto.js');
  const ov = makeOverlays({ store: new MemoryStore(), vault: makeVault('x'.repeat(40)) });
  const o = await ov.create('u1', { template: 'giveaway' });
  assert.deepEqual(o.widgets.map((w) => w.type).sort(), ['giveaway', 'minigame']);
});

test('minigame: bots, comando do chat numa rodada futura e vencedor decidido pelo servidor', async () => {
  let t = Date.parse('2026-12-09T20:00:00Z');
  const { core } = makeCore({ now: () => t });
  await core.rememberUid('u1');
  const ws = (await core.connect({ role: 'overlay', overlayId: 'o1' })).webSocket;
  const r = await core.gw.testGame('race', 50);
  assert.equal(r.ok, true);
  assert.equal(r.game.players.length, 50);
  t += INTRO_MS + 2000;
  assert.equal((await core.gw.testInput()).ok, true);
  const inp = ws.messages('gameInput').at(-1).input;
  assert.ok(inp.r >= 3);
  // termina no alarme
  for (let i = 0; i < 10 && core.gw.game.status === 'running'; i += 1) {
    t = core.gw.game.endAt + 400;
    await core.alarm();
  }
  const end = ws.messages('gameEnd').at(-1);
  const replay = simulate({ mode: 'race', seed: core.gw.game.seed, players: core.gw.game.players, inputs: core.gw.game.inputs, algo: core.gw.game.algo, bonus: core.gw.game.bonus }, { lite: true });
  assert.equal(end.result.winner, replay.winner);
  assert.equal((await core.gw.testGame('xx', 5)).ok, false);
});

test('0.10.4: confirmação de presença: quem ganha confirma no chat; sem confirmar, sorteia outro e avisa', async () => {
  let t = Date.parse('2026-12-12T20:00:00Z');
  const replies = [];
  const { core } = makeCore({ now: () => t, twitchSend: async (uid, text) => { replies.push(text); return true; } });
  await core.rememberUid('u1');
  await core.gw.open({ title: 'Chave', keyword: '!entrar', confirm: true, confirmMode: 'word', confirmWord: '!Presente agora', confirmSecs: 30, style: 'instant' });
  assert.equal(core.gw.gw.opts.confirmWord, '!presente', 'palavra limpa: minúscula, uma palavra');
  await core.publish([chat('1', 'Ana', '!entrar'), chat('2', 'Beto', '!entrar'), chat('3', 'Caio', '!entrar')]);
  const d = await core.gw.draw();
  const first = d.gw.winner.n;
  assert.equal(d.gw.confirm.state, 'wait');
  assert.equal(d.gw.confirm.word, '!presente');
  t += 3000;
  await core.alarm(); // anúncio do vencedor com o pedido de confirmação
  assert.match(replies.at(-1), new RegExp(`${first}, digite !presente`));
  // outra pessoa digitando não confirma
  const other = ['Ana', 'Beto', 'Caio'].find((n) => n !== first);
  const id = (n) => String(['Ana', 'Beto', 'Caio'].indexOf(n) + 1);
  await core.publish([chat(id(other), other, '!presente')]);
  assert.equal(core.gw.gw.confirm.state, 'wait');
  // o tempo acaba: sorteia outro (não o mesmo) e avisa
  t += 31_000;
  await core.alarm();
  assert.ok(replies.some((r) => r.includes(`${first} não confirmou`)));
  const g2 = (await core.gw.view()).gw;
  assert.notEqual(g2.winner.n, first);
  assert.equal(g2.noShows, 1);
  assert.equal(g2.confirm.state, 'wait');
  assert.equal(g2.winnersList[0].n, first);
  // o segundo confirma no chat
  await core.publish([chat(id(g2.winner.n), g2.winner.n, '!PRESENTE')]);
  assert.equal(core.gw.gw.confirm.state, 'ok');
  assert.match(replies.at(-1), /confirmou a presença/);
  // depois de confirmado, o alarme não sorteia mais ninguém
  t += 60_000;
  await core.alarm();
  assert.equal((await core.gw.view()).gw.winners, 2);
});

test('0.10.4: confirmação desligada = como antes; ninguém sobrando = avisa', async () => {
  let t = Date.parse('2026-12-12T20:00:00Z');
  const replies = [];
  const { core } = makeCore({ now: () => t, twitchSend: async (uid, text) => { replies.push(text); return true; } });
  await core.rememberUid('u1');
  await core.gw.open({ title: 'A', keyword: '!entrar', style: 'instant' });
  await core.publish([chat('1', 'Ana', '!entrar')]);
  const d = await core.gw.draw();
  assert.equal(d.gw.confirm, null);
  await core.gw.reset();
  await core.gw.open({ title: 'B', keyword: '!entrar', confirm: true, confirmSecs: 10, style: 'instant' });
  await core.publish([chat('1', 'Ana', '!entrar')]);
  await core.gw.draw();
  t += 15_000;
  await core.alarm();
  assert.ok(replies.some((r) => /Não sobrou ninguém/.test(r)));
  assert.equal(core.gw.gw.confirm.state, 'none');
});
test('0.10.5: confirmação de presença padrão = qualquer mensagem do ganhador (outras pessoas não contam)', async () => {
  let t = Date.parse('2026-12-12T20:00:00Z');
  const replies = [];
  const { core } = makeCore({ now: () => t, twitchSend: async (uid, text) => { replies.push(text); return true; } });
  await core.rememberUid('u1');
  await core.gw.open({ title: 'Chave', keyword: '!entrar', confirm: true, confirmSecs: 30, style: 'instant' });
  assert.equal(core.gw.gw.opts.confirmMode, 'any');
  await core.publish([chat('1', 'Ana', '!entrar'), chat('2', 'Beto', '!entrar')]);
  const d = await core.gw.draw();
  assert.equal(d.gw.confirm.word, '', 'sem palavra: qualquer mensagem');
  t += 3000;
  await core.alarm();
  const win = d.gw.winner.n;
  assert.match(replies.at(-1), new RegExp(`@${win}, mande qualquer mensagem`));
  const other = win === 'Ana' ? ['2', 'Beto'] : ['1', 'Ana'];
  await core.publish([chat(other[0], other[1], 'eu!')]);
  assert.equal(core.gw.gw.confirm.state, 'wait', 'outra pessoa não confirma');
  await core.publish([chat(win === 'Ana' ? '1' : '2', win, 'aqui, valeu!')]);
  assert.equal(core.gw.gw.confirm.state, 'ok');
});