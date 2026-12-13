/** Login, vínculo, sessão e exclusão, de ponta a ponta, com Twitch e Google falsos. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTestApp, runOAuth, apiRequest, hashParams, API, SITE } from './helpers.js';
import { randomToken, pkceChallenge } from '../src/crypto.js';

const me = async (app, token) => {
  const r = await app.fetch(apiRequest('/api/me', { token }));
  return { status: r.status, body: await r.json() };
};

test('start manda para a Twitch com state, escopos do chat e dos alertas (0.10.7) e cookie protegido', async () => {
  const { app } = makeTestApp();
  const r = await app.fetch(new Request(`${API}/auth/twitch/start?mode=login&challenge=${await pkceChallenge(randomToken(48))}&return=${encodeURIComponent(`${SITE}/`)}`));
  const loc = new URL(r.headers.get('Location'));
  assert.equal(loc.origin + loc.pathname, 'https://id.twitch.tv/oauth2/authorize');
  assert.equal(loc.searchParams.get('client_id'), 'tw-id');
  assert.equal(loc.searchParams.get('redirect_uri'), `${API}/auth/twitch/callback`);
  assert.equal(loc.searchParams.get('scope'), 'user:read:chat user:bot channel:bot user:write:chat moderator:read:followers channel:read:subscriptions bits:read moderator:read:chatters'); // 0.10.7: tudo ligado já no login
  assert.ok(loc.searchParams.get('state').length >= 32);
  assert.equal(loc.searchParams.get('code_challenge'), null, 'Twitch sem PKCE');
  const cookie = r.headers.get('Set-Cookie');
  assert.match(cookie, /^ovl_oauth_twitch=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Path=\/auth\//);
});

test('start do YouTube usa PKCE S256, escopo mínimo e acesso offline', async () => {
  const { app } = makeTestApp();
  const r = await app.fetch(new Request(`${API}/auth/youtube/start?mode=login&challenge=${await pkceChallenge(randomToken(48))}&return=${encodeURIComponent(`${SITE}/`)}`));
  const loc = new URL(r.headers.get('Location'));
  assert.equal(loc.origin, 'https://accounts.google.com');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  assert.match(loc.searchParams.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(loc.searchParams.get('scope'), 'openid profile https://www.googleapis.com/auth/youtube.readonly');
  assert.equal(loc.searchParams.get('access_type'), 'offline');
});

test('login com a Twitch cria o perfil, devolve sessão e /api/me funciona', async () => {
  const { app, store } = makeTestApp();
  const { back, data, ex } = await runOAuth(app, 'twitch');
  assert.ok(back.startsWith(`${SITE}/#entrar?`));
  assert.equal(ex.status, 200);
  assert.equal(data.mode, 'login');
  assert.match(data.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(ex.headers.get('Access-Control-Allow-Origin'), SITE);
  const r = await me(app, data.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.me.accounts.twitch.login, 'fantasfor');
  assert.equal(r.body.me.accounts.youtube, null);
  // tokens guardados cifrados, nunca em texto puro; sessão guardada só pelo hash
  const dump = JSON.stringify([...store.docs.entries()]);
  assert.ok(!dump.includes('tw-at-1001') && !dump.includes('tw-rt-1001'), 'token da Twitch em texto puro no banco');
  assert.ok(!dump.includes(data.token), 'token de sessão em texto puro no banco');
  assert.ok([...store.docs.keys()].some((k) => k.startsWith('ovl_tokens/')));
});

test('logar de novo com a mesma conta cai no mesmo perfil', async () => {
  const { app } = makeTestApp();
  const a = await runOAuth(app, 'twitch');
  const b = await runOAuth(app, 'twitch');
  assert.equal(a.data.me.uid, b.data.me.uid);
  assert.notEqual(a.data.token, b.data.token);
});

test('vincular o YouTube ao perfil da Twitch e entrar depois por qualquer um dos dois', async () => {
  const { app } = makeTestApp();
  const login = await runOAuth(app, 'twitch');
  const token = login.data.token;
  const link = await runOAuth(app, 'youtube', { mode: 'link', token });
  assert.equal(link.ex.status, 200, JSON.stringify(link.data));
  assert.equal(link.data.mode, 'link');
  assert.equal(link.data.token, undefined, 'vínculo não cria outra sessão');
  assert.equal(link.data.me.accounts.youtube.channelId, 'UC123');
  assert.equal(link.data.me.accounts.youtube.name, 'GDM Fantasfor');

  const viaYoutube = await runOAuth(app, 'youtube');
  assert.equal(viaYoutube.data.me.uid, login.data.me.uid);
  assert.ok(viaYoutube.data.me.accounts.twitch);
});

test('vínculo exige o mesmo perfil que pediu o bilhete', async () => {
  const { app, platforms } = makeTestApp();
  const a = await runOAuth(app, 'twitch');
  platforms.who.twitch = { ...platforms.who.twitch, id: '9999', login: 'outro' };
  const b = await runOAuth(app, 'twitch');
  // bilhete pedido por A, troca feita com a sessão de B
  const verifier = randomToken(48);
  const challenge = await pkceChallenge(verifier);
  const t = await (await app.fetch(apiRequest('/api/auth/link-ticket', { method: 'POST', token: a.data.token, body: { provider: 'youtube', challenge } }))).json();
  const start = await app.fetch(new Request(`${API}/auth/youtube/start?${new URLSearchParams({ mode: 'link', challenge, ticket: t.ticket, return: `${SITE}/` })}`));
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const cb = await app.fetch(new Request(`${API}/auth/youtube/callback?code=x&state=${state}`, { headers: { Cookie: start.headers.get('Set-Cookie').split(';')[0] } }));
  const code = hashParams(cb.headers.get('Location')).get('codigo');
  const ex = await app.fetch(apiRequest('/api/auth/exchange', { method: 'POST', token: b.data.token, body: { code, verifier } }));
  assert.equal(ex.status, 403);
  assert.equal((await me(app, a.data.token)).body.me.accounts.youtube, null);
});

test('bilhete de vínculo não serve com outro desafio PKCE nem para outra plataforma', async () => {
  const { app } = makeTestApp();
  const { data } = await runOAuth(app, 'twitch');
  const challenge = await pkceChallenge(randomToken(48));
  const t = await (await app.fetch(apiRequest('/api/auth/link-ticket', { method: 'POST', token: data.token, body: { provider: 'youtube', challenge } }))).json();
  const other = await pkceChallenge(randomToken(48));
  const r1 = await app.fetch(new Request(`${API}/auth/youtube/start?${new URLSearchParams({ mode: 'link', challenge: other, ticket: t.ticket, return: `${SITE}/` })}`));
  assert.equal(hashParams(r1.headers.get('Location')).get('erro'), 'link_expired');
  const r2 = await app.fetch(new Request(`${API}/auth/twitch/start?${new URLSearchParams({ mode: 'link', challenge, ticket: t.ticket, return: `${SITE}/` })}`));
  assert.equal(hashParams(r2.headers.get('Location')).get('erro'), 'link_expired');
});

test('conta já usada em outro perfil não é roubada', async () => {
  const { app, platforms } = makeTestApp();
  const yt = await runOAuth(app, 'youtube'); // perfil A só com YouTube
  platforms.who.twitch.id = '5555';
  const tw = await runOAuth(app, 'twitch'); // perfil B só com Twitch
  const link = await runOAuth(app, 'youtube', { mode: 'link', token: tw.data.token });
  assert.equal(link.ex.status, 409);
  assert.equal(link.data.error, 'already_linked');
  assert.equal((await me(app, yt.data.token)).body.me.accounts.youtube.channelId, 'UC123');
  assert.equal((await me(app, tw.data.token)).body.me.accounts.youtube, null);
});

test('não troca uma conta vinculada por outra da mesma plataforma', async () => {
  const { app, platforms } = makeTestApp();
  const { data } = await runOAuth(app, 'twitch');
  platforms.who.twitch = { ...platforms.who.twitch, id: '7777' };
  const link = await runOAuth(app, 'twitch', { mode: 'link', token: data.token });
  assert.equal(link.data.error, 'provider_taken');
});

test('state errado, cookie ausente ou verifier errado não entram', async () => {
  const { app } = makeTestApp();
  const s = await runOAuth(app, 'twitch', { tamper: 'state' });
  assert.equal(s.params.get('erro'), 'state');
  const c = await runOAuth(app, 'twitch', { tamper: 'cookie' });
  assert.ok(c.back.startsWith('https://fantasfor.github.io/streamfantas/#entrar?'));
  assert.equal(c.params.get('erro'), 'state');
  const v = await runOAuth(app, 'youtube', { tamper: 'verifier' });
  assert.equal(v.ex.status, 400);
  assert.equal(v.data.error, 'invalid_code');
});

test('código de volta só vale uma vez e vence em 2 minutos', async () => {
  let clock = Date.now();
  const { app } = makeTestApp({ now: () => clock });
  const first = await runOAuth(app, 'twitch');
  assert.equal(first.ex.status, 200);
  const again = await app.fetch(apiRequest('/api/auth/exchange', { method: 'POST', body: { code: first.code, verifier: first.verifier } }));
  assert.equal(again.status, 400);

  // vencido: para o callback acontecer, a validade é conferida só na troca
  const verifier = randomToken(48);
  const challenge = await pkceChallenge(verifier);
  const start = await app.fetch(new Request(`${API}/auth/twitch/start?${new URLSearchParams({ mode: 'login', challenge, return: `${SITE}/` })}`));
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const cb = await app.fetch(new Request(`${API}/auth/twitch/callback?code=x&state=${state}`, { headers: { Cookie: start.headers.get('Set-Cookie').split(';')[0] } }));
  const code = hashParams(cb.headers.get('Location')).get('codigo');
  clock += 121_000;
  const late = await app.fetch(apiRequest('/api/auth/exchange', { method: 'POST', body: { code, verifier } }));
  assert.equal(late.status, 400);
});

test('usuário negou na plataforma: volta ao site com erro', async () => {
  const { app } = makeTestApp();
  const challenge = await pkceChallenge(randomToken(48));
  const start = await app.fetch(new Request(`${API}/auth/twitch/start?${new URLSearchParams({ mode: 'login', challenge, return: `${SITE}/` })}`));
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const cb = await app.fetch(new Request(`${API}/auth/twitch/callback?error=access_denied&state=${state}`, { headers: { Cookie: start.headers.get('Set-Cookie').split(';')[0] } }));
  assert.equal(hashParams(cb.headers.get('Location')).get('erro'), 'denied');
  assert.match(cb.headers.get('Set-Cookie'), /Max-Age=0/);
});

test('endereço de volta fora da lista é recusado (sem redirecionamento aberto)', async () => {
  const { app } = makeTestApp();
  const challenge = await pkceChallenge(randomToken(48));
  for (const ret of ['https://site-malicioso.com/', 'javascript:alert(1)', 'https://fantasfor.github.io.evil.com/', '']) {
    const r = await app.fetch(new Request(`${API}/auth/twitch/start?${new URLSearchParams({ mode: 'login', challenge, return: ret })}`));
    assert.equal(r.status, 400, ret);
    assert.equal(r.headers.get('Location'), null);
  }
});

test('plataforma sem chaves configuradas: volta ao site com aviso', async () => {
  const { app } = makeTestApp({ env: { GOOGLE_CLIENT_SECRET: '' } });
  const challenge = await pkceChallenge(randomToken(48));
  const r = await app.fetch(new Request(`${API}/auth/youtube/start?${new URLSearchParams({ mode: 'login', challenge, return: `${SITE}/` })}`));
  assert.equal(hashParams(r.headers.get('Location')).get('erro'), 'provider_not_configured');
});

test('desvincular: precisa sobrar uma conta e revoga o token na plataforma', async () => {
  const { app, platforms } = makeTestApp();
  const { data } = await runOAuth(app, 'twitch');
  let r = await app.fetch(apiRequest('/api/accounts/unlink', { method: 'POST', token: data.token, body: { provider: 'twitch' } }));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'last_account');

  await runOAuth(app, 'youtube', { mode: 'link', token: data.token });
  r = await app.fetch(apiRequest('/api/accounts/unlink', { method: 'POST', token: data.token, body: { provider: 'youtube' } }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).me.accounts.youtube, null);
  const revoke = platforms.calls.find((c) => c.url === 'https://oauth2.googleapis.com/revoke');
  assert.equal(revoke.body.get('token'), 'g-rt-g-2002');

  // a conta do YouTube ficou livre: entrar com ela cria outro perfil
  const yt = await runOAuth(app, 'youtube');
  assert.notEqual(yt.data.me.uid, data.me.uid);
});

test('sair apaga a sessão no servidor', async () => {
  const { app } = makeTestApp();
  const { data } = await runOAuth(app, 'twitch');
  await app.fetch(apiRequest('/api/auth/logout', { method: 'POST', token: data.token }));
  assert.equal((await me(app, data.token)).status, 401);
});

test('sessão vence em 30 dias', async () => {
  let clock = Date.now();
  const { app } = makeTestApp({ now: () => clock });
  const { data } = await runOAuth(app, 'twitch');
  clock += 29 * 86400_000;
  assert.equal((await me(app, data.token)).status, 200);
  clock += 2 * 86400_000;
  assert.equal((await me(app, data.token)).status, 401);
});

test('excluir a conta apaga perfil, vínculos, tokens e sessões, e revoga na plataforma', async () => {
  const { app, store, platforms } = makeTestApp();
  const { data } = await runOAuth(app, 'twitch');
  const second = await runOAuth(app, 'twitch');
  await runOAuth(app, 'youtube', { mode: 'link', token: data.token });
  let r = await app.fetch(apiRequest('/api/account/delete', { method: 'POST', token: data.token, body: {} }));
  assert.equal(r.status, 400, 'pede confirmação');
  r = await app.fetch(apiRequest('/api/account/delete', { method: 'POST', token: data.token, body: { confirm: 'EXCLUIR' } }));
  assert.equal(r.status, 200);
  assert.equal([...store.docs.keys()].filter((k) => !k.startsWith('ovl_handoffs/')).length, 0, [...store.docs.keys()].join(', '));
  assert.equal((await me(app, second.data.token)).status, 401);
  assert.ok(platforms.calls.some((c) => c.url === 'https://id.twitch.tv/oauth2/revoke'));
  assert.ok(platforms.calls.some((c) => c.url === 'https://oauth2.googleapis.com/revoke'));
});

test('API: sem sessão dá 401, origem estranha dá 403, preflight CORS só para origens permitidas', async () => {
  const { app } = makeTestApp();
  assert.equal((await app.fetch(apiRequest('/api/me'))).status, 401);
  assert.equal((await app.fetch(apiRequest('/api/me', { token: randomToken(32) }))).status, 401);
  assert.equal((await app.fetch(apiRequest('/api/me', { origin: 'https://evil.com' }))).status, 403);
  const pre = await app.fetch(new Request(`${API}/api/me`, { method: 'OPTIONS', headers: { Origin: SITE } }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal((await app.fetch(apiRequest('/api/nada'))).status, 404);
});

test('health mostra o que falta sem mostrar segredos', async () => {
  const { app } = makeTestApp({ env: { TWITCH_CLIENT_SECRET: '' } });
  const r = await app.fetch(apiRequest('/api/health'));
  const body = await r.json();
  assert.equal(body.ok, false);
  assert.equal(body.segredo, 'ok');
  assert.match(body.twitch, /faltando/);
  assert.equal(body.youtube, 'ok');
  assert.ok(!JSON.stringify(body).includes('g-secret'));
});

test('sem OVL_SECRET a API responde 503 e o login volta com aviso', async () => {
  const { app } = makeTestApp({ env: { OVL_SECRET: '' } });
  const r = await app.fetch(apiRequest('/api/me', { token: randomToken(32) }));
  assert.equal(r.status, 503);
  const challenge = await pkceChallenge(randomToken(48));
  const s = await app.fetch(new Request(`${API}/auth/twitch/start?${new URLSearchParams({ mode: 'login', challenge, return: `${SITE}/` })}`));
  assert.equal(hashParams(s.headers.get('Location')).get('erro'), 'server_not_ready');
});

test('segredos colados com quebra de linha no fim continuam funcionando', async () => {
  const { app, platforms } = makeTestApp({ env: { TWITCH_CLIENT_ID: 'tw-id\r\n', TWITCH_CLIENT_SECRET: ' tw-secret\n', OVL_SECRET: `${'s'.repeat(40)}\r\n` } });
  const { data, startLoc } = await runOAuth(app, 'twitch');
  assert.equal(new URL(startLoc).searchParams.get('client_id'), 'tw-id');
  assert.ok(data.token);
  assert.equal(platforms.calls.find((c) => c.url === 'https://id.twitch.tv/oauth2/token').body.get('client_secret'), 'tw-secret');
});

test('canal do YouTube ausente não impede o login', async () => {
  const { app, platforms } = makeTestApp();
  platforms.who.google.channel = null;
  const { data } = await runOAuth(app, 'youtube');
  assert.equal(data.me.accounts.youtube.channelId, null);
  assert.equal(data.me.name, 'Fantasfor G');
});
