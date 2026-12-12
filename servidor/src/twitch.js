/**
 * Twitch: chat por EventSub (webhook) e envio de mensagens pela Helix. Sem IRC (ver ARQUITETURA.md).
 *
 * Escopos pedidos ao streamer quando ele clica em "Ativar chat da Twitch" (PROVIDERS.twitch.perms.chat):
 *   user:read:chat + user:bot + channel:bot -> o Worker (token de app) recebe o chat por webhook
 *   user:write:chat                         -> enviar mensagem pelo painel, em nome do streamer
 */
import { bytesToB64url, timingSafeEqual } from './crypto.js';

const HELIX = 'https://api.twitch.tv/helix';
const cfg = (env, key) => String(env[key] || '').trim();
const encoder = new TextEncoder();

let appTokenCache = null;

/** Token de app (client credentials): usado para criar as assinaturas do EventSub. */
export async function appToken(env, fetchFn, now = Date.now()) {
  const id = cfg(env, 'TWITCH_CLIENT_ID');
  if (appTokenCache && appTokenCache.id === id && appTokenCache.exp - 300_000 > now) return appTokenCache.token;
  const res = await fetchFn('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: cfg(env, 'TWITCH_CLIENT_SECRET'), grant_type: 'client_credentials' }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Twitch app token ${res.status}`);
  appTokenCache = { id, token: data.access_token, exp: now + (Number(data.expires_in) || 3600) * 1000 };
  return data.access_token;
}

export function resetAppTokenCache() {
  appTokenCache = null;
}

/** Segredo das assinaturas do EventSub: derivado do OVL_SECRET (10 a 100 caracteres, exigência da Twitch). */
export async function eventsubSecret(env) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(env.OVL_SECRET || '').trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode('ovl:eventsub')));
  return bytesToB64url(sig).slice(0, 40);
}

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Confere uma mensagem do EventSub: assinatura HMAC-SHA256 de (id + timestamp + corpo) e idade < 10 minutos.
 * Devolve { ok, reason }.
 */
export async function verifyEventSub(headers, body, secret, now = Date.now()) {
  const id = headers.get('Twitch-Eventsub-Message-Id') || '';
  const ts = headers.get('Twitch-Eventsub-Message-Timestamp') || '';
  const sig = headers.get('Twitch-Eventsub-Message-Signature') || '';
  if (!id || !ts || !sig) return { ok: false, reason: 'headers' };
  const expected = `sha256=${await hmacHex(secret, id + ts + body)}`;
  if (!timingSafeEqual(expected, sig)) return { ok: false, reason: 'signature' };
  const age = now - Date.parse(ts);
  if (!(age < 10 * 60_000) || age < -60_000) return { ok: false, reason: 'old' };
  return { ok: true, id };
}

/** Cria uma assinatura do EventSub por webhook (token de app). 409 = já existe (conta como ok). */
export async function subscribe({ env, fetchFn, type, version, condition, callback }) {
  const token = await appToken(env, fetchFn);
  const res = await fetchFn(`${HELIX}/eventsub/subscriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, version, condition, transport: { method: 'webhook', callback, secret: await eventsubSecret(env) } }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409) return { ok: true, already: true };
  if (!res.ok) return { ok: false, status: res.status, message: String(data.message || '') };
  return { ok: true, id: data.data && data.data[0] && data.data[0].id };
}

/** Cria a assinatura do chat do canal (o próprio streamer lendo o próprio chat). */
export async function subscribeChat({ env, fetchFn, broadcasterId, callback }) {
  return subscribe({ env, fetchFn, type: 'channel.chat.message', version: '1', condition: { broadcaster_user_id: broadcasterId, user_id: broadcasterId }, callback });
}

/**
 * Avisos para os alertas, metas e pontos (Fase 3). Escopos: PROVIDERS.twitch.perms.alerts.
 * raid e stream.online/offline não pedem escopo.
 */
export const ALERT_SUBSCRIPTIONS = [
  { type: 'channel.follow', version: '2', cond: (id) => ({ broadcaster_user_id: id, moderator_user_id: id }) },
  { type: 'channel.subscribe', version: '1', cond: (id) => ({ broadcaster_user_id: id }) },
  { type: 'channel.subscription.message', version: '1', cond: (id) => ({ broadcaster_user_id: id }) },
  { type: 'channel.subscription.gift', version: '1', cond: (id) => ({ broadcaster_user_id: id }) },
  { type: 'channel.cheer', version: '1', cond: (id) => ({ broadcaster_user_id: id }) },
  { type: 'channel.raid', version: '1', cond: (id) => ({ to_broadcaster_user_id: id }) },
  { type: 'stream.online', version: '1', cond: (id) => ({ broadcaster_user_id: id }) },
  { type: 'stream.offline', version: '1', cond: (id) => ({ broadcaster_user_id: id }) },
];

/** Assina todos os avisos dos alertas. Devolve { ok, ids, failed: [tipos] }. */
export async function subscribeAlerts({ env, fetchFn, broadcasterId, callback }) {
  const ids = [];
  const failed = [];
  for (const s of ALERT_SUBSCRIPTIONS) {
    const r = await subscribe({ env, fetchFn, type: s.type, version: s.version, condition: s.cond(broadcasterId), callback });
    if (r.ok) { if (r.id) ids.push(r.id); } else {
      failed.push(s.type);
      console.error('OVL_EVENTSUB_ALERT', s.type, r.status, r.message);
    }
  }
  return { ok: failed.length === 0, ids, failed };
}

/** Quem está no chat agora (para os pontos por tempo assistindo). Escopo moderator:read:chatters. Até 2000. */
export async function getChatters({ env, fetchFn, token, broadcasterId }) {
  const out = [];
  let after = '';
  for (let page = 0; page < 2; page += 1) {
    const q = new URLSearchParams({ broadcaster_id: broadcasterId, moderator_id: broadcasterId, first: '1000' });
    if (after) q.set('after', after);
    const res = await fetchFn(`${HELIX}/chat/chatters?${q}`, { headers: { Authorization: `Bearer ${token}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID') } });
    if (!res.ok) break;
    const data = await res.json().catch(() => ({}));
    for (const c of data.data || []) out.push({ id: String(c.user_id), name: String(c.user_name || c.user_login || '') });
    after = data.pagination && data.pagination.cursor;
    if (!after) break;
  }
  return out;
}

