/** Fase 3: configurações (alertas, metas, pontos, moderação), avisos da Twitch, metas, pontos e rotas. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  sanitizeSettings, sanitizePart, censor, hasBanned, pickVariation, fillTemplate, alertVars, ALERT_TYPES, DEFAULT_BANNED,
} from '../../assets/js/widgets/settings.js';
import { fromTwitchNotification, fromYouTube, testEvent } from '../src/events.js';
import { eventsubSecret, resetAppTokenCache, ALERT_SUBSCRIPTIONS } from '../src/twitch.js';
import { Points, eventPoints } from '../src/points.js';
import { makeViewersStore, SHARDS } from '../src/viewers-store.js';
import { MemoryStore } from '../src/memory-store.js';
import { createApp } from '../src/worker.js';
import { ENV, SITE, API, apiRequest, fakePlatforms, runOAuth } from './helpers.js';
import { makeCore, fakeNamespace } from './fakes.js';

const chat = (id, name, text, platform = 'twitch', extra = {}) => ({
  id: `c-${id}-${text}-${Math.random()}`, at: 0, platform, kind: 'chat', user: { id, name, color: '', badges: [] }, parts: [{ t: 'text', v: text }], ...extra,
});

// ------------------------------------------------------------------ configurações
test('configurações: padrões, limpeza, variações em ordem e listas', () => {
  const s = sanitizeSettings({});
  assert.deepEqual(Object.keys(s), ['alerts', 'goals', 'points', 'moderation', 'presets', 'commands', 'tts']); // commands: 0.7.0; tts: 0.10.0
  assert.deepEqual(Object.keys(s.alerts.types), ALERT_TYPES);
  assert.match(s.alerts.types.follow.text, /\{nome\}/);
  assert.equal(s.points.name, 'pontos');
  assert.deepEqual(s.moderation.bannedWords, DEFAULT_BANNED);

  const a = sanitizePart('alerts', { types: { bits: {
    text: '', duration: 999, image: 'javascript:x', sound: 'https://x.com/a.mp3', animIn: 'explode',
    variations: [{ min: 5000, text: 'GRANDE' }, { min: 1000, text: 'médio' }, { min: -5 }, 1, 2, 3, 4],
  } } });
  const bits = a.types.bits;
  assert.match(bits.text, /\{valor\}/, 'texto vazio volta ao padrão');
  assert.equal(bits.duration, 30);
  assert.equal(bits.image, '');
  assert.equal(bits.sound, 'https://x.com/a.mp3');
  assert.equal(bits.animIn, 'zoom');
  assert.equal(bits.variations.length, 5);
  assert.deepEqual(bits.variations.map((v) => v.min).slice(0, 3), [1, 1000, 1000]);

  const g = sanitizePart('goals', [{ id: 'g1234', title: 'Subs', type: 'sub', target: 0 }, { id: 'g1234' }, { id: '!', type: 'xx' }]);
  assert.equal(g.length, 2);
  assert.equal(g[0].target, 1);
  assert.equal(g[1].id, 'goal3');
  assert.equal(g[1].type, 'follow');

  const p = sanitizePart('points', { name: '  ', perMinute: -3, store: [{ id: 'item1', name: 'Grito', cost: 50, action: 'sound' }, { id: 'item1' }] });
  assert.equal(p.name, 'pontos');
  assert.equal(p.perMinute, 0);
  assert.equal(p.store.length, 1);

  const m = sanitizePart('moderation', { bannedWords: 'Feio, @feio\nchato', blockedUsers: ['@Troll', 'troll', ''] });
  assert.deepEqual(m.bannedWords, ['feio', 'chato']);
  assert.deepEqual(m.blockedUsers, ['troll']);
  assert.equal(sanitizePart('xyz', {}), null);
});

test('moderação e textos: censura por palavra inteira, variação por valor, variáveis', () => {
  assert.equal(censor('que MERDA de jogo', ['merda']), 'que *** de jogo');
  assert.equal(censor('merdadeiro', ['merda']), 'merdadeiro', 'só palavra inteira');
  assert.equal(censor('ó merda!', ['merda']), 'ó ***!');
  assert.equal(hasBanned('tudo certo', ['merda']), false);
  const cfg = { text: 'base', image: 'a', sound: '', accentColor: '#111111', variations: [{ min: 1000, text: 'mil', image: '', sound: 's', accentColor: '#222222' }, { min: 5000, text: '', image: 'b', sound: '', accentColor: '#333333' }] };
  assert.equal(pickVariation(cfg, 500).text, 'base');
  assert.equal(pickVariation(cfg, 1000).text, 'mil');
  const big = pickVariation(cfg, 9000);
  assert.equal(big.text, 'base');
  assert.equal(big.image, 'b');
  assert.equal(big.variation, 5000);
  const vars = alertVars({ user: { name: 'Ana' }, amount: '500 bits', value: 500, text: 'oi', months: 3, tier: '2' });
  const parts = fillTemplate('{nome} mandou {valor}: {mensagem} {x}', vars);
  assert.deepEqual(parts.map((p) => p.v), ['Ana', ' mandou ', '500 bits', ': ', 'oi', ' {x}']);
  assert.equal(parts[0].t, 'var');
});

// ------------------------------------------------------------------ eventos novos
test('Twitch: avisos do EventSub viram eventos (seguidor, subs, presente, bits, raid, live)', () => {
  const f = fromTwitchNotification('channel.follow', { user_id: '5', user_name: 'Ana' }, 'm1', 1);
  assert.deepEqual([f.id, f.kind, f.user.name], ['tw-m1', 'follow', 'Ana']);
  assert.equal(fromTwitchNotification('channel.subscribe', { user_id: '5', is_gift: true }, 'm2'), null);
  const s = fromTwitchNotification('channel.subscribe', { user_id: '5', user_name: 'Ana', tier: '2000' }, 'm3');
  assert.deepEqual([s.kind, s.months, s.tier], ['sub', 1, '2']);
  const r = fromTwitchNotification('channel.subscription.message', { user_id: '5', user_name: 'Ana', tier: '1000', cumulative_months: 14, message: { text: 'oi' } }, 'm4');
  assert.deepEqual([r.months, r.text, r.value], [14, 'oi', 14]);
  const g = fromTwitchNotification('channel.subscription.gift', { user_id: '5', user_name: 'Ana', total: 5, is_anonymous: true, tier: '1000' }, 'm5');
  assert.deepEqual([g.kind, g.count, g.user.name, g.user.id], ['gift', 5, 'Anônimo', '']);
  const b = fromTwitchNotification('channel.cheer', { user_id: '5', user_name: 'Ana', bits: 1500, message: 'toma' }, 'm6');
  assert.deepEqual([b.value, b.amount], [1500, '1500 bits']);
  const raid = fromTwitchNotification('channel.raid', { from_broadcaster_user_id: '9', from_broadcaster_user_name: 'Outro', viewers: 80 }, 'm7');
  assert.deepEqual([raid.kind, raid.count, raid.user.name], ['raid', 80, 'Outro']);
  assert.equal(fromTwitchNotification('stream.online', {}, 'm8').on, true);
  assert.equal(ALERT_SUBSCRIPTIONS.length, 8);
});

test('YouTube: Super Chat com valor numérico, Super Sticker e marco de membro separados', () => {
  const sc = fromYouTube({ id: 'y1', snippet: { type: 'superChatEvent', superChatDetails: { amountDisplayString: 'R$ 25,00', amountMicros: '25000000', currency: 'BRL', userComment: 'oi' } }, authorDetails: { channelId: 'UC1', displayName: 'Bia' } }, 1);
  assert.deepEqual([sc.kind, sc.value, sc.currency], ['superchat', 25, 'BRL']);
  const st = fromYouTube({ id: 'y2', snippet: { type: 'superStickerEvent', superStickerDetails: { amountDisplayString: 'R$ 5', amountMicros: '5000000' } }, authorDetails: {} }, 1);
  assert.equal(st.kind, 'supersticker');
  const ms = fromYouTube({ id: 'y3', snippet: { type: 'memberMilestoneChatEvent', memberMilestoneChatDetails: { memberMonth: 6 } }, authorDetails: {} }, 1);
  assert.deepEqual([ms.kind, ms.months], ['milestone', 6]);
  assert.equal(testEvent('bits', 'twitch', 1, 2500).value, 2500);
  assert.equal(testEvent('milestone', null, 1).kind, 'milestone');
});

// ------------------------------------------------------------------ canal: moderação e metas
test('canal: moderação esconde bloqueados, censura alertas e não dá alerta a bloqueado', async () => {
  const { core } = makeCore();
  await core.setConfig({ moderation: { bannedWords: ['feio'], blockedUsers: ['troll'], hideBlockedChat: true, censorChat: true } });
  const ws = (await core.connect({ role: 'dash' })).webSocket;
  await core.publish([chat('1', 'Troll', 'oi')]);
  await core.publish([chat('2', 'Ana', 'você é feio')]);
  await core.publish([{ id: 'b1', at: 1, platform: 'twitch', kind: 'bits', value: 100, amount: '100 bits', text: 'feio demais', user: { id: '1', name: 'troll' } }]);
  const evs = ws.messages('event').map((m) => m.e);
  assert.equal(evs.length, 2);
  assert.equal(evs[0].parts[0].v, 'você é ***');
  assert.equal(evs[1].text, '*** demais');
  assert.equal(evs[1].noAlert, true);
});

test('canal: metas contam eventos, comemoram uma vez, aceitam ajuste e reset; teste não conta', async () => {
  let t = Date.parse('2026-12-09T12:00:00Z');
  const { core } = makeCore({ now: () => t });
  await core.setConfig({ goals: [
    { id: 'gsub1', title: 'Subs', type: 'sub', target: 3 },
    { id: 'gbit1', title: 'Bits', type: 'bits', target: 1000, start: 900 },
    { id: 'gold1', title: 'Velha', type: 'follow', target: 5, endsAt: '2026-12-01T00:00', endsAtTs: Date.parse('2026-12-01T00:00:00Z') },
  ] });
  const ws = (await core.connect({ role: 'overlay', overlayId: 'o1' })).webSocket;
  await core.publish([{ id: 's1', at: t, platform: 'twitch', kind: 'sub', user: { id: '1', name: 'A' } }]);
  await core.publish([{ id: 'g1', at: t, platform: 'twitch', kind: 'gift', count: 2, user: { id: '2', name: 'B' } }]);
  await core.publish([{ id: 'x1', at: t, platform: 'twitch', kind: 'bits', value: 500, test: true, user: { id: 'test', name: 'T' } }]);
  await core.publish([{ id: 'f1', at: t, platform: 'twitch', kind: 'follow', user: { id: '3', name: 'C' } }]);
  const goals = ws.messages('goals').at(-1).goals;
  assert.equal(goals.find((g) => g.id === 'gsub1').current, 3);
  assert.equal(goals.find((g) => g.id === 'gsub1').reached, true);
  assert.equal(goals.find((g) => g.id === 'gbit1').current, 900, 'evento de teste não mexe na meta');
  assert.equal(goals.find((g) => g.id === 'gold1').current, 0, 'meta vencida não conta');
  assert.deepEqual(ws.messages('celebrate').map((c) => c.id), ['gsub1']);
  await core.publish([{ id: 's2', at: t, platform: 'twitch', kind: 'sub', user: { id: '4', name: 'D' } }]);
  assert.equal(ws.messages('celebrate').length, 1, 'comemora só uma vez');

  await core.adjustGoal({ id: 'gbit1', delta: 150 });
  assert.equal(ws.messages('celebrate').at(-1).id, 'gbit1');
  await core.adjustGoal({ id: 'gsub1', reset: true });
  assert.equal((await core.goalsView()).find((g) => g.id === 'gsub1').current, 0);
  await core.adjustGoal({ id: 'gsub1', set: 2 });
  assert.equal((await core.goalsView()).find((g) => g.id === 'gsub1').current, 2);
  assert.equal((await core.adjustGoal({ id: 'nada' })).ok, false);
});

// ------------------------------------------------------------------ pontos
test('pontos: valores por evento e limite de mensagens contra flood', async () => {
  const cfg = sanitizePart('points', { perMessage: 2, messageCooldown: 60, follow: 50, bitsPer100: 10, superchatPerUnit: 10 });
  assert.equal(eventPoints({ kind: 'bits', value: 550 }, cfg), 55);
  assert.equal(eventPoints({ kind: 'superchat', value: 2.5 }, cfg), 25);
  assert.equal(eventPoints({ kind: 'gift', count: 3 }, cfg), cfg.sub * 3);
  let t = 1_000_000;
  const data = new Map();
  const storage = {
    async get(k) { return data.get(k); }, async put(k, v) { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) data.set(a, b); else data.set(k, v); },
    async list({ prefix }) { return new Map([...data].filter(([k]) => k.startsWith(prefix))); },
  };
  const p = new Points({ storage, now: () => t });
  await p.load();
  p.onEvent(chat('1', 'Ana', 'oi'), cfg);
  p.onEvent(chat('1', 'Ana', 'oi de novo'), cfg);
  assert.equal(p.get('tw:1').pts, 2, 'segunda mensagem dentro de 60 s não conta');
  t += 61_000;
  p.onEvent(chat('1', 'Ana', 'oi'), cfg);
  p.onEvent({ id: 'f', platform: 'twitch', kind: 'follow', user: { id: '1', name: 'Ana' } }, cfg);
  assert.equal(p.get('tw:1').pts, 54);
  assert.equal(p.onEvent(chat('test', 'T', 'x', 'twitch', { test: true }), cfg), 0, 'teste não dá pontos');
  assert.equal(await p.save(), 1);
  assert.equal(data.get('v:tw:1').pts, 54);
  assert.equal(await p.save(), 0, 'nada mudou: não grava');
});

test('pontos: comandos !pontos, !top, !loja/!resgatar e !unir entre plataformas', async () => {
  let t = Date.parse('2026-12-09T20:00:00Z');
  const replies = [];
  const { core } = makeCore({ now: () => t, twitchSend: async (uid, text) => { replies.push(text); return true; } });
  await core.rememberUid('u1');
  await core.setConfig({ points: { perMessage: 10, messageCooldown: 0, cmdDar: true /* antigo: ignorado */, store: [{ id: 'grito', name: 'Grito', cost: 25, action: 'sound', sound: 'https://x.com/g.mp3', cooldown: 30 }] } });
  const ws = (await core.connect({ role: 'overlay', overlayId: 'o1' })).webSocket;
  await core.publish([chat('1', 'Ana', 'oi'), chat('2', 'Beto', 'oi'), chat('2', 'Beto', 'oi')]);
  await core.publish([chat('1', 'Ana', '!pontos')]);
  assert.match(replies.at(-1), /^@Ana tem 20 pontos \(1º lugar\)/); // empate com Beto: ordem alfabética
  // 0.10.1: o !dar foi removido: não responde e não mexe nos pontos
  const n0 = replies.length;
  await core.publish([chat('1', 'Ana', '!dar @beto 5')]);
  assert.equal(replies.length, n0);
  await core.publish([chat('2', 'Beto', 'mais pontos')]); // +10 para conseguir resgatar o Grito (25)
  await core.publish([chat('2', 'Beto', '!resgatar 1')]);
  const redeem = ws.messages('event').map((m) => m.e).find((e) => e.kind === 'redeem');
  assert.deepEqual([redeem.item, redeem.mode, redeem.sound], ['Grito', 'sound', 'https://x.com/g.mp3']);
  await core.publish([chat('1', 'Ana', '!resgatar grito')]);
  assert.match(replies.at(-1), /usado agora há pouco/);
  await core.publish([chat('1', 'Ana', '!top')]);
  assert.match(replies.at(-1), /^Top pontos: 1\. /);

  // unir: código pedido na Twitch, digitado no YouTube
  await core.publish([chat('UCbeto', 'Beto YT', 'olá', 'youtube')]);
  await core.publish([chat('2', 'Beto', '!unir')]);
  const code = /!unir (\d{4})/.exec(replies.at(-1))[1];
  await core.publish([chat('UCbeto', 'Beto YT', `!unir ${code}`, 'youtube')]); // resposta no YouTube está desligada
  await core.points.load();
  const beto = core.points.get('tw:2');
  assert.deepEqual(beto.links, ['yt:UCbeto']);
  assert.equal(core.points.get('yt:UCbeto').to, 'tw:2');
  const top = await core.topList();
  assert.equal(top.filter((r) => r.n.startsWith('Beto')).length, 1, 'contas unidas aparecem uma vez no ranking');
  assert.equal(top.find((r) => r.k === 'tw:2').p, 'both');
  // pontos novos no YouTube caem na conta unida
  const before = beto.pts;
  await core.publish([chat('UCbeto', 'Beto YT', 'mais uma', 'youtube')]);
  assert.equal(core.points.get('tw:2').pts, before + 10);
  assert.equal(core.points.unmerge('yt:UCbeto'), true);
  assert.equal(core.points.get('tw:2').links, undefined);
});

