/**
 * Firestore pela API REST do Google, com a conta de serviço do Firebase (sem firebase-admin).
 * Mesma interface do MemoryStore (src/memory-store.js). Só fetch + WebCrypto.
 *
 * A conta de serviço ignora as regras do Firestore: as coleções ovl_* continuam fechadas para o navegador
 * pela regra final `match /{document=**} { allow read, write: if false; }` que já existe.
 */
import { bytesToB64url } from './crypto.js';
import { StoreConflict } from './memory-store.js';

const SCOPE = 'https://www.googleapis.com/auth/datastore';
const encoder = new TextEncoder();
// no Workers, fetch guardado como método dá "Illegal invocation": chamar sempre solto
const globalFetch = (...args) => globalThis.fetch(...args);

function pemToBytes(pem) {
  const b64 = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function signJwtRS256(claims, privateKeyPem) {
  const head = bytesToB64url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const body = bytesToB64url(encoder.encode(JSON.stringify(claims)));
  const key = await crypto.subtle.importKey('pkcs8', pemToBytes(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(`${head}.${body}`));
  return `${head}.${body}.${bytesToB64url(sig)}`;
}

export function makeTokenSource(account, { fetchFn = globalFetch, now = () => Date.now() } = {}) {
  let cached = null;
  return async function getAccessToken() {
    if (cached && cached.expiresAt - 60_000 > now()) return cached.token;
    const iat = Math.floor(now() / 1000);
    const tokenUri = account.token_uri || 'https://oauth2.googleapis.com/token';
    const assertion = await signJwtRS256({ iss: account.client_email, scope: SCOPE, aud: tokenUri, iat, exp: iat + 3600 }, account.private_key);
    const res = await fetchFn(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Error(`Google OAuth ${res.status}: ${data.error || 'falhou'}`);
    cached = { token: data.access_token, expiresAt: now() + (Number(data.expires_in) || 3600) * 1000 };
    return cached.token;
  };
}

// ---------------------------------------------------------------- valores
export function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') return { mapValue: { fields: encodeFields(value) } };
  throw new Error(`Tipo não suportado no Firestore: ${typeof value}`);
}

export function encodeFields(object) {
  const fields = {};
  for (const [key, value] of Object.entries(object || {})) if (value !== undefined) fields[key] = encodeValue(value);
  return fields;
}

export function decodeValue(value) {
  if (!value || 'nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return new Date(value.timestampValue);
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue.fields);
  return null;
}

export function decodeFields(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields || {})) out[key] = decodeValue(value);
  return out;
}

const fieldPath = (key) => (/^[A-Za-z_][A-Za-z_0-9]*$/.test(key) ? key : `\`${String(key).replace(/[`\\]/g, '\\$&')}\``);
const CONFLICT_CODES = new Set(['ALREADY_EXISTS', 'FAILED_PRECONDITION', 'NOT_FOUND', 'ABORTED']);

export class FirestoreStore {
  constructor({ projectId, getAccessToken, fetchFn = globalFetch }) {
    this.root = `projects/${projectId}/databases/(default)/documents`;
    this.base = `https://firestore.googleapis.com/v1/${this.root}`;
    this.getAccessToken = getAccessToken;
    this.fetchFn = fetchFn;
  }

  async request(url, { method = 'GET', body } = {}) {
    const res = await this.fetchFn(url, {
      method,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && method === 'GET') return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data.error && data.error.status;
      if (method === 'POST' && url.endsWith(':commit') && (res.status === 409 || CONFLICT_CODES.has(code))) {
        throw new StoreConflict(`Firestore ${res.status} ${code || ''}`.trim());
      }
      const error = new Error(`Firestore ${res.status}: ${(data.error && data.error.message) || 'erro'}`);
      error.status = res.status;
      throw error;
    }
    return data;
  }

  name(path) {
    return `${this.root}/${path}`;
  }

  async get(path) {
    const data = await this.request(`${this.base}/${path}`);
    return data ? decodeFields(data.fields) : null;
  }

  toWrite(w) {
    if (w.op === 'delete') {
      const out = { delete: this.name(w.path) };
      if (w.mustExist) out.currentDocument = { exists: true };
      return out;
    }
    const out = { update: { name: this.name(w.path), fields: encodeFields(w.data) } };
    if (w.op === 'create') out.currentDocument = { exists: false };
    if (w.op === 'merge') out.updateMask = { fieldPaths: Object.keys(w.data).filter((k) => w.data[k] !== undefined).map(fieldPath) };
    return out;
  }

  async commit(writes) {
    if (!writes.length) return;
    await this.request(`${this.base}:commit`, { method: 'POST', body: { writes: writes.map((w) => this.toWrite(w)) } });
  }

  async queryEq(collection, field, value, limit = 100) {
    const structuredQuery = {
      from: [{ collectionId: collection }],
      where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: encodeValue(value) } },
      limit,
    };
    const rows = await this.request(`${this.base}:runQuery`, { method: 'POST', body: { structuredQuery } });
    return (rows || []).filter((r) => r.document).map((r) => ({
      id: r.document.name.split('/').pop(),
      data: decodeFields(r.document.fields),
    }));
  }
}

/** Monta o banco a partir do JSON da conta de serviço. */
export function createFirestore(account, options = {}) {
  return new FirestoreStore({
    projectId: account.project_id,
    getAccessToken: makeTokenSource(account, options),
    fetchFn: options.fetchFn || globalFetch,
  });
}