export async function unsubscribe({ env, fetchFn, id }) {
  if (!id) return;
  const token = await appToken(env, fetchFn);
  await fetchFn(`${HELIX}/eventsub/subscriptions?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID') },
  }).catch(() => {});
}

/** Envia uma mensagem no chat do canal, como o próprio streamer (escopo user:write:chat). */
export async function sendChat({ env, fetchFn, token, broadcasterId, text }) {
  const res = await fetchFn(`${HELIX}/chat/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcaster_id: broadcasterId, sender_id: broadcasterId, message: text }),
  });
  const data = await res.json().catch(() => ({}));
  const r = data.data && data.data[0];
  if (!res.ok || !r || !r.is_sent) return { ok: false, status: res.status, reason: (r && r.drop_reason && r.drop_reason.message) || data.message || '' };
  return { ok: true };
}

// ------------------------------------------------------------------ 0.7.0: comandos prontos (aba Comandos)
// Leituras públicas da Helix com o token de app (sem permissão nova do streamer).
async function helixGet({ env, fetchFn, token, path }) {
  const res = await fetchFn(`${HELIX}/${path}`, { headers: { Authorization: `Bearer ${token || await appToken(env, fetchFn)}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID') } });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

/**
 * 0.10.5: imagens das insígnias do chat: as globais (moderador, VIP, prime...) e as do canal (sub por meses, bits),
 * que valem por cima das globais. -> { 'set/versão': url } ou null se a Twitch não respondeu.
 */
export async function chatBadges({ env, fetchFn, broadcasterId }) {
  const [glob, chan] = await Promise.all([
    helixGet({ env, fetchFn, path: 'chat/badges/global' }),
    helixGet({ env, fetchFn, path: `chat/badges?${new URLSearchParams({ broadcaster_id: broadcasterId })}` }),
  ]);
  if (!glob && !chan) return null;
  const map = {};
  for (const data of [glob, chan]) {
    for (const set of (data && data.data) || []) {
      for (const v of set.versions || []) {
        const url = String(v.image_url_2x || v.image_url_1x || '');
        if (url.startsWith('https://static-cdn.jtvnw.net/')) map[`${set.set_id}/${v.id}`] = url;
      }
    }
  }
  return map;
}

/** Live no ar agora: hora de início (ISO) ou '' se está offline. null = não deu para saber. */
export async function streamStartedAt({ env, fetchFn, broadcasterId }) {
  const data = await helixGet({ env, fetchFn, path: `streams?${new URLSearchParams({ user_id: broadcasterId })}` });
  if (!data) return null;
  const s = (data.data || [])[0];
  return s ? String(s.started_at || '') : '';
}

/** 0.8.0: espectadores agora (0 = offline). null = não deu para saber. */
export async function streamViewers({ env, fetchFn, broadcasterId }) {
  const data = await helixGet({ env, fetchFn, path: `streams?${new URLSearchParams({ user_id: broadcasterId })}` });
  if (!data) return null;
  const s = (data.data || [])[0];
  return s ? Number(s.viewer_count) || 0 : 0;
}

/** Título e categoria de um canal. */
export async function channelInfo({ env, fetchFn, broadcasterId }) {
  const data = await helixGet({ env, fetchFn, path: `channels?${new URLSearchParams({ broadcaster_id: broadcasterId })}` });
  const c = data && (data.data || [])[0];
  return c ? { title: String(c.title || ''), game: String(c.game_name || ''), name: String(c.broadcaster_name || ''), login: String(c.broadcaster_login || '') } : null;
}

/** Usuário pelo login ("fantasfor"): id, nome e data de criação da conta. */
export async function userByLogin({ env, fetchFn, login }) {
  const clean = String(login || '').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '').slice(0, 25);
  if (!clean) return null;
  const data = await helixGet({ env, fetchFn, path: `users?${new URLSearchParams({ login: clean })}` });
  const u = data && (data.data || [])[0];
  return u ? { id: String(u.id), login: String(u.login || clean), name: String(u.display_name || u.login || clean), createdAt: String(u.created_at || '') } : null;
}

/** Desde quando segue o canal (ISO), '' se não segue, null se não deu para conferir. Escopo moderator:read:followers. */
export async function followedAt({ env, fetchFn, token, broadcasterId, userId }) {
  const data = await helixGet({ env, fetchFn, token, path: `channels/followers?${new URLSearchParams({ broadcaster_id: broadcasterId, user_id: userId })}` });
  if (!data) return null;
  const f = (data.data || [])[0];
  return f ? String(f.followed_at || '') : '';
}

/** Fase 4 (sorteio "só seguidores"): true/false, ou null se não deu para conferir. Escopo moderator:read:followers. */
export async function isFollower({ env, fetchFn, token, broadcasterId, userId }) {
  const q = new URLSearchParams({ broadcaster_id: broadcasterId, user_id: userId });
  const res = await fetchFn(`${HELIX}/channels/followers?${q}`, { headers: { Authorization: `Bearer ${token}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID') } });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data) return null;
  return Array.isArray(data.data) && data.data.length > 0;
}
