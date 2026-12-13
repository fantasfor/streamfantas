/** Fase 2: esquema dos widgets, eventos, Twitch (EventSub), YouTube (cota), overlays, Durable Object e rotas. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sanitizeOverlay, sanitizeWidget, newWidget, safeImageUrl, MAX_WIDGETS, ACTIVE_TYPES } from '../../assets/js/widgets/schema.js';
import { fromTwitchChat, fromYouTube, testEvent, TEST_TYPES } from '../src/events.js';
import { verifyEventSub, eventsubSecret, resetAppTokenCache } from '../src/twitch.js';
import { nextDelay, quotaDay, COST } from '../src/youtube.js';
import { makeOverlays } from '../src/overlays.js';
import { makeVault } from '../src/crypto.js';
import { MemoryStore } from '../src/memory-store.js';
import { createApp } from '../src/worker.js';
import { ENV, SITE, API, apiRequest, fakePlatforms, runOAuth } from './helpers.js';
import { makeCore, fakeNamespace, FakePair } from './fakes.js';

// ------------------------------------------------------------------ esquema
test('esquema: widget é limpo (cores, números, fontes, url só https, tipo desconhecido recusado)', () => {
  const w = sanitizeWidget({
    id: 'abc1', type: 'text', name: 'x\ny', x: 99999, y: -99999, w: 'oi', h: 50,
    props: { text: 'Olá <b>', color: 'red', fontSize: 9999, font: 'Comic Sans', bold: 'true', align: 'justify', extra: 1 },
  });
  assert.equal(w.name, 'x y');
  assert.equal(w.x, 1900);
  assert.equal(w.props.text, 'Olá <b>'); // texto puro: quem desenha usa textContent
  assert.equal(w.props.color, '#ffffff');
  assert.equal(w.props.fontSize, 300);
  assert.equal(w.props.font, 'Cinzel');
  assert.equal(w.props.bold, true);
  assert.equal(w.props.align, 'center');
  assert.equal('extra' in w.props, false);
  assert.equal(sanitizeWidget({ id: 'abc2', type: 'nope' }), null);
  assert.equal(sanitizeWidget({ id: 'a', type: 'text' }), null);
  assert.equal(safeImageUrl('javascript:alert(1)'), '');
  assert.equal(safeImageUrl('http://x.com/a.png'), '');
  assert.equal(safeImageUrl('https://x.com/a.png'), 'https://x.com/a.png');
  // 0.8.0: + enquete, emotes, espectadores e as labels de eventos
  assert.deepEqual(ACTIVE_TYPES.sort(), ['alert', 'chat', 'clock', 'emotes', 'events', 'giveaway', 'goal', 'image', 'lastBits', 'lastFollow',
    'lastGift', 'lastMember', 'lastRaid', 'lastSub', 'lastSuperchat', 'minigame', 'points', 'poll', 'sessionCount', 'shape', 'text', 'ticker',
    'topSupporter', 'video', 'viewers', 'web']);
});

test('esquema: overlay limita widgets e remove ids repetidos', () => {
  const many = Array.from({ length: 60 }, (_, i) => newWidget('text', `t${String(i).padStart(3, '0')}`));
  many.push(many[0]);
  const o = sanitizeOverlay({ name: '', widgets: [many[0], ...many] });
  assert.equal(o.name, 'Overlay');
  assert.equal(o.widgets.length, MAX_WIDGETS - 1); // o primeiro repetido conta no limite e some
});

// ------------------------------------------------------------------ eventos
test('eventos: chat da Twitch com emotes e insígnias; YouTube com Super Chat e membro', () => {
  const tw = fromTwitchChat({
    message_id: 'm1', chatter_user_id: '5', chatter_user_name: 'Ana', color: '#FF0000',
    badges: [{ set_id: 'moderator' }, { set_id: 'founder' }, { set_id: 'xyz' }],
    message: { text: 'oi Kappa', fragments: [{ type: 'text', text: 'oi ' }, { type: 'emote', text: 'Kappa', emote: { id: '25' } }] },
  }, 1000);
  assert.equal(tw.id, 'tw-m1');
  assert.deepEqual(tw.user.badges, ['moderator', 'subscriber']);
  assert.equal(tw.parts[1].url, 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0');
  assert.equal(fromTwitchChat({ message_id: 'm2', color: 'red;x', message: { text: 'a' } }).user.color, '');

  const sc = fromYouTube({ id: 'y1', snippet: { type: 'superChatEvent', publishedAt: '2026-12-09T10:00:00Z', superChatDetails: { amountDisplayString: 'R$ 10,00', userComment: 'valeu' } }, authorDetails: { displayName: 'Beto', isChatSponsor: true } });
  assert.equal(sc.kind, 'superchat');
  assert.equal(sc.amount, 'R$ 10,00');
  assert.deepEqual(sc.user.badges, ['member']);
  assert.equal(fromYouTube({ id: 'y2', snippet: { type: 'pollEvent' } }), null);
  const del = fromYouTube({ id: 'y3', snippet: { type: 'messageDeletedEvent', messageDeletedDetails: { deletedMessageId: 'y1' } } });
  assert.equal(del.target, 'yt-y1');
  for (const t of TEST_TYPES) assert.equal(testEvent(t, 'twitch').test, true);
});

// ------------------------------------------------------------------ Twitch EventSub
test('EventSub: assinatura certa passa; errada, sem cabeçalho ou velha não', async () => {
  const secret = await eventsubSecret(ENV);
  assert.ok(secret.length >= 10 && secret.length <= 100);
  const now = Date.parse('2026-12-09T12:00:00Z');
  const sign = (id, ts, body) => `sha256=${createHmac('sha256', secret).update(id + ts + body).digest('hex')}`;
  const make = (ts, sig) => new Headers({ 'Twitch-Eventsub-Message-Id': 'msg1', 'Twitch-Eventsub-Message-Timestamp': ts, 'Twitch-Eventsub-Message-Signature': sig });
  const ts = new Date(now - 1000).toISOString();
  assert.deepEqual(await verifyEventSub(make(ts, sign('msg1', ts, '{}')), '{}', secret, now), { ok: true, id: 'msg1' });
  assert.equal((await verifyEventSub(make(ts, sign('msg1', ts, '{}')), '{"a":1}', secret, now)).ok, false);
  assert.equal((await verifyEventSub(new Headers(), '{}', secret, now)).ok, false);
  const old = new Date(now - 11 * 60_000).toISOString();
  assert.equal((await verifyEventSub(make(old, sign('msg1', old, '{}')), '{}', secret, now)).reason, 'old');
});

// ------------------------------------------------------------------ YouTube cota
test('YouTube: espera entre leituras e dia da cota no horário do Pacífico', () => {
  assert.equal(nextDelay({ pollingIntervalMillis: 2000, count: 10, used: 0, budget: 4000 }), 6000);
  assert.equal(nextDelay({ pollingIntervalMillis: 2000, count: 0, used: 0, budget: 4000 }), 10000);
  assert.equal(nextDelay({ pollingIntervalMillis: 15000, count: 0, used: 0, budget: 4000 }), 15000);
  assert.equal(nextDelay({ pollingIntervalMillis: 0, count: 10, used: 3300, budget: 4000 }), 20000);
  // 05:00 UTC do dia 10 ainda é dia 9 na Califórnia
  assert.equal(quotaDay(Date.parse('2026-12-10T05:00:00Z')), '2026-12-09');
  assert.equal(quotaDay(Date.parse('2026-12-10T09:00:00Z')), '2026-12-10');
});

// ------------------------------------------------------------------ overlays
test('overlays: criar, salvar limpo, conectar com a chave, trocar chave, dono diferente não vê', async () => {
  const store = new MemoryStore();
  const vault = makeVault(ENV.OVL_SECRET);
  const ov = makeOverlays({ store, vault });
  const o = await ov.create('u1', { name: 'Meu', template: 'starter' });
  assert.equal(o.widgets.length, 3);
  assert.match(o.key, /^[A-Za-z0-9_-]{20,}$/);
  const doc = await store.get(`ovl_overlays/${o.id}`);
  assert.equal(JSON.stringify(doc).includes(o.key), false, 'a chave não fica em texto puro no banco');

  const saved = await ov.save('u1', o.id, { name: 'Novo', widgets: [...o.widgets, { id: 'zz99', type: 'nope' }] });
  assert.equal(saved.widgets.length, 3);
  assert.equal((await ov.connect(o.id, o.key)).uid, 'u1');
  await assert.rejects(ov.connect(o.id, 'x'.repeat(22)), { code: 'bad_overlay_key' });
  await assert.rejects(ov.get('u2', o.id), { code: 'not_found' });

  const r = await ov.rotateKey('u1', o.id);
  assert.equal(r.keyVersion, 2);
  assert.notEqual(r.key, o.key);
  await assert.rejects(ov.connect(o.id, o.key), { code: 'bad_overlay_key' });
  assert.equal((await ov.connect(o.id, r.key)).keyVersion, 2);
  assert.deepEqual((await ov.list('u1')).map((x) => x.name), ['Novo']);
  await ov.deleteAll('u1');
  assert.deepEqual(await ov.list('u1'), []);
});

// ------------------------------------------------------------------ Durable Object
test('canal: conecta, manda histórico, publica sem repetir e derruba overlay com chave velha', async () => {
  const { ctx, core } = makeCore();
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  const ov1 = (await core.connect({ role: 'overlay', overlayId: 'o1', keyVersion: 1 })).webSocket;
  assert.equal(dash.messages('hello').length, 1);
  assert.equal(dash.messages('status').length, 1);
  assert.equal(ov1.messages('status').length, 0);

  const e = testEvent('chat', 'twitch');
  assert.equal(await core.publish([e, e]), 1);
  assert.equal(await core.publish([e]), 0);
  await core.publish([testEvent('raid')]);
  assert.equal(ov1.messages('event').length, 2);
  assert.equal(ctx.data.get('events').length, 1, 'só eventos (não chat) vão para o storage');

  const late = (await core.connect({ role: 'overlay', overlayId: 'o1', keyVersion: 2 })).webSocket;
  assert.equal(late.messages('history')[0].events.length, 2);
  await core.revoke('o1', 2);
  assert.equal(ov1.closed.code, 4001);
  assert.equal(late.closed, null);
  await core.revoke('o1', null);
  assert.equal(late.closed.code, 4001);
});

test('canal: YouTube lê o chat no alarme, gasta a cota e para no teto', async () => {
  let polls = 0;
  const fetchFn = async (url) => {
    const u = String(url);
    const ok = (d) => new Response(JSON.stringify(d), { status: 200 });
    if (u.includes('/liveBroadcasts')) return ok({ items: [{ snippet: { liveChatId: 'chat1', title: 'Live' } }] });
    if (u.includes('/liveChat/messages')) {
      polls += 1;
      return ok({ nextPageToken: `p${polls}`, pollingIntervalMillis: 3000, items: [
        { id: `a${polls}`, snippet: { type: 'textMessageEvent', textMessageDetails: { messageText: 'oi' } }, authorDetails: { displayName: 'X' } },
        { id: `s${polls}`, snippet: { type: 'superChatEvent', superChatDetails: { amountDisplayString: 'R$ 2' } }, authorDetails: {} },
      ] });
    }
    throw new Error(u);
  };
  let t = Date.parse('2026-12-09T15:00:00Z');
  const { ctx, core } = makeCore({ fetchFn, now: () => t, budget: COST.findLive + COST.poll * 2 });
  await core.connect({ role: 'dash' });
  assert.deepEqual(await core.ytStart('u1'), { ok: true, title: 'Live' });
  await core.alarm();
  assert.equal(core.chat.length, 1);
  assert.equal(ctx.data.get('events'), undefined, 'Super Chat antigo da primeira leitura não é repetido');
  assert.equal(ctx.data.get('yt').pageToken, 'p1');
  await core.alarm();
  assert.equal(ctx.data.get('events').length, 1);
  assert.equal(ctx.data.get('usage').units, 11);
  await core.alarm(); // passaria do teto: para sem chamar o YouTube
  assert.equal(polls, 2);
  assert.equal(ctx.data.get('yt').running, false);
  assert.equal(ctx.data.get('yt').reason, 'quota_budget');

  // sem ninguém conectado por 2 minutos: para sozinho
  const b = makeCore({ fetchFn, now: () => t, budget: 4000 });
  await b.core.ytStart('u1');
  t += 3 * 60_000;
  await b.core.alarm();
  assert.equal(b.ctx.data.get('yt').reason, 'idle');
});

// ------------------------------------------------------------------ rotas do Worker
function makeApp({ env = {}, storeKind = 'memory', extraFetch } = {}) {
  const platforms = fakePlatforms();
  const helix = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (extraFetch) {
      const r = await extraFetch(u, init);
      if (r) return r;
    }
    if (u === 'https://id.twitch.tv/oauth2/token' && String(init.body).includes('client_credentials')) {
      return new Response(JSON.stringify({ access_token: 'app-token', expires_in: 5000 }), { status: 200 });
    }
    // 0.10.5: insígnias globais e do canal (sub de 12 meses personalizada do canal)
    if (u.startsWith('https://api.twitch.tv/helix/chat/badges')) {
      helix.push({ url: u });
      const chan = u.includes('broadcaster_id=');
      const data = chan
        ? [{ set_id: 'subscriber', versions: [{ id: '12', image_url_2x: 'https://static-cdn.jtvnw.net/badges/v1/canal-12/2' }] }]
        : [{ set_id: 'subscriber', versions: [{ id: '12', image_url_2x: 'https://static-cdn.jtvnw.net/badges/v1/global-sub/2' }] }, { set_id: 'moderator', versions: [{ id: '1', image_url_2x: 'https://static-cdn.jtvnw.net/badges/v1/mod/2' }] }];
      return new Response(JSON.stringify({ data }), { status: 200 });
    }
    if (u.startsWith('https://api.twitch.tv/helix/eventsub') || u.startsWith('https://api.twitch.tv/helix/chat')) {
      helix.push({ url: u, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (u.includes('/chat/messages')) return new Response(JSON.stringify({ data: [{ is_sent: true }] }), { status: 200 });
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ data: [{ id: 'sub-1' }] }), { status: 202 });
    }
    return platforms.fetchFn(url, init);
  };
  const store = new MemoryStore();
  const CANAL = fakeNamespace();
  const app = createApp({ env: { ...ENV, CANAL, ...env }, store, storeKind, fetchFn });
  return { app, store, CANAL, helix, platforms };
}

async function devLogin(app, host = 'http://localhost:8787') {
  const r = await app.fetch(new Request(`${host}/api/auth/dev-login`, { method: 'POST', headers: { Origin: SITE } }));
  return { status: r.status, data: await r.json() };
}

test('dev-login: só com DEV_LOGIN=1, banco em memória e endereço local', async () => {
  assert.equal((await devLogin(makeApp().app)).status, 404);
  assert.equal((await devLogin(makeApp({ env: { DEV_LOGIN: '1' }, storeKind: 'firestore' }).app)).status, 404);
  assert.equal((await devLogin(makeApp({ env: { DEV_LOGIN: '1' } }).app, 'https://streamfantas-api.gdmbot-loja.workers.dev')).status, 404);
  const ok = await devLogin(makeApp({ env: { DEV_LOGIN: '1' } }).app, 'http://192.168.3.12:8787');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.me.accounts.twitch.name, 'Streamer de teste');
});

test('rotas: overlays + URL do OBS + WebSocket + Testar + Gerar nova chave', async () => {
  const { app, CANAL } = makeApp({ env: { DEV_LOGIN: '1' } });
  const { data: login } = await devLogin(app);
  const token = login.token;
  const call = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const r = await app.fetch(apiRequest(path, { method, body, token }));
    return { status: r.status, data: await r.json() };
  };

  const created = await call('/api/overlays', { name: 'Live', template: 'chat' });
  const o = created.data.overlay;
  assert.equal(o.widgets[0].type, 'chat');
  assert.equal((await call('/api/overlays')).data.overlays.length, 1);

  // OBS: chave no corpo (nunca na URL), devolve bilhete de 60 s
  const conn = await app.fetch(apiRequest('/api/overlay/connect', { method: 'POST', body: { id: o.id, key: o.key }, origin: 'https://fantasfor.github.io' }));
  const { ticket } = await conn.json();
  assert.equal(conn.status, 200);
  const wsReq = (t, origin = 'https://fantasfor.github.io') => new Request(`${API}/ws?ticket=${t}`, { headers: { Upgrade: 'websocket', Origin: origin } });
  const ws = await app.fetch(wsReq(ticket));
  assert.equal(ws.status, 101);
  const obs = ws.webSocket;
  assert.equal(obs.messages('hello')[0].role, 'overlay');
  assert.equal((await app.fetch(wsReq(ticket, 'https://malicioso.example'))).status, 403);
  assert.equal((await app.fetch(wsReq('bilhete-falso'))).status, 403);
  const bad = await app.fetch(apiRequest('/api/overlay/connect', { method: 'POST', body: { id: o.id, key: 'y'.repeat(22) } }));
  assert.equal(bad.status, 403);

  // salvar avisa o OBS (prévia ao vivo)
  await call(`/api/overlays/${o.id}/save`, { name: 'Live 2', widgets: o.widgets });
  assert.equal(obs.messages('overlay')[0].overlay.name, 'Live 2');

  // Testar: evento falso chega no OBS
  const t = await call('/api/test-event', { type: 'follow' });
  assert.equal(t.data.event.kind, 'follow');
  assert.equal(obs.messages('event').at(-1).e.kind, 'follow');

  // painel recebe bilhete próprio
  const dashTicket = (await call('/api/realtime/ticket', {})).data.ticket;
  assert.equal((await app.fetch(wsReq(dashTicket, SITE))).webSocket.messages('status').length, 1);

  // Gerar nova chave: OBS antigo cai na hora; URL antiga não conecta mais
  const rot = await call(`/api/overlays/${o.id}/rotate-key`, {});
  assert.equal(obs.closed.code, 4001);
  const old = await app.fetch(apiRequest('/api/overlay/connect', { method: 'POST', body: { id: o.id, key: o.key } }));
  assert.equal(old.status, 403);
  const fresh = await app.fetch(apiRequest('/api/overlay/connect', { method: 'POST', body: { id: o.id, key: rot.data.overlay.key } }));
  assert.equal(fresh.status, 200);

  // sem sessão: nada
  assert.equal((await app.fetch(apiRequest('/api/overlays'))).status, 401);
  assert.equal((await app.fetch(apiRequest('/api/test-event', { method: 'POST', body: {} }))).status, 401);

  // excluir conta apaga overlays e limpa o canal
  await call('/api/account/delete', { confirm: 'EXCLUIR' });
  const after = await app.fetch(apiRequest('/api/overlay/connect', { method: 'POST', body: { id: o.id, key: rot.data.overlay.key } }));
  assert.equal(after.status, 403);
  assert.ok(CANAL.cores.size >= 1);
});

test('chat da Twitch: permissão extra no vínculo, ativar (EventSub), webhook chega no canal, enviar', async () => {
  resetAppTokenCache();
  const ctx = makeApp();
  const { app, helix, CANAL } = ctx;
  // login comum: sem escopos de chat
  const login = await runOAuth(app, 'twitch');
  const token = login.data.token;
  const status1 = await (await app.fetch(apiRequest('/api/chat/status', { token }))).json();
  assert.equal(status1.chat.twitch.canRead, false);

  // pedir a permissão extra: o start leva perm=chat e a URL da Twitch inclui os escopos
  const verifier = 'v'.repeat(50);
  const { pkceChallenge } = await import('../src/crypto.js');
  const challenge = await pkceChallenge(verifier);
  const tk = await (await app.fetch(apiRequest('/api/auth/link-ticket', { method: 'POST', token, body: { provider: 'twitch', challenge } }))).json();
  const q = new URLSearchParams({ mode: 'link', challenge, return: `${SITE}/`, ticket: tk.ticket, perm: 'chat' });
  const start = await app.fetch(new Request(`${API}/auth/twitch/start?${q}`));
  const scope = new URL(start.headers.get('Location')).searchParams.get('scope');
  assert.equal(scope, 'user:read:chat user:bot channel:bot user:write:chat moderator:read:followers channel:read:subscriptions bits:read moderator:read:chatters'); // 0.10.7: o login já pede tudo; o vínculo repete sem duplicar
  // permissão inventada é ignorada
  const q2 = new URLSearchParams({ mode: 'link', challenge, return: `${SITE}/`, ticket: tk.ticket, perm: 'admin' });
  const s2 = await app.fetch(new Request(`${API}/auth/twitch/start?${q2}`));
  assert.equal(new URL(s2.headers.get('Location')).searchParams.get('scope'), 'user:read:chat user:bot channel:bot user:write:chat moderator:read:followers channel:read:subscriptions bits:read moderator:read:chatters');

  // simula a Twitch tendo devolvido os escopos de chat no vínculo
  const scopes = ['user:read:chat', 'user:bot', 'channel:bot', 'user:write:chat'];
  const tokenDoc = (await ctx.store.queryEq('ovl_tokens', 'provider', 'twitch', 5))[0];
  await ctx.store.commit([{ op: 'merge', path: `ovl_tokens/${tokenDoc.id}`, data: { scopes } }]);

  // um novo login comum (sem os escopos) não troca o token bom
  await runOAuth(app, 'twitch');
  assert.deepEqual((await ctx.store.get(`ovl_tokens/${tokenDoc.id}`)).scopes, scopes);

  // ativar exige https
  const httpOnly = await app.fetch(new Request('http://localhost:8787/api/chat/twitch/enable', { method: 'POST', headers: { Origin: SITE, Authorization: `Bearer ${token}` } }));
  assert.equal((await httpOnly.json()).error, 'needs_https');
  const en = await (await app.fetch(apiRequest('/api/chat/twitch/enable', { method: 'POST', token, body: {} }))).json();
  assert.equal(en.ok, true);
  const sub = helix.find((h) => h.url.endsWith('/eventsub/subscriptions'));
  assert.equal(sub.body.transport.callback, `${API}/eventsub`);
  assert.equal(sub.body.condition.broadcaster_user_id, '1001');

  // webhook: desafio, depois mensagem de chat chega no painel conectado
  const secret = await eventsubSecret(ENV);
  const hook = (type, payload, id = 'e1') => {
    const body = JSON.stringify(payload);
    const ts = new Date().toISOString();
    return new Request(`${API}/eventsub`, { method: 'POST', body, headers: {
      'Twitch-Eventsub-Message-Id': id, 'Twitch-Eventsub-Message-Timestamp': ts, 'Twitch-Eventsub-Message-Type': type,
      'Twitch-Eventsub-Message-Signature': `sha256=${createHmac('sha256', secret).update(id + ts + body).digest('hex')}`,
    } });
  };
  const ch = await app.fetch(hook('webhook_callback_verification', { challenge: 'abc123', subscription: { condition: { broadcaster_user_id: '1001' } } }));
  assert.equal(await ch.text(), 'abc123');

  const dashTicket = (await (await app.fetch(apiRequest('/api/realtime/ticket', { method: 'POST', token, body: {} }))).json()).ticket;
  const dash = (await app.fetch(new Request(`${API}/ws?ticket=${dashTicket}`, { headers: { Upgrade: 'websocket', Origin: SITE } }))).webSocket;
  const chatMsg = { subscription: { type: 'channel.chat.message', condition: { broadcaster_user_id: '1001' } }, event: { broadcaster_user_id: '1001', message_id: 'mm1', chatter_user_id: '7', chatter_user_name: 'Vic', badges: [], message: { text: 'olá', fragments: [{ type: 'text', text: 'olá' }] } } };
  assert.equal((await app.fetch(hook('notification', chatMsg, 'n1'))).status, 204);
  assert.equal((await app.fetch(hook('notification', chatMsg, 'n1'))).status, 204); // reenvio
  const evs = dash.messages('event');
  assert.equal(evs.length, 1);
  assert.equal(evs[0].e.parts[0].v, 'olá');
  assert.equal(evs[0].e.user.bi, undefined, 'sem insígnia, sem imagem');
  // 0.10.5: mensagem de sub de 12 meses e moderador: imagem do canal vale por cima da global
  const badged = { ...chatMsg, event: { ...chatMsg.event, message_id: 'mm2', badges: [{ set_id: 'moderator', id: '1', info: '' }, { set_id: 'subscriber', id: '12', info: '12' }, { set_id: 'inventada', id: '1' }] } };
  await app.fetch(hook('notification', badged, 'n1b'));
  await app.fetch(hook('notification', { ...badged, event: { ...badged.event, message_id: 'mm3' } }, 'n1c'));
  const bi = dash.messages('event').at(-1).e.user.bi;
  assert.deepEqual(bi, [{ s: 'moderator', u: 'https://static-cdn.jtvnw.net/badges/v1/mod/2' }, { s: 'subscriber', u: 'https://static-cdn.jtvnw.net/badges/v1/canal-12/2' }]);
  assert.deepEqual(dash.messages('event').at(-1).e.user.badges, ['moderator', 'subscriber'], 'os nomes continuam (permissões)');
  assert.equal(helix.filter((h) => h.url.includes('/chat/badges')).length, 2, 'busca uma vez só e guarda');
  // assinatura errada
  const forged = hook('notification', chatMsg, 'n2');
  const tampered = new Request(forged.url, { method: 'POST', headers: forged.headers, body: JSON.stringify({ ...chatMsg, x: 1 }) });
  assert.equal((await app.fetch(tampered)).status, 403);

  // enviar mensagem
  const sent = await (await app.fetch(apiRequest('/api/chat/send', { method: 'POST', token, body: { platform: 'twitch', text: 'oi chat' } }))).json();
  assert.equal(sent.ok, true);
  assert.equal(helix.find((h) => h.url.endsWith('/chat/messages')).body.message, 'oi chat');
  // YouTube sem permissão de envio
  const yt = await (await app.fetch(apiRequest('/api/chat/send', { method: 'POST', token, body: { platform: 'youtube', text: 'oi' } }))).json();
  assert.equal(yt.error, 'need_permission');

  // revogação pela Twitch desliga o chat...
  await app.fetch(hook('revocation', { subscription: { type: 'channel.chat.message', status: 'notification_failures_exceeded', condition: { broadcaster_user_id: '1001' } } }, 'r1'));
  const off = await ctx.store.get(`ovl_settings/${login.data.me.uid || (await ctx.store.queryEq('ovl_tokens', 'provider', 'twitch', 5))[0].uid}`);
  assert.equal(off.twitchChat.enabled, false);
  assert.equal(off.twitchChat.revoked, 'notification_failures_exceeded');
  // ...e 0.10.7: na próxima página aberta o servidor assina de novo sozinho
  const subsBefore = helix.filter((h) => h.url.endsWith('/eventsub/subscriptions') && h.body && h.body.type === 'channel.chat.message').length;
  const st = await (await app.fetch(apiRequest('/api/chat/status', { token }))).json();
  assert.equal(st.chat.twitch.enabled, true);
  assert.equal(st.chat.twitch.revoked, '');
  assert.equal(helix.filter((h) => h.url.endsWith('/eventsub/subscriptions') && h.body && h.body.type === 'channel.chat.message').length, subsBefore + 1);
  assert.ok(CANAL.cores.size >= 1);
});

test('sem Durable Object configurado: rotas de tempo real respondem 503, overlays continuam', async () => {
  const platforms = fakePlatforms();
  const app = createApp({ env: { ...ENV, DEV_LOGIN: '1' }, store: new MemoryStore(), storeKind: 'memory', fetchFn: platforms.fetchFn });
  const { data } = await devLogin(app);
  const r = await app.fetch(apiRequest('/api/test-event', { method: 'POST', token: data.token, body: {} }));
  assert.equal(r.status, 503);
  const o = await app.fetch(apiRequest('/api/overlays', { method: 'POST', token: data.token, body: {} }));
  assert.equal(o.status, 200);
  void FakePair;
});

test('0.10.7: chat e alertas da Twitch ligam sozinhos (sem botão), conferem a cada 10 min e pedem permissão só quando falta', async () => {
  resetAppTokenCache();
  let refuse = false;
  const ctx = makeApp({ extraFetch: (u, init) => (refuse && u.endsWith('/eventsub/subscriptions') && init.method === 'POST' ? new Response(JSON.stringify({ message: 'no auth' }), { status: 403 }) : null) });
  const { app, helix, store } = ctx;
  const login = await runOAuth(app, 'twitch');
  const token = login.data.token;
  const subs = () => helix.filter((h) => h.url.endsWith('/eventsub/subscriptions') && h.method === 'POST');
  // sem as permissões no token: não chama a Twitch e pede autorização
  let st = (await (await app.fetch(apiRequest('/api/chat/status', { token }))).json()).chat.twitch;
  assert.deepEqual([st.enabled, st.auto, subs().length], [false, 'need_permission', 0]);
  // com as permissões (o login novo já pede): a próxima página aberta liga o chat e os 8 avisos dos alertas
  const tokenDoc = (await store.queryEq('ovl_tokens', 'provider', 'twitch', 5))[0];
  await store.commit([{ op: 'merge', path: `ovl_tokens/${tokenDoc.id}`, data: { scopes: ['user:read:chat', 'user:bot', 'channel:bot', 'user:write:chat', 'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'moderator:read:chatters'] } }]);
  st = (await (await app.fetch(apiRequest('/api/chat/status', { token }))).json()).chat.twitch;
  assert.deepEqual([st.enabled, st.alertsEnabled, st.auto], [true, true, 'on']);
  assert.equal(subs().length, 9);
  assert.ok(subs().some((h) => h.body.type === 'channel.chat.message'));
  // abrir outra página ou o OBS logo depois: não chama a Twitch de novo (intervalo de 10 min)
  await app.fetch(apiRequest('/api/realtime/ticket', { method: 'POST', token, body: {} }));
  assert.equal(subs().length, 9);
  // passaram 10 min: confere de novo (assinar o que já existe não duplica na Twitch)
  const uid = (await store.get('ovl_accounts/twitch_1001')).uid;
  await store.commit([{ op: 'merge', path: `ovl_settings/${uid}`, data: { twitchAuto: { checkedAt: Date.now() - 11 * 60_000, state: 'on' } } }]);
  const ov = await (await app.fetch(apiRequest('/api/overlays', { method: 'POST', token, body: { name: 'OBS', template: 'chat' } }))).json();
  await app.fetch(apiRequest('/api/overlay/connect', { method: 'POST', body: { id: ov.overlay.id, key: ov.overlay.key } }));
  assert.equal(subs().length, 18, 'o OBS abrindo também confere');
  // a Twitch recusou (autorização retirada): aviso com botão para autorizar
  refuse = true;
  st = (await (await app.fetch(apiRequest('/api/chat/status?retry=1', { token }))).json()).chat.twitch;
  assert.equal(st.auto, 'need_permission');
});