/**
 * Rotas da Fase 2: tempo real (WebSocket), overlays do editor, multichat, webhook da Twitch e eventos de teste.
 *
 *   POST /api/realtime/ticket          (sessão)  bilhete de 60 s para abrir o WebSocket do painel
 *   GET  /ws?ticket=...                           WebSocket -> Durable Object do canal
 *   GET  /api/overlays                 (sessão)  lista
 *   POST /api/overlays                 (sessão)  cria { name, template: blank|chat|starter }
 *   GET  /api/overlays/{id}            (sessão)  overlay completo + chave da URL
 *   POST /api/overlays/{id}/save       (sessão)  { name, widgets } -> valida e avisa os OBS abertos (prévia ao vivo)
 *   POST /api/overlays/{id}/rotate-key (sessão)  nova chave; a URL antiga para na hora
 *   POST /api/overlays/{id}/delete     (sessão)
 *   POST /api/overlay/connect                    { id, key } (página do OBS) -> overlay + bilhete do WebSocket
 *   POST /api/test-event               (sessão)  { type, platform } -> evento falso para todos os conectados
 *   GET  /api/chat/status              (sessão)  o que está ligado e o que falta autorizar
 *   POST /api/chat/twitch/enable       (sessão)  cria a assinatura do chat no EventSub
 *   POST /api/chat/youtube/start|stop  (sessão)  liga/desliga a leitura do chat do YouTube
 *   POST /api/chat/send                (sessão)  { platform, text }
 *   POST /eventsub                               webhook da Twitch (assinatura HMAC conferida)
 *   POST /api/auth/dev-login                     SÓ no PC: entra como "Streamer de teste" (DEV_LOGIN=1 + banco em memória)
 *
 * Fase 3 (alertas, metas, pontos, moderação):
 *   GET  /api/settings                 (sessão)  { alerts, goals, points, moderation, presets }
 *   POST /api/settings/{parte}         (sessão)  grava uma parte (validada) e avisa o canal
 *   POST /api/alerts/twitch/enable     (sessão)  assina seguidor, subs, bits, raid e live no EventSub
 *   POST /api/alerts/control           (sessão)  { action: pause|resume|skip }
 *   POST /api/goals/adjust             (sessão)  { id, delta? | set? | reset? | celebrate? }
 *   POST /api/live                     (sessão)  { manual } liga/desliga "estou ao vivo" (pontos por tempo)
 *   GET  /api/points/top?q=            (sessão)  ranking
 *   GET  /api/points/ranking?metric=&period=&platform= (sessão)  0.11.1: aba Ranking
 *   POST /api/points/adjust|merge|unmerge (sessão)
 *   GET  /api/giveaway                 (sessão)  sorteio atual, jogo, histórico
 *   GET  /api/giveaway/history?id=     (sessão)  registro completo (semente, inscritos, comandos) para conferir
 *   POST /api/giveaway/action          (sessão)  { action: open|close|draw|cancel|reset|bots|remove|test-game|test-input, ... }
 * 0.7.0: POST /api/settings/commands (comandos e temporizadores) e POST /api/commands/test { text, platform, as }
 * 0.8.0: POST /api/simulate { type, platform, name, value, text, badge, real }   (simulador de eventos)
 *        GET /api/stats, POST /api/stats/reset { what }                         (labels e espectadores)
 *        GET /api/poll, POST /api/poll/action { action: start|end|clear, poll }   (enquete)
 *        GET /api/shop, POST /api/shop/action { action: decide|restock|clear-log } (loja: estoque e fila)
 *        GET /api/store/public?c=                                                 (vitrine pública, sem login)
 * 0.11.2: moderadores. Cabeçalho X-Sf-Channel: <uid do dono> = agir no canal do dono. Cada rota abaixo tem a
 *        permissão exigida em MOD_ROUTE_PERM; rota fora da lista = só o dono (403 para moderador).
 *        GET /api/mods, POST /api/mods/add|update|remove  (só o dono)   GET /api/mods/channels (onde sou moderador)
 */
import { AppError } from './accounts.js';
import { makeOverlays } from './overlays.js';
import { makeTokens, TokenError } from './tokens.js';
import { fromTwitchChat, fromTwitchNotification, testEvent, TEST_TYPES, badgeImages } from './events.js';
import { subscribeChat, subscribeAlerts, unsubscribe, sendChat, verifyEventSub, eventsubSecret, chatBadges, userByLogin } from './twitch.js';
import { makeMods, MOD_PERMS, channelHeader } from './mods.js';

// 0.10.5: imagens das insígnias por canal (globais + do canal), guardadas por 12 h na memória do Worker.
const BADGE_TTL = 12 * 3600_000;
const badgeCache = new Map();
// 0.5.9: canal da Twitch -> conta do StreamFantas, guardado por 5 minutos (cada mensagem do chat não lê mais o banco)
const twitchOwnerCache = new Map();
const OWNER_TTL = 5 * 60_000;
import { providerConfigured } from './oauth.js';
import { makeViewersStore } from './viewers-store.js';
import { sanitizeSettings, sanitizePart, SETTINGS_PARTS, ALERT_TYPES } from '../../assets/js/widgets/settings.js';
import { MEDIA_LIMITS, MEDIA_TYPES } from './media.js';
import { TTS_VOICE_ALL, resolveVoice } from '../../assets/js/tts.js';
import { TTS_EFFECTS } from '../../assets/js/voice-fx.js';

const WS_TICKET_SECONDS = 60;
export const TWITCH_READ_SCOPES = ['user:read:chat', 'user:bot', 'channel:bot'];
export const TWITCH_SEND_SCOPES = ['user:write:chat'];
export const TWITCH_ALERT_SCOPES = ['moderator:read:followers', 'channel:read:subscriptions', 'bits:read'];
export const TWITCH_CHATTERS_SCOPES = ['moderator:read:chatters'];
export const YOUTUBE_SEND_SCOPES = ['https://www.googleapis.com/auth/youtube.force-ssl'];

