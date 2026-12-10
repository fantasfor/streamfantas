/**
 * Criptografia do servidor, só com WebCrypto (roda no Cloudflare Workers e no Node para os testes).
 *
 * Tudo sai de um único segredo, OVL_SECRET: cada uso ("state", "ticket", "token") ganha a própria chave
 * AES-GCM derivada por HKDF. Assim um valor cifrado para um uso não serve para outro.
 */
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export function bytesToB64url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i += 0x8000) bin += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlToBytes(text) {
  const b64 = String(text).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** Valor aleatório em base64url (32 bytes = 256 bits por padrão). */
export function randomToken(bytes = 32) {
  return bytesToB64url(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(text) {
  return new Uint8Array(await subtle().digest('SHA-256', encoder.encode(String(text))));
}

export async function sha256Hex(text) {
  return [...(await sha256(text))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** PKCE S256: desafio = base64url(SHA-256(verifier)). */
export async function pkceChallenge(verifier) {
  return bytesToB64url(await sha256(verifier));
}

/** verifier e desafio PKCE: 43 a 128 caracteres [A-Za-z0-9-._~] (RFC 7636). */
export const PKCE_RE = /^[A-Za-z0-9\-._~]{43,128}$/;

/** Compara duas strings sem vazar, pelo tempo, onde elas diferem. */
export function timingSafeEqual(a, b) {
  const x = encoder.encode(String(a));
  const y = encoder.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

/**
 * Cofre com as chaves derivadas do segredo.
 *   seal(obj, uso, segundos) -> texto cifrado (com validade, se segundos > 0)
 *   open(texto, uso)        -> obj, ou null se inválido, alterado, de outro uso ou vencido
 */
export function makeVault(secret, { now = () => Date.now() } = {}) {
  if (!secret || String(secret).length < 32) throw new Error('OVL_SECRET ausente ou curto (mínimo 32 caracteres)');
  const keys = new Map();
  let base = null;

  async function keyFor(purpose) {
    if (!keys.has(purpose)) {
      base = base || await subtle().importKey('raw', encoder.encode(String(secret)), 'HKDF', false, ['deriveKey']);
      keys.set(purpose, subtle().deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('fantasfor-overlay'), info: encoder.encode(`ovl:${purpose}`) },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
      ));
    }
    return keys.get(purpose);
  }

  async function seal(value, purpose, ttlSeconds = 0) {
    const body = { v: value };
    if (ttlSeconds > 0) body.exp = now() + ttlSeconds * 1000;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const data = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) },
      await keyFor(purpose), encoder.encode(JSON.stringify(body)));
    const out = new Uint8Array(12 + data.byteLength);
    out.set(iv, 0);
    out.set(new Uint8Array(data), 12);
    return bytesToB64url(out);
  }

  async function open(text, purpose) {
    try {
      const raw = b64urlToBytes(text);
      if (raw.length < 29) return null;
      const plain = await subtle().decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: encoder.encode(purpose) },
        await keyFor(purpose), raw.subarray(12));
      const body = JSON.parse(decoder.decode(plain));
      if (body.exp && body.exp < now()) return null;
      return body.v;
    } catch (error) {
      return null;
    }
  }

  return { seal, open };
}