test('pontos: tempo assistindo só com live, gravação em lote e cópia no Firestore a cada 10 min', async () => {
  let t = Date.parse('2026-12-09T20:00:00Z');
  const store = new MemoryStore();
  const vs = makeViewersStore(store);
  let saves = 0;
  const deps = {
    now: () => t,
    twitchChatters: async () => [{ id: '77', name: 'Quieto' }],
    saveViewers: async (uid, rows) => { saves += 1; return vs.save(uid, rows); },
    loadViewers: (uid) => vs.load(uid),
  };
  const { core } = makeCore(deps);
  await core.rememberUid('u1');
  await core.publish([chat('1', 'Ana', 'oi')]);
  await core.tick(); // sem live: só grava
  assert.equal(core.points.get('tw:77'), null);
  await core.setLive({ manual: true });
  t += 60_000;
  await core.tick();
  assert.equal(core.points.get('tw:77').pts, 2);
  assert.equal(core.points.get('tw:1').pts, 1 + 2);
  assert.equal(saves, 1, 'primeira cópia');
  t += 60_000;
  await core.tick();
  assert.equal(saves, 1, 'antes de 10 min não copia');
  t += 10 * 60_000;
  await core.tick();
  assert.equal(saves, 2);
  assert.equal(core.points.get('tw:1').pts, 1 + 2 + 2, 'Ana falou há mais de 10 min: não ganha mais por tempo');
  const doc = await store.get(`ovl_viewers/u1_${(await import('../src/viewers-store.js')).shardOf('tw:77')}`);
  assert.ok(doc.tw_77);
  assert.equal(SHARDS, 10);

  // Durable Object novo (apagado) recupera da cópia
  const fresh = makeCore(deps);
  await fresh.core.rememberUid('u1');
  await fresh.core.points.load();
  assert.equal(fresh.core.points.get('tw:77').pts, 6);
});

