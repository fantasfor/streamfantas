import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeVault, pkceChallenge, timingSafeEqual, randomToken, bytesToB64url, b64urlToBytes, PKCE_RE } from '../src/crypto.js';

const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres-123456';

test('PKCE S256 = base64url(SHA-256(verifier)), conferido com o node:crypto', async () => {
  const verifier = randomToken(48);
  const expected = createHash('sha256').update(verifier).digest('base64url');
  assert.equal(await pkceChallenge(verifier), expected);
  assert.match(expected, /^[A-Za-z0-9_-]{43}$/);
});

test('base64url vai e volta', () => {
  const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(b64urlToBytes(bytesToB64url(bytes)), bytes);
  assert.match(randomToken(32), /^[A-Za-z0-9_-]{43}$/);
  assert.ok(PKCE_RE.test(randomToken(48)));
});

test('cofre: cifra, abre, recusa outro uso, alteração e validade vencida', async () => {
  let clock = 1_000_000;
  const vault = makeVault(SECRET, { now: () => clock });
  const sealed = await vault.seal({ a: 1 }, 'state', 60);
  assert.deepEqual(await vault.open(sealed, 'state'), { a: 1 });
  assert.equal(await vault.open(sealed, 'ticket'), null, 'outro uso');
  const flipped = sealed.slice(0, -2) + (sealed.endsWith('A') ? 'B' : 'A') + sealed.slice(-1);
  assert.equal(await vault.open(flipped, 'state'), null, 'alterado');
  assert.equal(await vault.open('lixo', 'state'), null);
  clock += 61_000;
  assert.equal(await vault.open(sealed, 'state'), null, 'vencido');

  const other = makeVault(`${SECRET}x`);
  assert.equal(await other.open(await vault.seal({ a: 1 }, 'token'), 'token'), null, 'outro segredo');
});

test('cofre exige segredo longo', () => {
  assert.throws(() => makeVault('curto'));
  assert.throws(() => makeVault(undefined));
});

test('comparação em tempo constante', () => {
  assert.ok(timingSafeEqual('abc', 'abc'));
  assert.ok(!timingSafeEqual('abc', 'abd'));
  assert.ok(!timingSafeEqual('abc', 'abcd'));
});
