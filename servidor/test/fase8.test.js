/** 0.8.0: simulador, labels (estatísticas da sessão), contador de espectadores, enquete, loja e emotes de 7TV/BTTV/FFZ. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { simEvent } from '../src/events.js';
import { applyEmotes, fetchThirdParty } from '../src/emotes3p.js';
import { cleanPollInput } from '../src/poll.js';
import { dayKey, weekKey } from '../src/stats.js';
import { makeCore } from './fakes.js';

let seq = 0;
const chat = (id, name, text, platform = 'twitch', badges = []) => ({
  id: `c8-${(seq += 1)}`, at: 0, platform, kind: 'chat', user: { id, name, color: '', badges }, parts: [{ t: 'text', v: text }],
});

function setup(extra = {}) {
  const box = { t: Date.parse('2026-12-11T20:00:00Z') };
  const sent = { twitch: [], youtube: [] };
  const { core, ctx } = makeCore({ now: () => box.t, twitchSend: async (uid, text) => { sent.twitch.push(text); return true; }, ...extra });
  core.ytSend = async (text) => { sent.youtube.push(text); return { ok: true }; };
  return { core, ctx, box, sent };
}

// ------------------------------------------------------------------ simulador
test('simulador: passa pelo caminho de verdade (metas, pontos, labels) e não fala no chat', async () => {
  const { core, sent } = setup();
  await core.rememberUid('u1');
  await core.setConfig({
    goals: [{ id: 'gfol1', title: 'Seguidores', type: 'follow', target: 10 }, { id: 'gbit1', title: 'Bits', type: 'bits', target: 1000 }],
    points: { follow: 50, perMessage: 0 },
    commands: { custom: [{ id: 'cmd-aaa', name: '!discord', response: 'discord.gg/x' }] },
  });
  const ws = (await core.connect({ role: 'overlay', overlayId: 'o1' })).webSocket;
  const f = await core.simulate({ type: 'follow', name: 'Ana Teste' });
  assert.equal(f.ok, true);
  assert.equal(f.event.sim, true);
  assert.equal(f.event.test, undefined);
  assert.equal(f.event.user.name, 'Ana Teste');
  await core.simulate({ type: 'bits', value: 500, name: 'Beto' });
  const goals = await core.goalsView();
  assert.equal(goals.find((g) => g.id === 'gfol1').current, 1, 'meta de seguidores subiu');
  assert.equal(goals.find((g) => g.id === 'gbit1').current, 500);
  await core.points.load();
  assert.equal(core.points.get('tw:sim-ana_teste').pts, 50, 'pontos do espectador simulado');
  const st = await core.stats.view();
  assert.equal(st.last.follow.n, 'Ana Teste');
  assert.equal(st.last.bits.v, 500);
  assert.equal(st.counts.follow, 1);
  assert.equal(st.top.day.bits[0].n, 'Beto');
  assert.ok(ws.messages('stats').length > 0);
  // comando pelo simulador: a resposta volta para o painel e não vai para o chat
  const c = await core.simulate({ type: 'chat', text: '!discord', name: 'Ana Teste', platform: 'twitch' });
  assert.deepEqual(c.replies, ['discord.gg/x']);
  assert.equal(sent.twitch.length, 0);
  // botão "Testar" antigo (real: false): só aparece, não conta
  const t = await core.simulate({ type: 'follow', real: false });
  assert.equal(t.event.test, true);
  assert.equal((await core.goalsView()).find((g) => g.id === 'gfol1').current, 1);
  // apagar espectadores simulados
  const cl = await core.simulate({ type: 'clear' });
  assert.equal(cl.removed >= 2, true);
  assert.equal(core.points.get('tw:sim-ana_teste'), null);
  assert.equal(core.points.takeBackup().some((r) => r.k.includes('sim-')), false, 'simulados não vão para o Firestore');
});

test('simulador: entrar no sorteio, votar, chuva de emotes, insígnias e espectadores falsos', async () => {
  const { core } = setup();
  await core.rememberUid('u1');
  assert.equal((await core.simulate({ type: 'entry' })).error, 'no_giveaway');
  await core.gw.open({ keyword: '!entrar' });
  await core.simulate({ type: 'entry', name: 'Caio' });
  assert.equal((await core.gw.view()).gw.count, 1);
  const em = simEvent({ type: 'emotes', platform: 'twitch' });
  assert.ok(em.parts.some((p) => p.t === 'emote' && p.url.startsWith('https://static-cdn.jtvnw.net/')));
  assert.deepEqual(simEvent({ type: 'chat', badge: 'mod' }).user.badges, ['moderator']);
  assert.deepEqual(simEvent({ type: 'chat', platform: 'youtube', badge: 'sub' }).user.badges, ['member']);
  assert.equal(simEvent({ type: 'ytgift', value: 5 }).platform, 'youtube');
  assert.equal(simEvent({ type: 'resub' }).months, 6);
  await core.simulate({ type: 'viewers', twitch: 120, youtube: 45 });
  const v = (await core.stats.view()).viewers;
  assert.deepEqual([v.twitch, v.youtube, v.sim], [120, 45, true]);
});

// ------------------------------------------------------------------ labels
test('labels: último de cada tipo, maior doação, top do dia/semana, sessão nova ao entrar ao vivo', async () => {
  const { core, box } = setup();
  await core.rememberUid('u1');
  const ev = (kind, extra) => ({ id: `e${(seq += 1)}`, at: box.t, platform: 'twitch', kind, user: { id: `${seq}`, name: extra.name, badges: [] }, ...extra });
  await core.publish([
    ev('bits', { name: 'Ana', value: 1000 }), ev('bits', { name: 'Beto', value: 100 }),
    ev('gift', { name: 'Caio', count: 5 }), ev('raid', { name: 'Dani', count: 42 }),
    { ...ev('superchat', { name: 'Eva', value: 20, amount: 'R$ 20,00' }), platform: 'youtube' },
    { ...ev('member', { name: 'Fabi' }), platform: 'youtube' },
    { ...ev('follow', { name: 'Gil' }), test: true }, // teste não conta
  ]);
  let st = await core.stats.view();
  assert.equal(st.last.bits.n, 'Beto', 'último bits');
  assert.equal(st.best.bits.n, 'Ana', 'maior bits da sessão');
  assert.equal(st.last.gift.v, 5);
  assert.equal(st.last.raid.v, 42);
  assert.equal(st.last.superchat.a, 'R$ 20,00');
  assert.equal(st.last.member.n, 'Fabi');
  assert.equal(st.last.follow, undefined);
  assert.equal(st.counts.sub, 5, 'subs de presente contam como subs');
  assert.deepEqual(st.top.week.bits.map((r) => r.n), ['Ana', 'Beto']);
  await core.publish([chat('9', 'Gil', 'oi'), chat('9', 'Gil', 'oi de novo')]);
  assert.equal((await core.stats.view()).top.day.chat[0].v, 2);
  // live nova: contadores zeram, "últimos" ficam
  await core.setLive({ manual: true });
  st = await core.stats.view();
  assert.equal(st.counts.bits, 0);
  assert.equal(st.last.bits.n, 'Beto');
  // desliga e liga de novo em 10 min: continua a mesma sessão
  await core.publish([ev('follow', { name: 'Hugo' })]);
  await core.setLive({ manual: false });
  box.t += 10 * 60_000;
  await core.setLive({ manual: true });
  assert.equal((await core.stats.view()).counts.follow, 1);
  await core.stats.reset('all');
  assert.deepEqual((await core.stats.view()).last, {});
  assert.equal(dayKey(Date.parse('2026-12-11T02:00:00Z')), '2026-12-10', 'dia no horário de Brasília');
  assert.equal(weekKey(Date.parse('2026-12-13T15:00:00Z')), '2026-12-07', 'semana começa na segunda');
});

// ------------------------------------------------------------------ espectadores
test('espectadores: Twitch a cada minuto, YouTube a cada 2 min com 1 unidade de cota, só com live e alguém conectado', async () => {
  let ytCalls = 0;
  const fetchFn = async (url) => {
    if (String(url).includes('/videos?')) {
      ytCalls += 1;
      return new Response(JSON.stringify({ items: [{ liveStreamingDetails: { concurrentViewers: '77' } }] }), { status: 200 });
    }
    throw new Error('sem rede');
  };
  const { core, box } = setup({ fetchFn, twitchViewers: async () => 150 });
  await core.rememberUid('u1');
  await core.ctx.storage.put('yt', { running: true, liveChatId: 'c1', videoId: 'v1', lastViewerAt: box.t });
  await core.stats.pollViewers();
  assert.equal(core.stats.viewers.youtube, null, 'sem ninguém conectado não gasta nada');
  assert.equal(ytCalls, 0);
  await core.connect({ role: 'overlay', overlayId: 'o1' });
  await core.setLive({ twitch: true });
  await core.stats.pollViewers();
  assert.deepEqual([core.stats.viewers.twitch, core.stats.viewers.youtube], [150, 77]);
  assert.equal((await core.usage()).units, 1);
  box.t += 61_000;
  await core.stats.pollViewers();
  assert.equal(ytCalls, 1, 'YouTube só a cada 2 minutos');
  box.t += 61_000;
  await core.stats.pollViewers();
  assert.equal(ytCalls, 2);
  assert.ok((await core.ctx.storage.get('tasks')).viewers > box.t);
});

// ------------------------------------------------------------------ enquete
test('enquete: votos pelo chat nas duas plataformas, troca de voto, contas unidas, tempo e resultado no chat', async () => {
  assert.equal(cleanPollInput({ question: 'x', options: ['a'] }).error, 'poll_options');
  assert.equal(cleanPollInput({ question: '', options: ['a', 'b'] }).error, 'poll_question');
  assert.equal(cleanPollInput({ question: 'q', options: ['a', 'b'], duration: 5 }).duration, 10);
  const { core, box, sent } = setup();
  await core.rememberUid('u1');
  const ws = (await core.connect({ role: 'overlay', overlayId: 'o1' })).webSocket;
  const r = await core.polls.start({ question: 'Qual jogo?', options: ['Soulmask', '7 Days', 'Outro'], duration: 60 });
  assert.equal(r.ok, true);
  assert.match(sent.twitch.at(-1), /Enquete: Qual jogo\? 1\) Soulmask/);
  assert.equal((await core.polls.start({ question: 'b', options: ['1', '2'] })).error, 'poll_running');
  await core.publish([
    chat('1', 'Ana', '!votar 1'), chat('2', 'Beto', '!votar 2'), chat('UC3', 'Caio', '!vote 2', 'youtube'),
    chat('1', 'Ana', '!votar 2'), // trocou o voto
    chat('4', 'Dani', '!votar 9'), chat('5', 'Eva', 'votar 1'), // inválidos
    chat('6', 'Fabi', '!votar soul'),
  ]);
  let v = core.polls.publicView();
  assert.deepEqual(v.options.map((o) => o.v), [1, 3, 0]);
  assert.equal(v.total, 4);
  // conta unida: mesmo voto nas duas plataformas
  await core.points.load();
  core.points.touch('yt:UC1', 'youtube', 'UC1', 'Ana YT');
  core.points.merge('tw:1', 'yt:UC1');
  await core.publish([chat('UC1', 'Ana YT', '!votar 3', 'youtube')]);
  v = core.polls.publicView();
  assert.deepEqual(v.options.map((o) => o.v), [1, 2, 1], 'Ana trocou de 2 para 3 pelo YouTube');
  assert.ok(ws.messages('poll').length > 0);
  box.t += 61_000;
  await core.alarm();
  v = core.polls.publicView();
  assert.equal(v.status, 'closed');
  assert.deepEqual(v.options.filter((o) => o.win).map((o) => o.t), ['7 Days']);
  assert.match(sent.twitch.at(-1), /Resultado: Qual jogo\? Venceu: 7 Days \(50%\)/);
  assert.equal(sent.youtube.length, 0, 'YouTube desligado por padrão (cota)');
  await core.publish([chat('7', 'Gil', '!votar 1')]);
  assert.equal(core.polls.publicView().total, 4, 'fechada não conta');
  assert.equal((await core.polls.history())[0].question, 'Qual jogo?');
  assert.equal((await core.ctx.storage.get('poll')).votes, undefined, 'quem votou não fica guardado');
  await core.polls.clear();
  assert.equal(core.polls.publicView(), null);
});

// ------------------------------------------------------------------ loja
test('loja: estoque, limite por pessoa, espera por pessoa, texto obrigatório, fila com aprovar e recusar (devolve)', async () => {
  const { core, box, sent } = setup();
  await core.rememberUid('u1');
  await core.setConfig({
    points: {
      perMessage: 0,
      store: [
        { id: 'item-a', name: 'Hidratar', cost: 10, stock: 2, action: 'alert', image: 'https://x.com/a.png', cooldown: 0 },
        { id: 'item-b', name: 'Música', cost: 30, approval: true, needText: true, perUser: 1, cooldown: 0, action: 'alert' },
        { id: 'item-c', name: 'Grito', cost: 5, userCooldown: 120, cooldown: 0, action: 'sound' },
      ],
    },
  });
  await core.points.load();
  for (const [id, n] of [['1', 'Ana'], ['2', 'Beto'], ['3', 'Caio']]) {
    core.points.touch(`tw:${id}`, 'twitch', id, n);
    core.points.add(`tw:${id}`, 100);
  }
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  await core.publish([chat('1', 'Ana', '!resgatar 1'), chat('2', 'Beto', '!resgatar 1'), chat('3', 'Caio', '!resgatar 1')]);
  assert.match(sent.twitch.at(-1), /esgotou/);
  assert.equal(core.points.get('tw:3').pts, 100, 'esgotado não cobra');
  const alerts = dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'redeem');
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].image, 'https://x.com/a.png');
  // texto obrigatório e fila
  await core.publish([chat('1', 'Ana', '!resgatar 2')]);
  assert.match(sent.twitch.at(-1), /escreva junto/);
  await core.publish([chat('1', 'Ana', '!resgatar 2 Evidências')]);
  assert.match(sent.twitch.at(-1), /O streamer vai aprovar/);
  assert.equal(core.points.get('tw:1').pts, 60);
  await core.publish([chat('1', 'Ana', '!resgatar 2 outra')]);
  assert.match(sent.twitch.at(-1), /o máximo/);
  let view = await core.shop.view();
  assert.equal(view.queue.length, 1);
  assert.equal(view.queue[0].text, 'Evidências');
  assert.equal(view.items.find((i) => i.id === 'item-a').left, 0);
  // aprovar: toca o alerta
  const before = dash.messages('event').length;
  assert.equal((await core.shop.decide(view.queue[0].id, true)).ok, true);
  const ev = dash.messages('event').slice(before).map((m) => m.e);
  assert.equal(ev[0].kind, 'redeem');
  assert.equal(ev[0].text, 'Evidências');
  assert.match(sent.twitch.at(-1), /aprovado/);
  // recusar: devolve os pontos e libera o limite
  await core.shop.restock('item-b');
  await core.publish([chat('2', 'Beto', '!resgatar 2 Garota de Ipanema')]);
  view = await core.shop.view();
  assert.equal(core.points.get('tw:2').pts, 60);
  await core.shop.decide(view.queue[0].id, false);
  assert.equal(core.points.get('tw:2').pts, 90, 'pontos devolvidos');
  assert.match(sent.twitch.at(-1), /recusado/);
  assert.equal((await core.shop.decide(view.queue[0].id, true)).ok, false, 'já decidido');
  // espera por pessoa
  await core.publish([chat('3', 'Caio', '!resgatar 3')]);
  await core.publish([chat('3', 'Caio', '!resgatar grito')]);
  assert.match(sent.twitch.at(-1), /de novo em 2 min/);
  box.t += 121_000;
  await core.publish([chat('3', 'Caio', '!resgatar 3')]);
  assert.match(sent.twitch.at(-1), /resgatou "Grito"/);
  // vitrine pública
  const pub = await core.shop.publicItems();
  assert.deepEqual(pub.map((i) => [i.n, i.name, i.left]), [[1, 'Hidratar', 0], [2, 'Música', null], [3, 'Grito', null]]);
  assert.ok(dash.messages('shop').length > 0);
});

// ------------------------------------------------------------------ emotes de fora
test('emotes 7TV/BTTV/FFZ: listas públicas, só https, palavra inteira vira emote', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(String(url));
    const body = {
      'https://7tv.io/v3/emote-sets/global': { emotes: [{ name: 'EZ', data: { host: { url: '//cdn.7tv.app/emote/AAA' } } }] },
      'https://api.betterttv.net/3/cached/emotes/global': [{ id: '54fa8f1401e468494b85b537', code: 'OMEGALUL' }],
      'https://7tv.io/v3/users/twitch/123': { emote_set: { emotes: [{ name: 'catJAM', data: { host: { url: '//cdn.7tv.app/emote/BBB' } } }, { name: 'mau', data: { host: { url: 'http://evil.com/x' } } }] } },
      'https://api.betterttv.net/3/cached/users/twitch/123': { channelEmotes: [{ id: '5f1b0186cf6d2144653d2970', code: 'peepoClap' }], sharedEmotes: [] },
      'https://api.frankerfacez.com/v1/room/id/123': { sets: { 1: { emoticons: [{ name: 'monkaS', urls: { 1: 'https://cdn.frankerfacez.com/emote/130762/1', 2: 'https://cdn.frankerfacez.com/emote/130762/2' } }] } } },
    }[String(url)];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('{}', { status: 404 });
  };
  const r = await fetchThirdParty(fetchFn, '123');
  assert.equal(r.ok, true);
  assert.equal(r.map.catJAM, 'https://cdn.7tv.app/emote/BBB/2x.webp');
  assert.equal(r.map.OMEGALUL, 'https://cdn.betterttv.net/emote/54fa8f1401e468494b85b537/2x');
  assert.equal(r.map.monkaS, 'https://cdn.frankerfacez.com/emote/130762/2');
  assert.equal(r.map.mau, undefined, 'endereço sem https é ignorado');
  const parts = applyEmotes([{ t: 'text', v: 'boa catJAM catJAMs EZ' }, { t: 'emote', v: 'Kappa', url: 'x' }], r.map);
  assert.deepEqual(parts.map((p) => (p.t === 'emote' ? `[${p.v}]` : p.v)).join(''), 'boa [catJAM] catJAMs [EZ][Kappa]');

  // no canal: o mapa é buscado uma vez e aplicado nas mensagens (Twitch e YouTube)
  const { core, box } = setup({ fetchFn, twitchBroadcasterId: async () => '123' });
  await core.rememberUid('u1');
  await core.publish([chat('1', 'Ana', 'oi')]);
  await core.emotes.busy;
  const ws = (await core.connect({ role: 'overlay', overlayId: 'o1' })).webSocket;
  await core.publish([chat('UC1', 'Beto', 'que isso monkaS', 'youtube')]);
  const e = ws.messages('event').at(-1).e;
  assert.deepEqual(e.parts.map((p) => p.t), ['text', 'emote']);
  const n = calls.length;
  box.t += 60_000;
  await core.publish([chat('1', 'Ana', 'EZ')]);
  assert.equal(calls.length, n, 'não busca de novo antes de 6 horas');
});
