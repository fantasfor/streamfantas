/**
 * Tokens das plataformas guardados em ovl_tokens/{uid}_{provedor} (cifrados).
 * getAccess() devolve um token de acesso válido, renovando com o refresh token quando está perto de vencer.
 */
import { PROVIDERS } from './oauth.js';

const cfg = (env, key) => String(env[key] || '').trim();

export class TokenError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function makeTokens({ store, vault, env, fetchFn, now = () => Date.now() }) {
  const path = (uid, provider) => `ovl_tokens/${uid}_${provider}`;

  async function info(uid, provider) {
    const doc = await store.get(path(uid, provider));
    if (!doc) return null;
    return { scopes: doc.scopes || [], expiresAt: new Date(doc.expiresAt).getTime() || 0, doc };
  }

  async function hasScopes(uid, provider, needed) {
    const i = await info(uid, provider);
    return Boolean(i) && needed.every((s) => i.scopes.includes(s));
  }

  async function refresh(uid, provider, refreshToken) {
    const p = PROVIDERS[provider];
    const res = await fetchFn(p.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: cfg(env, p.idKey),
        client_secret: cfg(env, p.secretKey),
      }).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new TokenError('reauth_needed');
    const scopes = Array.isArray(data.scope) ? data.scope : String(data.scope || '').split(' ').filter(Boolean);
    const tokens = { accessToken: data.access_token, refreshToken: data.refresh_token || refreshToken };
    const expiresAt = now() + (Number(data.expires_in) || 3600) * 1000;
    const current = await store.get(path(uid, provider));
    await store.commit([{
      op: 'merge',
      path: path(uid, provider),
      data: {
        enc: await vault.seal(tokens, 'token'),
        scopes: scopes.length ? scopes : (current && current.scopes) || [],
        expiresAt: new Date(expiresAt),
        updatedAt: new Date(now()),
      },
    }]);
    return tokens.accessToken;
  }

  /** Token de acesso válido (renova se faltar menos de 2 minutos). */
  async function getAccess(uid, provider) {
    const i = await info(uid, provider);
    if (!i) throw new TokenError('not_linked');
    const tokens = await vault.open(i.doc.enc, 'token');
    if (!tokens) throw new TokenError('reauth_needed');
    if (i.expiresAt - 120_000 > now()) return tokens.accessToken;
    if (!tokens.refreshToken) throw new TokenError('reauth_needed');
    return refresh(uid, provider, tokens.refreshToken);
  }

  return { info, hasScopes, getAccess };
}
