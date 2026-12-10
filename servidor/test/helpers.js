/** Plataformas falsas (Twitch e Google) e um "navegador" mínimo para testar o login de ponta a ponta. */
import assert from 'node:assert/strict';
import { createApp } from '../src/worker.js';
import { MemoryStore } from '../src/memory-store.js';
import { pkceChallenge, randomToken, bytesToB64url } from '../src/crypto.js';

export const SITE = 'http://localhost:8800';
export const API = 'https://api.test';

export const ENV = {
  OVL_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-123456',
  TWITCH_CLIENT_ID: 'tw-id',
  TWITCH_CLIENT_SECRET: 'tw-secret',
  GOOGLE_CLIENT_ID: 'g-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'g-secret',
  ALLOWED_ORIGINS: 'https://fantasfor.github.io,http://localhost:8800',
  SITE_URL: 'https://fantasfor.github.io/fantasfor-overlay/',
};

const enc = (obj) => bytesToB64url(new TextEncoder().encode(JSON.stringify(obj)));

/** Twitch e Google de mentira. `who` diz quem está "logado" em cada plataforma. */
export function fakePlatforms() {
  const who = {
    twitch: { id: '1001', login: 'fantasfor', display_name: 'Fantasfor', profile_image_url: 'https://static-cdn.jtvnw.net/a.png' },
    google: { sub: 'g-2002', name: 'Fantasfor G', channel: { id: 'UC123', title: 'GDM Fantasfor', customUrl: '@gdmfantasfor' } },
  };
  const calls = [];
  const res = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  async function fetchFn(url, init = {}) {
    const u = String(url);
    const body = init.body ? new URLSearchParams(init.body) : null;
    calls.push({ url: u, method: init.method || 'GET', body, headers: init.headers || {} });
    if (u === 'https://id.twitch.tv/oauth2/token') {
      if (body.get('client_secret') !== 'tw-secret' || !body.get('code')) return res(400, { message: 'bad' });
      return res(200, { access_token: `tw-at-${who.twitch.id}`, refresh_token: `tw-rt-${who.twitch.id}`, expires_in: 14000, scope: [] });
    }
    if (u === 'https://api.twitch.tv/helix/users') return res(200, { data: [who.twitch] });
    if (u === 'https://oauth2.googleapis.com/token') {
      if (body.get('client_secret') !== 'g-secret' || !body.get('code_verifier')) return res(400, { error: 'invalid_grant' });
      const idToken = `${enc({ alg: 'RS256' })}.${enc({
        iss: 'https://accounts.google.com', aud: ENV.GOOGLE_CLIENT_ID, sub: who.google.sub, name: who.google.name,
        exp: Math.floor(Date.now() / 1000) + 3600,
      })}.assinatura`;
      return res(200, { access_token: `g-at-${who.google.sub}`, refresh_token: `g-rt-${who.google.sub}`, expires_in: 3599, scope: 'openid https://www.googleapis.com/auth/youtube.readonly', id_token: idToken });
    }
    if (u.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
      const c = who.google.channel;
      return res(200, { items: c ? [{ id: c.id, snippet: { title: c.title, customUrl: c.customUrl, thumbnails: { default: { url: 'https://yt3.ggpht.com/x.jpg' } } } }] : [] });
    }
    if (u.endsWith('/revoke')) return res(200, {});
    throw new Error(`fetch inesperado: ${u}`);
  }
  return { who, calls, fetchFn };
}

export function makeTestApp(overrides = {}) {
  const platforms = fakePlatforms();
  const store = new MemoryStore();
  const app = createApp({ env: { ...ENV, ...(overrides.env || {}) }, store, fetchFn: platforms.fetchFn, now: overrides.now });
  return { app, store, platforms };
}

export function apiRequest(path, { method = 'GET', body, token, origin = SITE } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
}

export const hashParams = (location) => new URLSearchParams(new URL(location).hash.split('?')[1] || '');

/** Faz o caminho inteiro: start -> plataforma -> callback -> exchange. */
export async function runOAuth(app, provider, { mode = 'login', token, ticketFor, returnTo = `${SITE}/`, tamper } = {}) {
  const verifier = randomToken(48);
  const challenge = await pkceChallenge(verifier);
  let ticket;
  if (mode === 'link') {
    const r = await app.fetch(apiRequest('/api/auth/link-ticket', { method: 'POST', token, body: { provider: ticketFor || provider, challenge } }));
    ticket = (await r.json()).ticket;
  }
  const q = new URLSearchParams({ mode, challenge, return: returnTo });
  if (ticket) q.set('ticket', ticket);
  const start = await app.fetch(new Request(`${API}/auth/${provider}/start?${q}`));
  assert.equal(start.status, 302);
  const startLoc = start.headers.get('Location');
  if (!startLoc.startsWith('https://')) return { start, startLoc };
  const state = new URL(startLoc).searchParams.get('state');
  const cookie = (start.headers.get('Set-Cookie') || '').split(';')[0];
  const cbState = tamper === 'state' ? 'outro-state' : state;
  const cb = await app.fetch(new Request(`${API}/auth/${provider}/callback?code=abc&state=${cbState}`, {
    headers: tamper === 'cookie' ? {} : { Cookie: cookie },
  }));
  const back = cb.headers.get('Location');
  const params = hashParams(back);
  const code = params.get('codigo');
  if (!code) return { start, startLoc, cb, back, params };
  const ex = await app.fetch(apiRequest('/api/auth/exchange', {
    method: 'POST', token, body: { code, verifier: tamper === 'verifier' ? randomToken(48) : verifier },
  }));
  return { start, startLoc, cb, back, params, code, verifier, ex, data: await ex.json() };
}