// 0.10.7: o chat e os alertas da Twitch ligam sozinhos; o servidor confere de novo a cada 10 min (quando o painel ou o OBS abre)
export const TWITCH_ENSURE_MS = 10 * 60_000;

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * 0.11.2: o que um moderador pode chamar, e com qual permissão. 'any' = qualquer permissão dada (só leitura
 * ou o tempo real do painel). Rotas fora daqui são só do dono.
 */
export const MOD_ROUTE_PERM = {
  'POST /api/realtime/ticket': 'any',
  'GET /api/chat/status': 'any',
  'GET /api/settings': 'any', // filtrada: só as partes das permissões dadas
  'GET /api/goals': 'any',
  'GET /api/points/top': 'any',
  'GET /api/points/ranking': 'any',
  'GET /api/giveaway': 'any',
  'GET /api/poll': 'any',
  'GET /api/shop': 'any',
  'GET /api/stats': 'any',
  'POST /api/chat/send': 'chat',
  'POST /api/alerts/control': 'alerts',
  'POST /api/test-event': 'alerts',
  'POST /api/simulate': 'alerts',
  'POST /api/goals/adjust': 'goals',
  'POST /api/points/adjust': 'points',
  'POST /api/points/merge': 'points',
  'POST /api/points/unmerge': 'points',
  'GET /api/giveaway/history': 'giveaway',
  'POST /api/giveaway/action': 'giveaway',
  'POST /api/commands/test': 'commands',
  'POST /api/settings/commands': 'commands',
  'POST /api/settings/moderation': 'moderation',
  'POST /api/poll/action': 'poll',
  'POST /api/shop/action': 'shop',
};
// partes das configurações que o moderador enxerga (as outras vão com os valores padrão)
const MOD_SETTINGS_PARTS = { points: 'any', goals: 'goals', commands: 'commands', moderation: 'moderation' };

