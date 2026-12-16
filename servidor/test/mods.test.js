/** 0.11.2: moderadores / pessoas de confiança. A autorização é conferida no Worker. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/worker.js';
import { MemoryStore } from '../src/memory-store.js';
import { makeAccounts } from '../src/accounts.js';
import { makeVault } from '../src/crypto.js';
import { cleanLogin, cleanPerms, MOD_PERMS } from '../src/mods.js';
import { MOD_ROUTE_PERM } from '../src/realtime.js';
import { ENV, SITE } from './helpers.js';
import { fakeNamespace } from './fakes.js';

const HOST = 'http://localhost:8787';

async function setup() {
  const store = new MemoryStore();
  const CANAL = fakeNamespace();
  const app = createApp({ env: { ...ENV, CANAL, DEV_LOGIN: '1' }, store, storeKind: 'memory', fetchFn: async () => new Response('{}') });
  const dev = async (q = '') => (await (await app.fetch(new Request(`${HOST}/api/auth/dev-login${q}`, { method: 'POST', headers: { Origin: SITE } }))).json());
  const owner = await dev();
  const mod = await dev('?as=mod');
  const accounts = makeAccounts({ store, vault: makeVault(ENV.OVL_SECRET) });
  // uma terceira pessoa, que não é moderadora de ninguém
  const intruderUid = await accounts.loginOrCreate({ provider: 'twitch', id: '555', name: 'Intrusa', login: 'intrusa', avatar: '', channelId: '555' }, { accessToken: 'x', expiresAt: Date.now() + 3600_000, scopes: [] });
  const intruder = await accounts.createSession(intruderUid);
  const call = async (path, { token, body, ch, method } = {}) => {
    const headers = { Origin: SITE, Authorization: `Bearer ${token}` };
    if (ch) headers['X-Sf-Channel'] = ch;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await app.fetch(new Request(`${HOST}${path}`, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined }));
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  return { app, store, accounts, owner: owner.token, ownerUid: owner.me.uid, mod: mod.token, modUid: mod.me.uid, intruder, intruderUid, call };
}

test('0.11.2: limpeza de login e permissões', () => {
  assert.deepEqual(cleanLogin('twitch', '@Fantasfor'), { login: 'fantasfor', cid: '' });
  assert.deepEqual(cleanLogin('twitch', 'https://www.twitch.tv/fantasfor/'), { login: 'fantasfor', cid: '' });
  assert.equal(cleanLogin('twitch', 'nome com espaço'), null);
  assert.deepEqual(cleanLogin('youtube', '@GDMFantasfor'), { login: '@gdmfantasfor', cid: '' });
  assert.deepEqual(cleanLogin('youtube', 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'), { login: '', cid: 'UCabcdefghijklmnopqrstuv' });
  assert.equal(cleanLogin('kick', 'x'), null);
  const p = cleanPerms({ chat: true, giveaway: 'sim', owner: true, __proto__: { points: true } });
  assert.deepEqual(Object.keys(p), MOD_PERMS);
  assert.equal(p.chat, true);
  assert.equal(p.giveaway, false, 'só true de verdade');
  assert.equal(p.owner, undefined, 'chave desconhecida some');
  // nenhuma rota exclusiva do dono no mapa dos moderadores
  for (const k of Object.keys(MOD_ROUTE_PERM)) assert.ok(!/overlays|media|mods|account|auth|settings\/(alerts|points|tts|presets|goals)|live|stats\/reset|chat\/(twitch|youtube)/.test(k), k);
});

test('0.11.2: moderador só faz o que tem permissão; o resto é 403 no servidor', async () => {
  const s = await setup();
  const { call, owner, mod, intruder, ownerUid } = s;

  // dono adiciona (pelo login) com sorteio e chat
  const add = await call('/api/mods/add', { token: owner, body: { provider: 'twitch', login: '@Mod_De_Teste', perms: { giveaway: true, chat: true } } });
  assert.equal(add.status, 200);
  const id = add.data.mod.id;
  assert.equal((await call('/api/mods/add', { token: owner, body: { provider: 'twitch', login: 'mod_de_teste', perms: {} } })).status, 409, 'repetido');
  assert.equal((await call('/api/mods/add', { token: owner, body: { provider: 'twitch', login: 'streamer_de_teste', perms: {} } })).data.error, 'self');
  assert.equal((await call('/api/mods', { token: owner })).data.mods.length, 1);

  // o moderador vê o canal
  const chs = await call('/api/mods/channels', { token: mod });
  assert.equal(chs.status, 200);
  assert.deepEqual(chs.data.channels.map((c) => [c.owner, c.name, c.perms.giveaway, c.perms.points]), [[ownerUid, 'Streamer de teste', true, false]]);

  const asMod = (path, opts = {}) => call(path, { token: mod, ch: ownerUid, ...opts });
  // permitido
  assert.equal((await asMod('/api/giveaway')).status, 200);
  assert.equal((await asMod('/api/giveaway/action', { body: { action: 'open', giveaway: {} } })).status === 403, false);
  assert.equal((await asMod('/api/realtime/ticket', { body: {} })).status, 200);
  assert.equal((await asMod('/api/points/top')).status, 200, 'leitura com qualquer permissão');
  // sem a permissão
  for (const [path, body] of [
    ['/api/points/adjust', { key: 'tw:1', delta: 100 }],
    ['/api/poll/action', { action: 'clear' }],
    ['/api/shop/action', { action: 'clear-log' }],
    ['/api/alerts/control', { action: 'skip' }],
    ['/api/goals/adjust', { id: 'x', delta: 1 }],
    ['/api/settings/commands', { commands: [] }],
    ['/api/settings/moderation', {}],
    ['/api/commands/test', { text: '!pontos' }],
    ['/api/simulate', { type: 'chat' }],
  ]) assert.equal((await asMod(path, { body })).status, 403, path);
  // só do dono, mesmo com todas as permissões
  await call('/api/mods/update', { token: owner, body: { id, perms: Object.fromEntries(MOD_PERMS.map((k) => [k, true])) } });
  for (const [path, body] of [
    ['/api/overlays', undefined],
    ['/api/overlays', { name: 'meu' }],
    ['/api/media', undefined],
    ['/api/settings/alerts', {}],
    ['/api/settings/points', { enabled: true }],
    ['/api/settings/tts', {}],
    ['/api/live', { manual: true }],
    ['/api/stats/reset', { what: 'all' }],
    ['/api/chat/twitch/enable', {}],
    ['/api/chat/youtube/start', {}],
    ['/api/alerts/twitch/enable', {}],
    ['/api/account/delete', { confirm: 'EXCLUIR' }],
    ['/api/accounts/unlink', { provider: 'twitch' }],
    ['/api/auth/link-ticket', { provider: 'youtube', challenge: 'a'.repeat(43) }],
    ['/api/mods', undefined],
  ]) assert.equal((await asMod(path, { body })).status, 403, path);
  // não se dá permissões, não chama outros moderadores, não se remove da lista do dono
  assert.equal((await asMod('/api/mods/update', { body: { id, perms: { points: true } } })).status, 403);
  assert.equal((await asMod('/api/mods/add', { body: { provider: 'twitch', login: 'intrusa', perms: { chat: true } } })).status, 403);
  assert.equal((await asMod('/api/mods/remove', { body: { id } })).status, 403);
  // sem o cabeçalho, o moderador mexe só no próprio canal: a lista dele é outra
  assert.equal((await call('/api/mods/update', { token: mod, body: { id, perms: { points: true } } })).status, 404);
  assert.equal((await call('/api/mods/remove', { token: mod, body: { id } })).status, 404);
  assert.equal((await call('/api/mods', { token: owner })).data.mods.length, 1);
  // com todas as permissões, as rotas de moderador funcionam
  assert.equal((await asMod('/api/points/adjust', { body: { key: 'tw:1', delta: 100 } })).status === 403, false);
  assert.equal((await asMod('/api/settings/commands', { body: {} })).status, 200);

  // quem não é moderador: 403 em tudo; cabeçalho estranho: 403
  assert.equal((await call('/api/giveaway', { token: intruder, ch: ownerUid })).status, 403);
  assert.equal((await call('/api/mods/channels', { token: intruder })).data.channels.length, 0);
  assert.equal((await call('/api/giveaway', { token: mod, ch: 'nao/vale' })).status, 403);
  assert.equal((await call('/api/giveaway', { token: mod, ch: 'a'.repeat(20) })).status, 403);
  // sem sessão: 401
  assert.equal((await call('/api/giveaway', { token: 'x', ch: ownerUid })).status, 401);

  // o dono tira a permissão: na hora
  await call('/api/mods/update', { token: owner, body: { id, perms: { chat: true } } });
  assert.equal((await asMod('/api/giveaway/action', { body: { action: 'cancel' } })).status, 403);
  // o dono remove: tudo 403
  assert.equal((await call('/api/mods/remove', { token: owner, body: { id } })).status, 200);
  assert.equal((await asMod('/api/giveaway')).status, 403);
  assert.equal((await call('/api/mods/channels', { token: mod })).data.channels.length, 0);
});

test('0.11.2: depois do primeiro acesso vale o id da conta, não o nome; configurações filtradas', async () => {
  const s = await setup();
  const { call, owner, mod, ownerUid, store, accounts } = s;
  await call('/api/settings/commands', { token: owner, body: { enabled: false, custom: [] } });
  const add = await call('/api/mods/add', { token: owner, body: { provider: 'twitch', login: 'mod_de_teste', perms: { giveaway: true } } });
  assert.equal(add.data.mod.linked, false, 'id ainda não conhecido');
  const st = await call('/api/settings', { token: mod, ch: ownerUid });
  assert.equal(st.status, 200);
  const own = await call('/api/settings', { token: owner });
  assert.deepEqual(st.data.settings.points, own.data.settings.points, 'pontos: todo moderador vê');
  assert.notDeepEqual(st.data.settings.commands, own.data.settings.commands, 'comandos: sem a permissão, só o padrão');
  assert.equal((await call('/api/mods', { token: owner })).data.mods[0].linked, true, 'fixou o id no primeiro acesso');
  // outra pessoa pega o mesmo nome na Twitch: não herda a permissão
  const otherUid = await accounts.loginOrCreate({ provider: 'twitch', id: '777', name: 'Outra', login: 'mod_de_teste', avatar: '', channelId: '777' }, { accessToken: 'x', expiresAt: Date.now() + 3600_000, scopes: [] });
  const other = await accounts.createSession(otherUid);
  assert.equal((await call('/api/giveaway', { token: other, ch: ownerUid })).status, 403);
  // excluir a conta do dono apaga a lista
  await call('/api/account/delete', { token: owner, body: { confirm: 'EXCLUIR' } });
  assert.equal((await store.queryEq('ovl_mods', 'owner', ownerUid, 10)).length, 0);
  assert.equal((await call('/api/giveaway', { token: mod, ch: ownerUid })).status, 403);
});
