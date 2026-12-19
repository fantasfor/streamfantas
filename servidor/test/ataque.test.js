// Ataques entre usuários no Worker do StreamFantas (banco em memória, nada real).
import test from 'node:test';
import assert from 'node:assert/strict';
const { createApp } = await import('../src/worker.js');
const { MemoryStore } = await import('../src/memory-store.js');
const { makeAccounts } = await import('../src/accounts.js');
const { makeVault } = await import('../src/crypto.js');
const { ENV, SITE } = await import('./helpers.js');
const { fakeNamespace } = await import('./fakes.js');
const HOST = 'http://localhost:8787';

async function setup() {
  const store = new MemoryStore();
  const app = createApp({ env: { ...ENV, CANAL: fakeNamespace(), DEV_LOGIN: '1' }, store, storeKind: 'memory', fetchFn: async () => new Response('{}') });
  const accounts = makeAccounts({ store, vault: makeVault(ENV.OVL_SECRET) });
  const mk = async (id, login) => { const uid = await accounts.loginOrCreate({ provider: 'twitch', id, name: login, login, avatar: '', channelId: id }, { accessToken: 'x', expiresAt: Date.now() + 3600_000, scopes: [] }); return { uid, token: await accounts.createSession(uid) }; };
  const A = await mk('111', 'vitima');
  const B = await mk('222', 'atacante');
  const call = async (path, { token, body, ch, method, headers: extra } = {}) => {
    const headers = { Origin: SITE, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(extra || {}) };
    if (ch) headers['X-Sf-Channel'] = ch;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await app.fetch(new Request(`${HOST}${path}`, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined }));
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  return { app, A, B, call };
}

test('B não mexe nos overlays de A', async () => {
  const { A, B, call } = await setup();
  const ov = await call('/api/overlays', { token: A.token, body: { name: 'meu', template: 'blank' } });
  assert.equal(ov.status, 200, JSON.stringify(ov.data));
  const id = ov.data.overlay.id;
  for (const act of ['save', 'rotate-key', 'delete']) {
    const r = await call(`/api/overlays/${id}/${act}`, { token: B.token, body: { widgets: [] } });
    assert.ok([403, 404].includes(r.status), `${act}: ${r.status}`);
  }
  const g = await call(`/api/overlays/${id}`, { token: B.token });
  assert.ok([403, 404, 405].includes(g.status), `get ${g.status}`);
  // copiar o overlay de A para B (copyFrom) não pode vazar o conteúdo
  const cp = await call('/api/overlays', { token: B.token, body: { name: 'x', copyFrom: id } });
  assert.ok(cp.status !== 200 || JSON.stringify(cp.data).indexOf('meu') === -1, `copyFrom vazou: ${JSON.stringify(cp.data).slice(0, 200)}`);
  // conectar com chave errada
  const c = await call('/api/overlay/connect', { body: { id, key: 'x'.repeat(32) } });
  assert.ok([401, 403, 404].includes(c.status), `connect ${c.status}`);
  // B se passando por A pelo cabeçalho de canal
  for (const p of ['/api/overlays', '/api/media', '/api/mods', '/api/settings', '/api/points/top', '/api/shop', '/api/stats']) {
    const r = await call(p, { token: B.token, ch: A.uid });
    assert.equal(r.status, 403, `${p} com X-Sf-Channel: ${r.status}`);
  }
  const t = await call('/api/realtime/ticket', { token: B.token, ch: A.uid, body: {} });
  assert.equal(t.status, 403, `ticket ${t.status}`);
  const st = await call('/api/settings/alerts', { token: B.token, ch: A.uid, body: {} });
  assert.equal(st.status, 403, `settings ${st.status}`);
});

test('vitrine pública e mídia não aceitam dono forjado', async () => {
  const { A, call } = await setup();
  const forged = Buffer.from(JSON.stringify({ u: A.uid })).toString('base64url');
  const r = await call(`/api/store/public?c=${forged}`);
  assert.equal(r.status, 404);
  const m = await call(`/m/${forged}AAAAAAAAAAAAAAAA/abcdefabcdef.png`);
  assert.ok([403, 404].includes(m.status), `media ${m.status}`);
});

test('sessão inválida, login de teste e eventsub falso', async () => {
  const { app, call } = await setup();
  assert.equal((await call('/api/me', { token: 'A'.repeat(40) })).status, 401);
  // dev-login fora do localhost
  const r = await app.fetch(new Request('https://streamfantas-api.gdmbot-loja.workers.dev/api/auth/dev-login', { method: 'POST' }));
  assert.equal(r.status, 404);
  // eventsub sem assinatura
  const e = await app.fetch(new Request(`${HOST}/eventsub`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Twitch-Eventsub-Message-Type': 'notification' }, body: JSON.stringify({ subscription: { type: 'channel.follow', condition: { broadcaster_user_id: '111' } }, event: { user_name: 'x' } }) }));
  assert.ok([401, 403].includes(e.status), `eventsub ${e.status}`);
  // websocket com ticket forjado
  const w = await app.fetch(new Request(`${HOST}/ws?ticket=abc`, { headers: { Upgrade: 'websocket', Origin: SITE } }));
  assert.equal(w.status, 403);
  // websocket de site estranho
  const w2 = await app.fetch(new Request(`${HOST}/ws?ticket=abc`, { headers: { Upgrade: 'websocket', Origin: 'https://evil.example' } }));
  assert.equal(w2.status, 403);
  // retorno do login para site de fora
  const s = await app.fetch(new Request(`${HOST}/auth/twitch/start?return=https://evil.example/&challenge=${'a'.repeat(43)}`));
  assert.notEqual(s.status, 302);
  // CORS: origem estranha não recebe Allow-Origin
  const o = await app.fetch(new Request(`${HOST}/api/me`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } }));
  assert.notEqual(o.headers.get('Access-Control-Allow-Origin'), 'https://evil.example');
});
