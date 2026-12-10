/** Cliente REST do Firestore com um fetch falso: formato das gravações e conflitos de "uso único". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FirestoreStore, encodeFields, decodeFields } from '../src/firestore.js';
import { StoreConflict, MemoryStore } from '../src/memory-store.js';

test('valores vão e voltam', () => {
  const data = { s: 'x', i: 5, d: 1.5, b: true, n: null, a: [1, 'y'], m: { k: 'v' }, t: new Date('2026-01-01T00:00:00Z') };
  assert.deepEqual(decodeFields(encodeFields(data)), data);
});

function fake(handler) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init.method || 'GET', body });
    const [status, data] = handler(url, init.method || 'GET', body);
    return new Response(JSON.stringify(data), { status });
  };
  return { calls, store: new FirestoreStore({ projectId: 'p', getAccessToken: async () => 'tok', fetchFn }) };
}

test('get, commit com condições e consulta', async () => {
  const { calls, store } = fake((url, method) => {
    if (method === 'GET' && url.endsWith('/ovl_users/u1')) return [200, { fields: { twitch: { nullValue: null } } }];
    if (method === 'GET') return [404, {}];
    if (url.endsWith(':runQuery')) return [200, [{ document: { name: 'projects/p/databases/(default)/documents/ovl_sessions/abc', fields: { uid: { stringValue: 'u1' } } } }, {}]];
    return [200, {}];
  });
  assert.deepEqual(await store.get('ovl_users/u1'), { twitch: null });
  assert.equal(await store.get('ovl_users/zz'), null);

  await store.commit([
    { op: 'create', path: 'ovl_accounts/twitch_1', data: { uid: 'u1' } },
    { op: 'merge', path: 'ovl_users/u1', data: { twitch: null, updatedAt: new Date(0) } },
    { op: 'set', path: 'ovl_tokens/u1_twitch', data: { enc: 'x' } },
    { op: 'delete', path: 'ovl_handoffs/h', mustExist: true },
  ]);
  const w = calls.at(-1).body.writes;
  assert.ok(calls.at(-1).url.endsWith('/documents:commit'));
  assert.deepEqual(w[0].currentDocument, { exists: false });
  assert.deepEqual(w[1].updateMask, { fieldPaths: ['twitch', 'updatedAt'] });
  assert.equal(w[2].updateMask, undefined);
  assert.deepEqual(w[3], { delete: 'projects/p/databases/(default)/documents/ovl_handoffs/h', currentDocument: { exists: true } });

  const rows = await store.queryEq('ovl_sessions', 'uid', 'u1');
  assert.deepEqual(rows, [{ id: 'abc', data: { uid: 'u1' } }]);
  assert.equal(calls.at(-1).body.structuredQuery.where.fieldFilter.value.stringValue, 'u1');
});

test('condição falhou no Firestore vira StoreConflict; outros erros não', async () => {
  for (const [status, code] of [[409, 'ALREADY_EXISTS'], [404, 'NOT_FOUND'], [400, 'FAILED_PRECONDITION']]) {
    const { store } = fake(() => [status, { error: { status: code, message: 'x' } }]);
    await assert.rejects(store.commit([{ op: 'create', path: 'a/b', data: {} }]), StoreConflict);
  }
  const { store } = fake(() => [500, { error: { status: 'INTERNAL' } }]);
  await assert.rejects(store.commit([{ op: 'set', path: 'a/b', data: {} }]), (e) => !(e instanceof StoreConflict));
});

test('banco em memória: tudo ou nada', async () => {
  const m = new MemoryStore();
  await m.commit([{ op: 'create', path: 'a/1', data: { x: 1 } }]);
  await assert.rejects(m.commit([{ op: 'set', path: 'a/2', data: {} }, { op: 'create', path: 'a/1', data: {} }]), StoreConflict);
  assert.equal(await m.get('a/2'), null, 'nada gravado quando uma parte falha');
  await m.commit([{ op: 'merge', path: 'a/1', data: { y: 2 } }]);
  assert.deepEqual(await m.get('a/1'), { x: 1, y: 2 });
  await assert.rejects(m.commit([{ op: 'delete', path: 'a/9', mustExist: true }]), StoreConflict);
});
