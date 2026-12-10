/** 0.7.0: modos de revelar o vencedor do sorteio e a aba Comandos (personalizados, prontos e temporizadores). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawClassic } from '../../assets/js/games/logic.js';
import { cleanGiveaway, revealMs } from '../../assets/js/games/giveaway-spec.js';
import { cleanCommands, safeReply } from '../../assets/js/commands-spec.js';
import { sanitizeSettings } from '../../assets/js/widgets/settings.js';
import { ageText, durationText } from '../src/commands.js';
import { makeCore } from './fakes.js';

let seq = 0;
const chat = (id, name, text, platform = 'twitch', badges = []) => ({
  id: `c-${(seq += 1)}`, at: 0, platform, kind: 'chat', user: { id, name, color: '', badges }, parts: [{ t: 'text', v: text }],
});

function setup(extra = {}) {
  const box = { t: Date.parse('2026-12-10T20:00:00Z') };
  const sent = { twitch: [], youtube: [] };
  const { core, ctx } = makeCore({ now: () => box.t, twitchSend: async (uid, text) => { sent.twitch.push(text); return true; }, ...extra });
  core.ytSend = async (text) => { sent.youtube.push(text); return { ok: true }; };
  return { core, ctx, box, sent };
}

// ------------------------------------------------------------------ sorteio: modos de revelar
test('sorteio: roda, nomes sumindo e direto; o vencedor é o do servidor e o tempo vale para o anúncio', async () => {
  assert.equal(cleanGiveaway({}).style, 'roulette', 'padrão continua a roleta');
  assert.equal(cleanGiveaway({ style: 'xx' }).style, 'roulette');
  assert.equal(cleanGiveaway({ revealTime: 99 }).revealTime, 30);
  for (const [style, size] of [['wheel', 16], ['fade', 24], ['instant', 0]]) {
    const { core, box, sent } = setup();
    await core.rememberUid('u1');
    await core.gw.open({ title: 'Teclado', keyword: '!entrar', style, revealTime: 10 });
    const names = Array.from({ length: 40 }, (_, i) => chat(`${i + 1}`, `Pessoa${i + 1}`, '!entrar'));
    await core.publish(names);
    const d = await core.gw.draw();
    assert.equal(d.ok, true);
    const draw = d.gw.draw;
    assert.equal(draw.style, style);
    assert.equal(draw.secs, style === 'instant' ? 0 : 10);
    assert.equal(d.gw.winner.n, draw.winner.n);
    // o vencedor é o mesmo que o sorteio auditável (semente + inscritos)
    const item = await core.gw.historyItem((await core.gw.history())[0].id);
    const entries = item.entries.map(([n, p, w]) => ({ n, p, w }));
    assert.equal(entries[drawClassic(item.seed, entries)].n, draw.winner.n);
    if (size) {
      assert.equal(draw.names.length, size);
      assert.equal(new Set(draw.names.map((x) => x.n)).size, size, 'sem nome repetido');
      const wins = draw.names.filter((x) => x.win);
      assert.equal(wins.length, 1);
      assert.equal(wins[0].n, draw.winner.n);
    } else assert.equal(draw.names, undefined);
    // anúncio no chat só depois da animação
    const wait = revealMs(draw);
    assert.equal(wait, style === 'instant' ? 0 : 10_000);
    assert.equal((await core.ctx.storage.get('tasks')).gwAnnounce, draw.at + wait + 1500, 'anúncio marcado para depois da animação');
    box.t += wait + 1600;
    await core.alarm();
    assert.match(sent.twitch.at(-1), /Parabéns/);
  }
});

test('sorteio com poucos inscritos: a roda mostra só quem entrou', async () => {
  const { core } = setup();
  await core.rememberUid('u1');
  await core.gw.open({ keyword: '!entrar', style: 'wheel' });
  await core.publish([chat('1', 'Ana', '!entrar'), chat('2', 'Beto', '!entrar'), chat('3', 'Caio', '!entrar')]);
  const d = await core.gw.draw();
  assert.deepEqual(d.gw.draw.names.map((x) => x.n).sort(), ['Ana', 'Beto', 'Caio']);
});

// ------------------------------------------------------------------ comandos: limpeza
test('comandos: nomes, apelidos, nomes reservados e padrões', () => {
  const c = cleanCommands({
    custom: [
      { id: 'cmd-aaa', name: 'Discord', aliases: '!dc, servidor !Discord', response: 'Entre: discord.gg/x' },
      { id: 'cmd-bbb', name: '!pontos', response: 'x' },
      { id: 'cmd-ccc', name: '!dc', response: 'y' },
    ],
    timers: [{ id: 'tmr-aaa', message: 'Sigam!' }],
  });
  assert.equal(c.custom[0].name, '!discord');
  assert.equal(c.custom[0].aliases, '!dc !servidor');
  assert.equal(c.custom[1].enabled, false, '!pontos é dos pontos');
  assert.equal(c.custom[1].clash, true);
  assert.equal(c.custom[2].enabled, false, '!dc já é apelido de outro');
  assert.equal(c.timers[0].platforms, 'twitch', 'temporizador: só Twitch por padrão (cota do YouTube)');
  assert.equal(c.replyYouTube, false);
  assert.equal(c.builtin.uptime.enabled, true);
  assert.equal(c.builtin.accountage.enabled, false);
  assert.ok(sanitizeSettings({}).commands.builtin.so);
  assert.equal(safeReply('/ban alguém'), 'ban alguém', 'não vira comando da Twitch');
  assert.equal(safeReply('  !pontos'), 'pontos');
  assert.equal(durationText(2 * 3600_000 + 5 * 60_000), '2 h 05 min');
  assert.equal(ageText(400 * 86_400_000), '1 ano e 1 mês');
  assert.equal(ageText(3 * 86_400_000), '3 dias');
});

// ------------------------------------------------------------------ comandos personalizados
test('comando personalizado: variáveis, tempo de espera, permissão, plataforma; pontos continuam', async () => {
  const { core, box, sent } = setup();
  await core.rememberUid('u1');
  await core.setConfig({
    points: { perMessage: 10, messageCooldown: 0 },
    commands: {
      custom: [
        { id: 'cmd-aaa', name: '!abraço', aliases: '!hug', response: '{usuario} abraçou {alvo}! ({contador}) Você tem {pontos} {nomepontos}.', cooldown: 30 },
        { id: 'cmd-bbb', name: '!segredo', response: 'só mods', perm: 'mod', cooldown: 0 },
        { id: 'cmd-ccc', name: '!yt', response: 'só youtube', platforms: 'youtube', cooldown: 0 },
      ],
    },
  });
  await core.publish([chat('1', 'Ana', 'oi')]);
  await core.publish([chat('1', 'Ana', '!abraço @Beto')]);
  assert.equal(sent.twitch.at(-1), 'Ana abraçou Beto! (1) Você tem 20 pontos.');
  await core.publish([chat('2', 'Caio', '!hug')]);
  assert.equal(sent.twitch.length, 1, 'tempo de espera geral de 30 s');
  await core.publish([chat('9', 'Mod', '!hug', 'twitch', ['moderator'])]);
  assert.match(sent.twitch.at(-1), /Mod abraçou Mod! \(2\)/, 'moderador não espera');
  box.t += 31_000;
  await core.publish([chat('2', 'Caio', '!HUG')]);
  assert.match(sent.twitch.at(-1), /\(3\)/);
  const before = sent.twitch.length;
  await core.publish([chat('2', 'Caio', '!segredo'), chat('2', 'Caio', '!yt')]);
  assert.equal(sent.twitch.length, before, 'sem permissão / outra plataforma: não responde');
  await core.publish([chat('9', 'Mod', '!segredo', 'twitch', ['moderator'])]);
  assert.equal(sent.twitch.at(-1), 'só mods');
  // os comandos de pontos continuam respondendo
  await core.publish([chat('1', 'Ana', '!pontos')]);
  assert.match(sent.twitch.at(-1), /Ana tem \d+ pontos/);
  // YouTube: só responde com a opção ligada (cota)
  await core.publish([chat('Y1', 'Yara', '!yt', 'youtube')]);
  assert.equal(sent.youtube.length, 0);
  const cfg = await core.getConfig();
  await core.setConfig({ ...cfg, commands: { ...cfg.commands, replyYouTube: true } });
  await core.publish([chat('Y1', 'Yara', '!yt', 'youtube')]);
  assert.equal(sent.youtube.at(-1), 'só youtube');
  // teste do painel: mostra a resposta sem mandar no chat
  const n = sent.twitch.length;
  const res = await (await core.fetch(new Request('https://canal/cmd/test', { method: 'POST', body: JSON.stringify({ text: '!abraço Zé', as: 'all' }) }))).json();
  assert.equal(res.found, true);
  assert.match(res.reply, /abraçou Zé/);
  assert.equal(sent.twitch.length, n);
  const denied = await (await core.fetch(new Request('https://canal/cmd/test', { method: 'POST', body: JSON.stringify({ text: '!segredo', as: 'all' }) }))).json();
  assert.equal(denied.denied, true);
});

// ------------------------------------------------------------------ comandos prontos
test('comandos prontos: uptime, game, title, followage, so (só mod) e comandos', async () => {
  const { core, box, sent } = setup({
    twitchStream: async () => '',
    twitchChannel: async () => ({ title: 'Jogando com o chat', game: 'Soulmask' }),
    twitchUser: async (login) => (login.toLowerCase() === 'amigo' ? { id: '77', login: 'amigo', name: 'Amigo', createdAt: '2024-12-10T20:00:00Z' } : null),
    twitchChannelOf: async () => ({ title: 'x', game: '7 Days to Die' }),
    twitchFollowedAt: async (uid, userId) => (userId === '1' ? '2026-09-11T20:00:00Z' : ''),
  });
  await core.rememberUid('u1');
  await core.setConfig({ commands: { custom: [{ id: 'cmd-aaa', name: '!regras', response: 'Respeito sempre.' }] } });
  await core.publish([chat('1', 'Ana', '!uptime')]);
  assert.equal(sent.twitch.at(-1), 'A live está offline agora.');
  await core.setLive({ manual: true });
  box.t += 95 * 60_000;
  await core.publish([chat('2', 'Beto', '!uptime')]);
  assert.equal(sent.twitch.at(-1), 'A live está no ar há 1 h 35 min.');
  await core.publish([chat('1', 'Ana', '!jogo'), chat('1', 'Ana', '!titulo')]);
  assert.deepEqual(sent.twitch.slice(-2), ['Categoria: Soulmask', 'Título: Jogando com o chat']);
  await core.publish([chat('1', 'Ana', '!followage')]);
  assert.equal(sent.twitch.at(-1), 'Ana segue o canal há 3 meses.');
  box.t += 11_000; // tempo de espera padrão do comando pronto: 10 s
  await core.publish([chat('1', 'Ana', '!followage amigo')]);
  assert.equal(sent.twitch.at(-1), 'Amigo não segue o canal.');
  const n = sent.twitch.length;
  await core.publish([chat('1', 'Ana', '!so amigo')]);
  assert.equal(sent.twitch.length, n, '!so é só para moderador');
  await core.publish([chat('9', 'Mod', '!so @amigo', 'twitch', ['moderator'])]);
  assert.match(sent.twitch.at(-1), /twitch\.tv\/amigo \(última categoria: 7 Days to Die\)/);
  await core.publish([chat('3', 'Caio', '!comandos')]);
  assert.match(sent.twitch.at(-1), /!regras.*!uptime.*!pontos/);
  assert.ok(!sent.twitch.at(-1).includes('!so'), 'lista só o que a pessoa pode usar');
  // desligar um comando pronto
  const cfg = await core.getConfig();
  await core.setConfig({ ...cfg, commands: { ...cfg.commands, builtin: { ...cfg.commands.builtin, game: { enabled: false, cooldown: 0 } } } });
  const m = sent.twitch.length;
  box.t += 60_000;
  await core.publish([chat('1', 'Ana', '!game')]);
  assert.equal(sent.twitch.length, m);
});

// ------------------------------------------------------------------ temporizadores
test('temporizadores: só ao vivo, no intervalo e com mensagens mínimas no chat; YouTube desligado por padrão', async () => {
  const { core, box, sent } = setup();
  await core.rememberUid('u1');
  await core.setConfig({ commands: { timers: [{ id: 'tmr-aaa', name: 'Redes', message: 'Sigam nas redes!', interval: 10, minLines: 3 }] } });
  assert.equal((await core.ctx.storage.get('tasks') || {}).timers, undefined, 'offline: nada agendado');
  await core.setLive({ manual: true });
  assert.ok((await core.ctx.storage.get('tasks')).timers, 'ao vivo: agendado');
  const runAt = async (ms) => { box.t += ms; await core.commands.runTimers(); };
  await runAt(60_000); // primeira passada: marca o começo
  await core.publish([chat('1', 'Ana', 'a'), chat('2', 'Beto', 'b')]);
  await runAt(10 * 60_000);
  assert.equal(sent.twitch.length, 0, 'só 2 mensagens no chat');
  await core.publish([chat('3', 'Caio', 'c')]);
  await runAt(60_000);
  assert.deepEqual(sent.twitch, ['Sigam nas redes!']);
  assert.equal(sent.youtube.length, 0);
  await runAt(60_000);
  assert.equal(sent.twitch.length, 1, 'espera o intervalo de novo');
  // offline: para
  await core.setLive({ manual: false });
  await core.publish([chat('1', 'Ana', 'a'), chat('2', 'Beto', 'b'), chat('3', 'Caio', 'c')]);
  await runAt(20 * 60_000);
  assert.equal(sent.twitch.length, 1);
});
