/** Fase 5: limite de pedidos, CORS e cabeçalhos de segurança. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/worker.js';
import { MemoryStore } from '../src/memory-store.js';
import { makeRateLimiter, bucketFor, LIMITS } from '../src/ratelimit.js';
import { ENV, API, SITE, apiRequest, fakePlatforms } from './helpers.js';

function appWith(limiter, now = () => Date.now()) {
  return createApp({ env: ENV, store: new MemoryStore(), fetchFn: fakePlatforms().fetchFn, now, limiter });
}

const fromIp = (req, ip) => {
  const h = new Headers(req.headers);
  h.set('CF-Connecting-IP', ip);
  return new Request(req, { headers: h });
};

test('limite por IP: 429 com Retry-After e CORS, outro IP e a próxima janela passam', async () => {
  let t = 1_000_000;
  const app = appWith(makeRateLimiter({ now: () => t }), () => t);
  const exchange = () => apiRequest('/api/auth/exchange', { method: 'POST', body: { code: 'x', verifier: 'y' } });
  for (let i = 0; i < LIMITS.auth; i++) {
    const r = await app.fetch(fromIp(exchange(), '203.0.113.9'));
    assert.notEqual(r.status, 429);
  }
  const blocked = await app.fetch(fromIp(exchange(), '203.0.113.9'));
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, 'rate_limited');
  assert.ok(Number(blocked.headers.get('Retry-After')) >= 1);
  assert.equal(blocked.headers.get('Access-Control-Allow-Origin'), SITE, 'o site consegue ler o erro');
  assert.notEqual((await app.fetch(fromIp(exchange(), '198.51.100.7'))).status, 429, 'outro IP não é afetado');
  t += 61_000;
  assert.notEqual((await app.fetch(fromIp(exchange(), '203.0.113.9'))).status, 429, 'janela nova');
});

test('sem CF-Connecting-IP (PC e testes) não limita; webhook da Twitch nunca', () => {
  const check = makeRateLimiter({ limits: { auth: 1, ws: 1, api: 1 } });
  for (let i = 0; i < 10; i++) assert.equal(check('', 'auth').ok, true);
  assert.equal(bucketFor('/eventsub'), null);
  assert.equal(bucketFor('/ws'), 'ws');
  assert.equal(bucketFor('/auth/twitch/start'), 'auth');
  assert.equal(bucketFor('/api/overlay/connect'), 'auth');
  assert.equal(bucketFor('/api/me'), 'api');
  assert.equal(bucketFor('/'), null);
});

test('CORS: origem estranha recusada, preflight só para as permitidas, cabeçalhos de segurança', async () => {
  const app = appWith(makeRateLimiter());
  const bad = await app.fetch(apiRequest('/api/me', { origin: 'https://malicioso.example' }));
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);

  const pre = await app.fetch(new Request(`${API}/api/me`, { method: 'OPTIONS', headers: { Origin: SITE } }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.doesNotMatch(pre.headers.get('Access-Control-Allow-Headers'), /Cookie/i);

  const me = await app.fetch(apiRequest('/api/me', { token: 'x'.repeat(30) }));
  assert.equal(me.status, 401);
  assert.equal(me.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(me.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(me.headers.get('Cache-Control'), 'no-store');

  const health = await (await app.fetch(apiRequest('/api/health'))).text();
  for (const secret of [ENV.OVL_SECRET, ENV.TWITCH_CLIENT_SECRET, ENV.GOOGLE_CLIENT_SECRET]) assert.ok(!health.includes(secret), 'health não mostra segredos');
});

test('token de sessão com formato errado nem chega ao banco', async () => {
  const app = appWith(makeRateLimiter());
  for (const token of ['curto', 'a'.repeat(200), 'com espaço e ç'.padEnd(30, 'x')]) {
    const r = await app.fetch(new Request(`${API}/api/me`, { headers: { Origin: SITE, Authorization: `Bearer ${token}` } }));
    assert.equal(r.status, 401);
  }
});