export function makeRealtime({ env, store, storeKind, vault, accounts, fetchFn, now, sessionUid, rawSessionUid = sessionUid, readBody, json, allowedOrigins, waitUntil }) {
  /** Mapa { 'set/versão': url } das insígnias do canal (null se a Twitch não respondeu; tenta de novo em 10 min). */
  async function badgesOf(broadcasterId) {
    const hit = badgeCache.get(broadcasterId);
    if (hit && hit.exp > now()) return hit.map;
    let map = null;
    try { map = await chatBadges({ env, fetchFn, broadcasterId }); } catch (e) { map = null; }
    badgeCache.set(broadcasterId, { map, exp: now() + (map ? BADGE_TTL : 600_000) });
    if (badgeCache.size > 500) badgeCache.delete(badgeCache.keys().next().value);
    return map;
  }

  const overlays = makeOverlays({ store, vault, now });
  const tokens = makeTokens({ store, vault, env, fetchFn, now });
  const settingsPath = (uid) => `ovl_settings/${uid}`;
  const configPath = (uid) => `ovl_config/${uid}`;
  const viewers = makeViewersStore(store);
  const mods = makeMods({ store, accounts, now, lookupTwitch: (login) => userByLogin({ env, fetchFn, login }) }); // 0.11.2

  async function getConfig(uid) {
    return sanitizeSettings((await store.get(configPath(uid))) || {});
  }

  function canal(uid) {
    if (!env.CANAL) throw new AppError('realtime_not_configured', 503);
    return env.CANAL.get(env.CANAL.idFromName(uid));
  }

  async function callCanal(uid, path, body) {
    const res = await canal(uid).fetch(`https://canal${path}`, body === undefined
      ? { headers: { 'X-Ovl-Uid': uid } }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ovl-Uid': uid }, body: JSON.stringify(body) });
    return res.json().catch(() => ({}));
  }

  // canal pode não existir (ex.: testes sem Durable Object): avisos para o OBS são "melhor esforço"
  async function tryCanal(uid, path, body) {
    try { return await callCanal(uid, path, body); } catch (e) { return null; }
  }

  // -------------------------------------------------------------- arquivos (Fase 6)
  async function mediaToken(uid) {
    return vault.seal({ u: uid }, 'media');
  }

  function withUrl(f, token, origin) {
    return { ...f, url: `${origin}/m/${token}/${f.id}.${f.ext}` };
  }

  const MEDIA_HEADERS = {
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
    'Referrer-Policy': 'no-referrer',
  };

  async function serveMedia(request, token, id) {
    const cache = globalThis.caches && globalThis.caches.default;
    if (cache && request.method === 'GET') {
      const hit = await cache.match(request);
      if (hit) return hit;
    }
    const t = await vault.open(token, 'media');
    if (!t || !t.u) return new Response('not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    const res = await canal(t.u).fetch(`https://canal/media/get?id=${id}`, { headers: { 'X-Ovl-Uid': t.u } });
    if (!res.ok) return new Response('not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    const type = res.headers.get('Content-Type') || 'application/octet-stream';
    if (!Object.values(MEDIA_TYPES).includes(type)) return new Response('not found', { status: 404 });
    const bytes = await res.arrayBuffer();
    const out = new Response(request.method === 'HEAD' ? null : bytes, { headers: { 'Content-Type': type, 'Content-Length': String(bytes.byteLength), ...MEDIA_HEADERS } });
    if (cache && request.method === 'GET') {
      try { await cache.put(request, out.clone()); } catch (e) { /* cache é só um extra */ }
    }
    return out;
  }

  async function wsTicket(data) {
    return vault.seal(data, 'ws', WS_TICKET_SECONDS);
  }

  // -------------------------------------------------------------- overlays
  async function overlayRoute(request, uid, id, action) {
    if (!action && request.method === 'GET') return json({ ok: true, overlay: await overlays.get(uid, id) });
    if (request.method !== 'POST') throw new AppError('not_found', 404);
    if (action === 'save') {
      const saved = await overlays.save(uid, id, await readBody(request, 200_000));
      await tryCanal(uid, '/overlay', { overlay: saved });
      return json({ ok: true, overlay: saved });
    }
    if (action === 'rotate-key') {
      const o = await overlays.rotateKey(uid, id);
      await tryCanal(uid, '/revoke', { overlayId: id, keyVersion: o.keyVersion });
      return json({ ok: true, overlay: o });
    }
    if (action === 'delete') {
      await overlays.remove(uid, id);
      await tryCanal(uid, '/revoke', { overlayId: id, keyVersion: null });
      return json({ ok: true });
    }
    throw new AppError('not_found', 404);
  }

  // -------------------------------------------------------------- chat
  async function chatStatus(uid) {
    const me = await accounts.me(uid);
    const settings = (await store.get(settingsPath(uid))) || {};
    const tw = me.accounts.twitch;
    const yt = me.accounts.youtube;
    const live = (await tryCanal(uid, '/status')) || {};
    return {
      twitch: {
        linked: Boolean(tw),
        canRead: Boolean(tw) && await tokens.hasScopes(uid, 'twitch', TWITCH_READ_SCOPES),
        canSend: Boolean(tw) && await tokens.hasScopes(uid, 'twitch', TWITCH_SEND_SCOPES),
        enabled: Boolean(settings.twitchChat && settings.twitchChat.enabled),
        auto: (settings.twitchAuto && settings.twitchAuto.state) || '', // 0.10.7: on | need_permission | needs_https | error
        revoked: (settings.twitchChat && settings.twitchChat.revoked) || '',
        canAlerts: Boolean(tw) && await tokens.hasScopes(uid, 'twitch', [...TWITCH_READ_SCOPES, ...TWITCH_ALERT_SCOPES]),
        alertsEnabled: Boolean(settings.twitchAlerts && settings.twitchAlerts.enabled),
        alertsFailed: (settings.twitchAlerts && settings.twitchAlerts.failed) || [],
      },
      live: (live.status && live.status.live) || { twitch: false, manual: false, youtube: false },
      alertsPaused: Boolean(live.status && live.status.alerts && live.status.alerts.paused),
      youtube: {
        linked: Boolean(yt),
        hasChannel: Boolean(yt && yt.channelId),
        canSend: Boolean(yt) && await tokens.hasScopes(uid, 'youtube', YOUTUBE_SEND_SCOPES),
        ...((live.status && live.status.youtube) || { running: false }),
      },
      realtime: Boolean(env.CANAL),
    };
  }

  async function enableTwitch(uid, origin) {
    const me = await accounts.me(uid);
    if (!me.accounts.twitch) throw new AppError('not_linked', 400);
    if (!await tokens.hasScopes(uid, 'twitch', TWITCH_READ_SCOPES)) throw new AppError('need_permission', 400);
    if (!origin.startsWith('https://')) throw new AppError('needs_https', 400);
    const r = await subscribeChat({ env, fetchFn, broadcasterId: me.accounts.twitch.id, callback: `${origin}/eventsub` });
    if (!r.ok) {
      console.error('OVL_EVENTSUB', r.status, r.message);
      throw new AppError('twitch_subscribe_failed', 502);
    }
    const prev = ((await store.get(settingsPath(uid))) || {}).twitchChat || {};
    await store.commit([{ op: 'merge', path: settingsPath(uid), data: { twitchChat: { enabled: true, subId: r.id || prev.subId || '', enabledAt: new Date(now()), revoked: '' } } }]);
    return { ok: true };
  }

  async function enableTwitchAlerts(uid, origin) {
    const me = await accounts.me(uid);
    if (!me.accounts.twitch) throw new AppError('not_linked', 400);
    if (!await tokens.hasScopes(uid, 'twitch', TWITCH_ALERT_SCOPES)) throw new AppError('need_permission', 400);
    if (!origin.startsWith('https://')) throw new AppError('needs_https', 400);
    const r = await subscribeAlerts({ env, fetchFn, broadcasterId: me.accounts.twitch.id, callback: `${origin}/eventsub` });
    if (r.failed.length === 8) throw new AppError('twitch_subscribe_failed', 502);
    const prev = ((await store.get(settingsPath(uid))) || {}).twitchAlerts || {};
    const ids = [...new Set([...(prev.subIds || []), ...r.ids])].slice(0, 20);
    await store.commit([{ op: 'merge', path: settingsPath(uid), data: { twitchAlerts: { enabled: true, subIds: ids, failed: r.failed, enabledAt: new Date(now()) } } }]);
    return { ok: true, failed: r.failed };
  }

  /**
   * 0.10.7: deixa o chat (e os alertas, se tiver a permissão) da Twitch sempre assinados no EventSub, sem botão.
   * Roda quando o painel, a página do multichat ou o OBS abre, no máximo a cada 10 min (force = agora).
   * Assinar de novo o que já existe não duplica (a Twitch responde 409 = já está). Caiu (ex.: o servidor ficou
   * fora do ar e a Twitch desligou) = assina de novo. Sem permissão: não tenta; a página mostra o botão de autorizar.
   * Devolve { state: 'on' | 'need_permission' | 'not_linked' | 'needs_https' | 'error' | 'skipped' }.
   */
  async function ensureTwitch(uid, origin, force = false) {
    if (!providerConfigured(env, 'twitch')) return { state: 'skipped' };
    const s = (await store.get(settingsPath(uid))) || {};
    const auto = s.twitchAuto || {};
    // sem permissão / sem vínculo: confere de novo a cada vez (não chama a Twitch); ligado ou erro: espera o intervalo
    const waits = auto.state === 'on' || auto.state === 'error';
    if (!force && waits && now() - (Number(auto.checkedAt) || 0) < TWITCH_ENSURE_MS) return { state: auto.state };
    const me = await accounts.me(uid);
    let state = 'on';
    let failed = [];
    if (!me || !me.accounts.twitch) state = 'not_linked';
    else if (!await tokens.hasScopes(uid, 'twitch', TWITCH_READ_SCOPES)) state = 'need_permission';
    else if (!String(origin || '').startsWith('https://')) state = 'needs_https';
    else {
      const id = me.accounts.twitch.id;
      const callback = `${origin}/eventsub`;
      const chat = await subscribeChat({ env, fetchFn, broadcasterId: id, callback }).catch((e) => ({ ok: false, message: e && e.message }));
      const writes = {};
      if (chat.ok) writes.twitchChat = { enabled: true, subId: chat.id || (s.twitchChat || {}).subId || '', enabledAt: new Date(now()), revoked: '' };
      else {
        state = chat.status === 403 || chat.status === 401 ? 'need_permission' : 'error'; // a Twitch não aceitou a autorização
        console.error('OVL_EVENTSUB_AUTO', chat.status, chat.message);
      }
      if (await tokens.hasScopes(uid, 'twitch', TWITCH_ALERT_SCOPES)) {
        const r = await subscribeAlerts({ env, fetchFn, broadcasterId: id, callback }).catch(() => ({ ids: [], failed: ['all'] }));
        failed = r.failed;
        const prev = s.twitchAlerts || {};
        if (r.ids.length || !r.failed.length) writes.twitchAlerts = { enabled: true, subIds: [...new Set([...(prev.subIds || []), ...r.ids])].slice(0, 20), failed: r.failed, enabledAt: new Date(now()) };
      }
      if (Object.keys(writes).length) await store.commit([{ op: 'merge', path: settingsPath(uid), data: writes }]);
    }
    // 'error' tenta de novo em 1 min (e não a cada página aberta); o resto espera os 10 min
    const checkedAt = state === 'error' ? now() - TWITCH_ENSURE_MS + 60_000 : now();
    await store.commit([{ op: 'merge', path: settingsPath(uid), data: { twitchAuto: { checkedAt, state, failed } } }]);
    return { state, failed };
  }

  /** Roda ensureTwitch sem atrasar a resposta (em produção) e sem deixar um erro derrubar a rota. */
  function ensureTwitchSoon(uid, origin) {
    const p = ensureTwitch(uid, origin).catch((e) => console.error('OVL_TW_AUTO', e && e.message));
    if (waitUntil) { waitUntil(p); return Promise.resolve(); }
    return p;
  }

  async function unsubscribeAll(uid) {
    const s = (await store.get(settingsPath(uid))) || {};
    const ids = [(s.twitchChat || {}).subId, ...((s.twitchAlerts || {}).subIds || [])].filter(Boolean);
    for (const id of ids) await unsubscribe({ env, fetchFn, id });
  }

  async function saveSettings(uid, part, raw) {
    if (!SETTINGS_PARTS.includes(part)) throw new AppError('not_found', 404);
    const clean = sanitizePart(part, raw);
    if (part === 'goals') {
      // data final: o navegador manda endsAtTs no fuso do streamer
      for (const g of clean) if (!g.endsAt) g.endsAtTs = 0;
    }
    await store.commit([{ op: 'merge', path: configPath(uid), data: { [part]: clean, updatedAt: new Date(now()) } }]);
    const config = await getConfig(uid);
    await tryCanal(uid, '/config', { config });
    return { ok: true, [part]: clean };
  }

  async function sendMessage(uid, platform, text) {
    const clean = String(text || '').replace(/[\r\n]+/g, ' ').trim();
    if (!clean) throw new AppError('empty_message', 400);
    if (platform === 'twitch') {
      if (clean.length > 500) throw new AppError('message_too_long', 400);
      const me = await accounts.me(uid);
      if (!me.accounts.twitch) throw new AppError('not_linked', 400);
      if (!await tokens.hasScopes(uid, 'twitch', TWITCH_SEND_SCOPES)) throw new AppError('need_permission', 400);
      const token = await tokens.getAccess(uid, 'twitch');
      const r = await sendChat({ env, fetchFn, token, broadcasterId: me.accounts.twitch.id, text: clean });
      if (!r.ok) throw new AppError('send_failed', 502);
      return { ok: true };
    }
    if (platform === 'youtube') {
      if (clean.length > 200) throw new AppError('message_too_long', 400);
      if (!await tokens.hasScopes(uid, 'youtube', YOUTUBE_SEND_SCOPES)) throw new AppError('need_permission', 400);
      const r = await callCanal(uid, '/yt/send', { text: clean });
      if (!r.ok) throw new AppError(r.error || 'send_failed', 400);
      return { ok: true };
    }
    throw new AppError('bad_platform', 400);
  }

  // -------------------------------------------------------------- webhook da Twitch
  async function twitchOwner(id, fresh) {
    const hit = twitchOwnerCache.get(id);
    if (!fresh && hit && hit.exp > now()) return hit.mapping;
    const mapping = await store.get(`ovl_accounts/twitch_${id}`);
    if (mapping) twitchOwnerCache.set(id, { mapping, exp: now() + OWNER_TTL });
    else twitchOwnerCache.delete(id);
    if (twitchOwnerCache.size > 2000) twitchOwnerCache.delete(twitchOwnerCache.keys().next().value);
    return mapping;
  }
  async function eventsub(request) {
    const body = await request.text();
    if (body.length > 64_000) return new Response('too large', { status: 413 });
    const check = await verifyEventSub(request.headers, body, await eventsubSecret(env), now());
    if (!check.ok) return new Response('forbidden', { status: 403 });
    let msg;
    try { msg = JSON.parse(body); } catch (e) { return new Response('bad json', { status: 400 }); }
    const type = request.headers.get('Twitch-Eventsub-Message-Type');
    if (type === 'webhook_callback_verification') {
      return new Response(String(msg.challenge || ''), { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    const sub = msg.subscription || {};
    const broadcaster = (sub.condition && sub.condition.broadcaster_user_id) || (msg.event && msg.event.broadcaster_user_id);
    const mapping = broadcaster ? await twitchOwner(String(broadcaster).replace(/[^0-9]/g, ''), type === 'revocation') : null;
    if (!mapping) return new Response(null, { status: 204 });
    if (type === 'revocation') {
      if (sub.type === 'channel.chat.message') {
        await store.commit([{ op: 'merge', path: settingsPath(mapping.uid), data: { twitchChat: { enabled: false, subId: '', revoked: String(sub.status || 'revoked') }, twitchAuto: { checkedAt: 0 } } }]); // 0.10.7: assina de novo na próxima página/OBS aberto
      } else {
        const prev = ((await store.get(settingsPath(mapping.uid))) || {}).twitchAlerts || {};
        await store.commit([{ op: 'merge', path: settingsPath(mapping.uid), data: { twitchAlerts: { ...prev, enabled: false, subIds: (prev.subIds || []).filter((x) => x !== sub.id), revoked: String(sub.status || 'revoked') } } }]);
      }
      return new Response(null, { status: 204 });
    }
    if (type === 'notification' && msg.event) {
      // id = id da mensagem do EventSub: reenvios da Twitch são descartados no canal
      const e = sub.type === 'channel.chat.message'
        ? fromTwitchChat(msg.event, now())
        : fromTwitchNotification(sub.type, msg.event, check.id, now());
      // 0.10.5: imagens das insígnias (sub por meses do canal, moderador, VIP...)
      if (e && e.kind === 'chat' && (msg.event.badges || []).length) {
        const bi = badgeImages(await badgesOf(String(broadcaster)), msg.event.badges);
        if (bi.length) e.user.bi = bi;
      }
      if (e) await tryCanal(mapping.uid, '/event', { events: [e] });
    }
    return new Response(null, { status: 204 });
  }

  // -------------------------------------------------------------- limpeza (desvincular / excluir conta)
  async function onUnlink(uid, provider) {
    if (provider === 'twitch') {
      await unsubscribeAll(uid);
      await store.commit([{ op: 'merge', path: settingsPath(uid), data: { twitchChat: { enabled: false, subId: '', revoked: '' }, twitchAlerts: { enabled: false, subIds: [], failed: [] } } }]);
    } else {
      await tryCanal(uid, '/yt/stop', {});
    }
  }

  async function onDeleteAccount(uid) {
    await unsubscribeAll(uid);
    await overlays.deleteAll(uid);
    await store.commit([{ op: 'delete', path: settingsPath(uid) }, { op: 'delete', path: configPath(uid) }]);
    await viewers.deleteAll(uid);
    await mods.removeAll(uid); // 0.11.2
    await tryCanal(uid, '/clear', {});
  }

  // -------------------------------------------------------------- 0.11.2: moderadores
  /**
   * Em qual canal o pedido age. Sem o cabeçalho X-Sf-Channel (ou com o próprio uid): o próprio canal, tudo liberado.
   * Com o uid de outro canal: precisa ser moderador de lá E ter a permissão da rota (MOD_ROUTE_PERM); senão 403.
   */
  async function actingUid(request, key) {
    const me = await rawSessionUid(request);
    const ch = channelHeader(request);
    if (!ch || ch === me) return { uid: me, grant: null };
    const need = MOD_ROUTE_PERM[key];
    if (!need || ch === 'invalid') throw new AppError('forbidden', 403);
    const grant = await mods.grantFor(ch, me);
    const ok = grant && (need === 'any' ? MOD_PERMS.some((k) => grant[k]) : grant[need] === true);
    if (!ok) throw new AppError('forbidden', 403);
    return { uid: ch, grant };
  }

  /** Configurações vistas por um moderador: só as partes das permissões dele; o resto com os valores padrão. */
  function modSettings(settings, grant) {
    if (!grant) return settings;
    return Object.fromEntries(SETTINGS_PARTS.map((p) => {
      const need = MOD_SETTINGS_PARTS[p];
      const show = need === 'any' || (need && grant[need]);
      return [p, show ? settings[p] : sanitizePart(p, undefined)];
    }));
  }

  async function modsRoute(request, m, path) {
    if (path === '/api/mods/channels' && m === 'GET') {
      return json({ ok: true, channels: await mods.channelsOf(await rawSessionUid(request)) });
    }
    const r = /^\/api\/mods(?:\/(add|update|remove))?$/.exec(path);
    if (!r) return null;
    const uid = await sessionUid(request); // só o dono: moderador recebe 403 (não pode se dar permissões nem chamar outros)
    if (!r[1] && m === 'GET') return json({ ok: true, mods: await mods.list(uid), perms: MOD_PERMS });
    if (!r[1] || m !== 'POST') return null;
    const body = await readBody(request);
    if (r[1] === 'add') return json({ ok: true, mod: await mods.add(uid, { provider: String(body.provider || ''), login: String(body.login || '').slice(0, 120), perms: body.perms }) });
    if (r[1] === 'update') return json({ ok: true, mod: await mods.update(uid, String(body.id || ''), body.perms) });
    await mods.remove(uid, String(body.id || ''));
    return json({ ok: true });
  }

  // -------------------------------------------------------------- roteador
  async function handle(request, url, path) {
    const m = request.method;
    const modRes = await modsRoute(request, m, path);
    if (modRes) return modRes;

    if (path === '/eventsub' && m === 'POST') return eventsub(request);

    if (path === '/ws' && m === 'GET') {
      const origin = request.headers.get('Origin');
      if (origin && !allowedOrigins.includes(origin)) return new Response('origin', { status: 403 });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      const t = await vault.open(url.searchParams.get('ticket') || '', 'ws');
      if (!t || !t.uid) return new Response('ticket', { status: 403 });
      if (!env.CANAL) return new Response('realtime not configured', { status: 503 });
      const headers = new Headers(request.headers);
      headers.set('X-Ovl-Attach', JSON.stringify({ role: t.role, overlayId: t.overlayId || null, keyVersion: t.keyVersion || 0 }));
      headers.set('X-Ovl-Uid', t.uid);
      return canal(t.uid).fetch(new Request('https://canal/ws', { headers }));
    }

    if (path === '/api/overlay/connect' && m === 'POST') {
      const body = await readBody(request);
      const r = await overlays.connect(String(body.id || ''), String(body.key || ''));
      const ticket = await wsTicket({ uid: r.uid, role: 'overlay', overlayId: r.overlay.id, keyVersion: r.keyVersion });
      await ensureTwitchSoon(r.uid, url.origin); // 0.10.7: o OBS abriu: confere o chat e os alertas da Twitch
      return json({ ok: true, overlay: r.overlay, ticket, realtime: Boolean(env.CANAL) });
    }

    if (path === '/api/auth/dev-login' && m === 'POST') {
      if (env.DEV_LOGIN !== '1' || storeKind !== 'memory' || !LOCAL_HOST_RE.test(url.hostname)) throw new AppError('not_found', 404);
      // 0.11.2: ?as=mod entra como uma segunda pessoa, para testar moderadores no PC
      const profile = url.searchParams.get('as') === 'mod'
        ? { provider: 'twitch', id: '999000222', name: 'Moderador de teste', login: 'mod_de_teste', avatar: '', channelId: '999000222' }
        : { provider: 'twitch', id: '999000111', name: 'Streamer de teste', login: 'streamer_de_teste', avatar: '', channelId: '999000111' };
      const uid = await accounts.loginOrCreate(profile, { accessToken: 'dev', refreshToken: null, expiresAt: now() + 3600_000, scopes: [] });
      return json({ ok: true, mode: 'login', provider: 'twitch', token: await accounts.createSession(uid), me: await accounts.me(uid), dev: true });
    }

    // daqui para baixo: só com sessão
    // Fase 6: arquivos enviados do computador (guardados no Durable Object do canal; ver src/media.js)
    if (path === '/api/media/upload' && m === 'POST') {
      const uid = await sessionUid(request);
      // sem o tamanho informado não aceita (senão o arquivo inteiro seria lido antes de ser recusado)
      const lenHeader = request.headers.get('Content-Length');
      if (lenHeader === null || lenHeader === '') throw new AppError('length_required', 411);
      const size = Number(lenHeader);
      if (!Number.isFinite(size) || size > MEDIA_LIMITS.maxBytes) throw new AppError('file_too_big', 413);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > MEDIA_LIMITS.maxBytes) throw new AppError('file_too_big', 413);
      const res = await canal(uid).fetch(`https://canal/media/put?name=${encodeURIComponent(String(url.searchParams.get('name') || '').slice(0, 200))}`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Ovl-Uid': uid }, body: bytes,
      });
      const r = await res.json().catch(() => ({}));
      if (!r.ok) throw new AppError(r.error || 'upload_failed', 400);
      return json({ ok: true, file: withUrl(r.file, await mediaToken(uid), url.origin) });
    }
    if (path === '/api/media' && m === 'GET') {
      const uid = await sessionUid(request);
      const r = await callCanal(uid, '/media/list');
      const token = await mediaToken(uid);
      return json({ ok: true, files: (r.files || []).map((f) => withUrl(f, token, url.origin)), used: r.used || 0, limits: MEDIA_LIMITS });
    }
    if (path === '/api/media/delete' && m === 'POST') {
      const uid = await sessionUid(request);
      const body = await readBody(request);
      const r = await callCanal(uid, '/media/delete', { id: String(body.id || '') });
      if (!r.ok) throw new AppError(r.error || 'not_found', 404);
      return json({ ok: true });
    }
    const media = /^\/m\/([A-Za-z0-9_-]{20,400})\/([a-z0-9]{12})\.(png|jpg|gif|webp|mp3|ogg|wav|mp4|webm)$/.exec(path);
    if (media && (m === 'GET' || m === 'HEAD')) return serveMedia(request, media[1], media[2]);

    // 0.8.0: vitrine pública da loja (sem login). c = dono cifrado (como os arquivos enviados)
    if (path === '/api/store/public' && m === 'GET') {
      const t = await vault.open(String(url.searchParams.get('c') || '').slice(0, 400), 'shop').catch(() => null);
      if (!t || !t.u) throw new AppError('not_found', 404);
      const me = await accounts.me(t.u).catch(() => null);
      if (!me) throw new AppError('not_found', 404);
      const r = await callCanal(t.u, '/shop/public');
      return json({ ok: true, channel: me.name, items: r.items || [], unit: r.unit || 'pontos', look: r.look || null });
    }

    const ov = /^\/api\/overlays(?:\/([A-Za-z0-9_-]+)(?:\/(save|rotate-key|delete))?)?$/.exec(path);
    if (ov) {
      const uid = await sessionUid(request);
      if (!ov[1] && m === 'GET') return json({ ok: true, overlays: await overlays.list(uid) });
      if (!ov[1] && m === 'POST') {
        const body = await readBody(request);
        return json({ ok: true, overlay: await overlays.create(uid, { name: body.name, template: body.template, copyFrom: body.copyFrom ? String(body.copyFrom) : '' }) });
      }
      return overlayRoute(request, uid, ov[1], ov[2]);
    }

    const routes = {
      'POST /api/realtime/ticket': async (uid) => {
        await ensureTwitchSoon(uid, url.origin); // 0.10.7: abriu uma página do painel: confere o chat e os alertas da Twitch
        return json({ ok: true, ticket: await wsTicket({ uid, role: 'dash' }), realtime: Boolean(env.CANAL) });
      },
      'POST /api/test-event': async (uid) => {
        const body = await readBody(request);
        const value = Number(body.value);
        let e;
        if (body.type === 'tts') {
          // 0.10.0: TTS de teste (página TTS): o OBS fala o texto na voz escolhida
          const text = String(body.text || '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 300) || 'Teste de voz do StreamFantas';
          e = { ...testEvent('chat', body.platform, now()), kind: 'tts', text, voice: TTS_VOICE_ALL.includes(body.voice) ? resolveVoice(body.voice).id : '' };
          const rate = Math.round(Number(body.rate)); // 0.10.4: velocidade escolhida na página
          if (rate >= 50 && rate <= 200) e.rate = rate;
          if (TTS_EFFECTS.includes(body.effect)) e.effect = body.effect; // 0.10.4: efeito escolhido na página
          delete e.parts;
        } else {
          const type = TEST_TYPES.includes(body.type) ? body.type : 'chat';
          e = testEvent(type, body.platform, now(), Number.isFinite(value) && value > 0 ? Math.min(value, 1e8) : undefined);
        }
        const r = await callCanal(uid, '/event', { events: [e] });
        return json({ ok: true, event: e, sent: r.sent || 0 });
      },
      'GET /api/chat/status': async (uid) => {
        await ensureTwitch(uid, url.origin, url.searchParams.get('retry') === '1').catch((e) => console.error('OVL_TW_AUTO', e && e.message)); // 0.10.7
        return json({ ok: true, chat: await chatStatus(uid) });
      },
      'POST /api/chat/twitch/enable': async (uid) => {
        if (!providerConfigured(env, 'twitch')) throw new AppError('provider_not_configured', 503);
        return json(await enableTwitch(uid, url.origin));
      },
      'POST /api/chat/youtube/start': async (uid) => {
        const me = await accounts.me(uid);
        if (!me.accounts.youtube) throw new AppError('not_linked', 400);
        const r = await callCanal(uid, '/yt/start', { uid });
        if (!r.ok) throw new AppError(r.error || 'youtube_error', 400);
        return json({ ok: true, title: r.title });
      },
      'POST /api/chat/youtube/stop': async (uid) => {
        await callCanal(uid, '/yt/stop', {});
        return json({ ok: true });
      },
      'POST /api/chat/send': async (uid) => {
        const body = await readBody(request);
        return json(await sendMessage(uid, body.platform, body.text));
      },
      // ---- Fase 3
      'GET /api/settings': async (uid, grant) => json({ ok: true, settings: modSettings(await getConfig(uid), grant), alertTypes: ALERT_TYPES }),
      'POST /api/alerts/twitch/enable': async (uid) => {
        if (!providerConfigured(env, 'twitch')) throw new AppError('provider_not_configured', 503);
        return json(await enableTwitchAlerts(uid, url.origin));
      },
      'POST /api/alerts/control': async (uid) => {
        const body = await readBody(request);
        if (!['pause', 'resume', 'skip'].includes(body.action)) throw new AppError('bad_action', 400);
        return json(await callCanal(uid, '/alertctl', { action: body.action }));
      },
      'POST /api/goals/adjust': async (uid) => {
        const body = await readBody(request);
        const r = await callCanal(uid, '/goal', {
          id: String(body.id || ''),
          delta: body.delta === undefined ? undefined : Number(body.delta),
          set: body.set === undefined ? undefined : Number(body.set),
          reset: body.reset === true,
          celebrate: body.celebrate === true,
        });
        if (!r.ok) throw new AppError(r.error || 'not_found', 404);
        return json(r);
      },
      'GET /api/goals': async (uid) => json(await callCanal(uid, '/goals')),
      'POST /api/live': async (uid) => {
        const body = await readBody(request);
        return json(await callCanal(uid, '/live', { manual: body.manual === true }));
      },
      'GET /api/points/top': async (uid) => {
        const q = new URLSearchParams({ q: String(url.searchParams.get('q') || '').slice(0, 40), limit: String(Math.min(500, Number(url.searchParams.get('limit')) || 100)) });
        return json(await callCanal(uid, `/points/top?${q}`));
      },
      // 0.11.1: aba Ranking (pontos, mensagens, tempo assistido, subs, bits, Super Chats por período e plataforma)
      'GET /api/points/ranking': async (uid) => {
        const sp = url.searchParams;
        const q = new URLSearchParams({
          metric: String(sp.get('metric') || 'points').slice(0, 12), period: String(sp.get('period') || 'all').slice(0, 8),
          platform: String(sp.get('platform') || 'all').slice(0, 8), limit: String(Math.min(200, Number(sp.get('limit')) || 50)),
        });
        return json(await callCanal(uid, `/points/ranking?${q}`));
      },
      'POST /api/points/adjust': async (uid) => {
        const body = await readBody(request);
        const r = await callCanal(uid, '/points/adjust', { key: String(body.key || ''), delta: body.delta, set: body.set });
        if (!r.ok) throw new AppError(r.error || 'not_found', 404);
        return json(r);
      },
      // ---- Fase 4: sorteio e minigames
      'GET /api/giveaway': async (uid) => json(await callCanal(uid, '/gw')),
      'GET /api/giveaway/history': async (uid) => {
        const id = String(url.searchParams.get('id') || '').slice(0, 40);
        const r = await callCanal(uid, `/gw/history?${new URLSearchParams({ id })}`);
        if (!r.ok) throw new AppError('not_found', 404);
        return json(r);
      },
      'POST /api/giveaway/action': async (uid) => {
        const body = await readBody(request);
        const action = String(body.action || '');
        const allowed = ['open', 'close', 'draw', 'cancel', 'reset', 'bots', 'remove', 'test-game', 'test-input', 'confirm-test'];
        if (!allowed.includes(action)) throw new AppError('bad_action', 400);
        const r = await callCanal(uid, `/gw/${action}`, {
          opts: body.opts && typeof body.opts === 'object' ? body.opts : {},
          n: Number(body.n) || 0,
          k: String(body.k || '').slice(0, 80),
          mode: String(body.mode || '').slice(0, 20),
          bots: Number(body.bots) || 0,
          onlyGame: body.onlyGame === true,
          win: body.win === 'kills' ? 'kills' : 'survivor', // 0.7.0: arena de tiro no teste com bots
          time: Number(body.time) || 0,
        });
        if (!r.ok) throw new AppError(r.error || 'giveaway_error', 400);
        return json(r);
      },
      // ---- 0.7.0: aba Comandos (o que o bot responderia, sem mandar no chat)
      'POST /api/commands/test': async (uid) => {
        const body = await readBody(request);
        return json(await callCanal(uid, '/cmd/test', { text: String(body.text || '').slice(0, 300), platform: body.platform === 'youtube' ? 'youtube' : 'twitch', as: ['all', 'sub', 'mod'].includes(body.as) ? body.as : 'mod', name: String(body.name || '').slice(0, 40) }));
      },
      // ---- 0.8.0: simulador, labels, enquete e loja
      'POST /api/simulate': async (uid) => {
        const body = await readBody(request);
        const r = await callCanal(uid, '/sim', {
          type: String(body.type || '').slice(0, 20),
          platform: ['twitch', 'youtube'].includes(body.platform) ? body.platform : '',
          name: String(body.name || '').slice(0, 40),
          value: Number(body.value) > 0 ? Math.min(Number(body.value), 1e8) : undefined,
          text: String(body.text || '').slice(0, 300),
          badge: ['sub', 'mod'].includes(body.badge) ? body.badge : '',
          real: body.real !== false,
          twitch: body.twitch === undefined ? undefined : Number(body.twitch),
          youtube: body.youtube === undefined ? undefined : Number(body.youtube),
        });
        if (!r.ok) throw new AppError(r.error || 'bad_type', 400);
        return json(r);
      },
      'GET /api/stats': async (uid) => json(await callCanal(uid, '/stats')),
      'POST /api/stats/reset': async (uid) => {
        const body = await readBody(request);
        return json(await callCanal(uid, '/stats/reset', { what: String(body.what || 'session') }));
      },
      'GET /api/poll': async (uid) => json(await callCanal(uid, '/poll')),
      'POST /api/poll/action': async (uid) => {
        const body = await readBody(request);
        const action = String(body.action || '');
        if (!['start', 'end', 'clear'].includes(action)) throw new AppError('bad_action', 400);
        const r = await callCanal(uid, `/poll/${action}`, { poll: body.poll && typeof body.poll === 'object' ? body.poll : {} });
        if (!r.ok) throw new AppError(r.error || 'poll_error', 400);
        return json(r);
      },
      'GET /api/shop': async (uid) => {
        const r = await callCanal(uid, '/shop');
        return json({ ...r, publicUrl: `?c=${encodeURIComponent(await vault.seal({ u: uid }, 'shop'))}` });
      },
      'POST /api/shop/action': async (uid) => {
        const body = await readBody(request);
        const action = String(body.action || '');
        if (!['decide', 'restock', 'clear-log'].includes(action)) throw new AppError('bad_action', 400);
        const r = await callCanal(uid, `/shop/${action}`, { id: String(body.id || '').slice(0, 40), itemId: String(body.itemId || '').slice(0, 40), approve: body.approve === true });
        if (!r.ok) throw new AppError(r.error || 'not_found', 400);
        return json(r);
      },
      'POST /api/points/merge': async (uid) => {
        const body = await readBody(request);
        const r = await callCanal(uid, '/points/merge', { a: String(body.a || ''), b: String(body.b || '') });
        if (!r.ok) throw new AppError('cannot_merge', 400);
        return json(r);
      },
      'POST /api/points/unmerge': async (uid) => {
        const body = await readBody(request);
        const r = await callCanal(uid, '/points/unmerge', { key: String(body.key || '') });
        if (!r.ok) throw new AppError('cannot_unmerge', 400);
        return json(r);
      },
    };
    const sp = /^\/api\/settings\/(alerts|goals|points|moderation|presets|commands|tts)$/.exec(path);
    if (sp && m === 'POST') {
      const { uid } = await actingUid(request, `POST ${path}`); // 0.11.2: comandos e moderação também para moderadores
      return json(await saveSettings(uid, sp[1], await readBody(request, 300_000))); // perfis de alerta deixam maior
    }
    const route = routes[`${m} ${path}`];
    if (!route) return null;
    const { uid, grant } = await actingUid(request, `${m} ${path}`);
    try {
      return await route(uid, grant);
    } catch (e) {
      if (e instanceof TokenError) throw new AppError(e.code, 400);
      throw e;
    }
  }

  return { handle, onUnlink, onDeleteAccount, overlays, tokens };
}