// ------------------------------------------------------------------ rotas
function makeApp() {
  const platforms = fakePlatforms();
  const helix = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://id.twitch.tv/oauth2/token' && String(init.body).includes('client_credentials')) {
      return new Response(JSON.stringify({ access_token: 'app-token', expires_in: 5000 }), { status: 200 });
    }
    if (u.startsWith('https://api.twitch.tv/helix/eventsub') || u.startsWith('https://api.twitch.tv/helix/chat')) {
      helix.push({ url: u, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ data: [{ id: `sub-${helix.length}` }] }), { status: 202 });
    }
    return platforms.fetchFn(url, init);
  };
  const store = new MemoryStore();
  const CANAL = fakeNamespace();
  const app = createApp({ env: { ...ENV, CANAL }, store, storeKind: 'memory', fetchFn });
  return { app, store, CANAL, helix };
}

test('rotas: configurações, alertas da Twitch (EventSub), webhook de seguidor, controle da fila, pontos', async () => {
  resetAppTokenCache();
  const { app, store, helix } = makeApp();
  const login = await runOAuth(app, 'twitch');
  const token = login.data.token;
  const call = async (path, body, method = body === undefined ? 'GET' : 'POST') => (await app.fetch(apiRequest(path, { method, token, body }))).json();

  // configurações
  const s0 = await call('/api/settings');
  assert.equal(s0.settings.points.name, 'pontos');
  const saved = await call('/api/settings/goals', [{ id: 'gfol1', title: 'Seguidores', type: 'follow', target: 2 }]);
  assert.equal(saved.goals[0].id, 'gfol1');
  assert.equal((await call('/api/settings/nada', {})).error, 'not_found');
  assert.equal((await store.get(`ovl_config/${login.data.me.uid}`)).goals.length, 1);

  // alertas da Twitch precisam da permissão "alerts"
  assert.equal((await call('/api/alerts/twitch/enable', {})).error, 'need_permission');
  const tokenDoc = (await store.queryEq('ovl_tokens', 'provider', 'twitch', 5))[0];
  await store.commit([{ op: 'merge', path: `ovl_tokens/${tokenDoc.id}`, data: { scopes: ['user:read:chat', 'user:bot', 'channel:bot', 'user:write:chat', 'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'moderator:read:chatters'] } }]);
  const en = await call('/api/alerts/twitch/enable', {});
  assert.equal(en.ok, true);
  const types = helix.filter((h) => h.url.endsWith('/eventsub/subscriptions')).map((h) => h.body.type);
  assert.deepEqual(types, ALERT_SUBSCRIPTIONS.map((x) => x.type));
  const st = await call('/api/chat/status');
  assert.equal(st.chat.twitch.canAlerts, true);
  assert.equal(st.chat.twitch.alertsEnabled, true);

  // webhook: seguidor chega no painel e conta na meta
  const ticket = (await call('/api/realtime/ticket', {})).ticket;
  const dash = (await app.fetch(new Request(`${API}/ws?ticket=${ticket}`, { headers: { Upgrade: 'websocket', Origin: SITE } }))).webSocket;
  const secret = await eventsubSecret(ENV);
  const hook = (type, payload, id) => {
    const body = JSON.stringify(payload);
    const ts = new Date().toISOString();
    return new Request(`${API}/eventsub`, { method: 'POST', body, headers: {
      'Twitch-Eventsub-Message-Id': id, 'Twitch-Eventsub-Message-Timestamp': ts, 'Twitch-Eventsub-Message-Type': type,
      'Twitch-Eventsub-Message-Signature': `sha256=${createHmac('sha256', secret).update(id + ts + body).digest('hex')}`,
    } });
  };
  const follow = { subscription: { type: 'channel.follow', condition: { broadcaster_user_id: '1001' } }, event: { broadcaster_user_id: '1001', user_id: '55', user_name: 'Novo' } };
  assert.equal((await app.fetch(hook('notification', follow, 'f-1'))).status, 204);
  assert.equal((await app.fetch(hook('notification', follow, 'f-1'))).status, 204); // reenvio
  const evs = dash.messages('event').map((m) => m.e);
  assert.equal(evs.length, 1);
  assert.deepEqual([evs[0].kind, evs[0].user.name], ['follow', 'Novo']);
  assert.equal(dash.messages('goals').at(-1).goals[0].current, 1);
  // live da Twitch liga os pontos por tempo
  await app.fetch(hook('notification', { subscription: { type: 'stream.online', condition: { broadcaster_user_id: '1001' } }, event: { broadcaster_user_id: '1001' } }, 'on-1'));
  assert.equal((await call('/api/chat/status')).chat.live.twitch, true);

  // controle da fila de alertas
  assert.equal((await call('/api/alerts/control', { action: 'pause' })).paused, true);
  assert.equal(dash.messages('alertctl').at(-1).paused, true);
  await call('/api/alerts/control', { action: 'skip' });
  assert.ok(dash.messages('alertctl').at(-1).skip > 0);
  assert.equal((await call('/api/alerts/control', { action: 'boom' })).error, 'bad_action');

  // meta manual pelo painel e teste com valor
  assert.equal((await call('/api/goals/adjust', { id: 'gfol1', delta: 1 })).ok, true);
  assert.equal(dash.messages('celebrate').at(-1).id, 'gfol1');
  const te = await call('/api/test-event', { type: 'bits', value: 5000 });
  assert.equal(te.event.value, 5000);

  // pontos: ranking, ajuste, unir
  const top = await call('/api/points/top');
  assert.equal(top.rows[0].n, 'Novo');
  const adj = await call('/api/points/adjust', { key: 'tw:55', set: 999 });
  assert.equal(adj.pts, 999);
  assert.equal((await call('/api/points/adjust', { key: 'tw:nada', delta: 1 })).error, 'not_found');
  assert.equal((await call('/api/points/merge', { a: 'tw:55', b: 'tw:55' })).error, 'cannot_merge');

  // excluir a conta cancela todas as assinaturas do EventSub
  const r = await app.fetch(apiRequest('/api/account/delete', { method: 'POST', token, body: { confirm: 'EXCLUIR' } }));
  assert.equal(r.status, 200);
  assert.ok(helix.filter((h) => h.method === 'DELETE').length >= 8); // 0.10.7: a conferência automática também assinou
});

test('excluir conta apaga configurações e a cópia dos pontos', async () => {
  const { app, store } = makeApp();
  const login = await runOAuth(app, 'twitch');
  const uid = login.data.me.uid;
  const token = login.data.token;
  await app.fetch(apiRequest('/api/settings/points', { method: 'POST', token, body: { name: 'moedas' } }));
  await makeViewersStore(store).save(uid, [{ k: 'tw:1', p: 'twitch', id: '1', n: 'A', pts: 5, earned: 5 }]);
  assert.ok(await store.get(`ovl_config/${uid}`));
  const r = await app.fetch(apiRequest('/api/account/delete', { method: 'POST', token, body: { confirm: 'EXCLUIR' } }));
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(await store.get(`ovl_config/${uid}`), null);
  for (let n = 0; n < SHARDS; n += 1) assert.equal(await store.get(`ovl_viewers/${uid}_${n}`), null);
});
