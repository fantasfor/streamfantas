/**
 * Perfis, contas vinculadas, tokens e sessões (coleções ovl_* do Firestore).
 *
 *   ovl_users/{uid}                     { createdAt, updatedAt, twitch: {...} | null, youtube: {...} | null }
 *   ovl_accounts/{provedor}_{id}        { uid, provider, createdAt }   -> uma conta só pode estar em um perfil
 *   ovl_tokens/{uid}_{provedor}         { enc (tokens cifrados), scopes, expiresAt, updatedAt }
 *   ovl_sessions/{sha256(token)}        { uid, createdAt, expiresAt }   -> o token puro nunca é gravado
 *   ovl_handoffs/{sha256(código)}       login a concluir (uso único, 2 minutos)
 */
import { randomToken, sha256Hex } from './crypto.js';
import { StoreConflict } from './memory-store.js';

export const SESSION_DAYS = 30;
export const HANDOFF_SECONDS = 120;
export const OTHER = { twitch: 'youtube', youtube: 'twitch' };

export class AppError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const userPath = (uid) => `ovl_users/${uid}`;
const accountPath = (provider, id) => `ovl_accounts/${provider}_${String(id).replace(/[^A-Za-z0-9_-]/g, '')}`;
const tokenPath = (uid, provider) => `ovl_tokens/${uid}_${provider}`;
const DAY = 24 * 60 * 60 * 1000;

function publicAccount(profile, linkedAt) {
  return {
    id: profile.id,
    name: String(profile.name || '').slice(0, 80),
    login: String(profile.login || '').slice(0, 80),
    avatar: /^https:\/\//.test(profile.avatar || '') ? profile.avatar : '',
    channelId: profile.channelId || null,
    linkedAt,
  };
}

export function makeAccounts({ store, vault, now = () => Date.now() }) {
  const date = () => new Date(now());

  async function readTokens(uid, provider) {
    const doc = await store.get(tokenPath(uid, provider));
    return doc && doc.enc ? vault.open(doc.enc, 'token') : null;
  }

  // o Google só manda o token de renovação na primeira autorização: se não veio agora, guarda o anterior
  async function tokenWrite(uid, provider, tokens) {
    let refreshToken = tokens.refreshToken || null;
    if (!refreshToken) refreshToken = ((await readTokens(uid, provider)) || {}).refreshToken || null;
    return {
      op: 'set',
      path: tokenPath(uid, provider),
      data: {
        uid,
        provider,
        enc: await vault.seal({ accessToken: tokens.accessToken, refreshToken }, 'token'),
        scopes: tokens.scopes || [],
        expiresAt: new Date(tokens.expiresAt || now()),
        updatedAt: date(),
      },
    };
  }

  async function loginOrCreate(profile, tokens) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const mapping = await store.get(accountPath(profile.provider, profile.id));
      if (mapping) {
        const user = await store.get(userPath(mapping.uid));
        if (!user) throw new AppError('no_user', 500);
        const linkedAt = (user[profile.provider] && user[profile.provider].linkedAt) || date();
        // login comum pede menos permissões que as já dadas (ex.: chat): não troca o token bom por um menor
        const old = await store.get(tokenPath(mapping.uid, profile.provider));
        const oldTokens = old && (old.scopes || []).some((s) => !(tokens.scopes || []).includes(s)) ? await readTokens(mapping.uid, profile.provider) : null;
        const keepOld = Boolean(oldTokens && oldTokens.refreshToken);
        await store.commit([
          { op: 'merge', path: userPath(mapping.uid), data: { [profile.provider]: publicAccount(profile, linkedAt), updatedAt: date() } },
          ...(keepOld ? [] : [await tokenWrite(mapping.uid, profile.provider, tokens)]),
        ]);
        return mapping.uid;
      }
      const uid = randomToken(15);
      const user = { createdAt: date(), updatedAt: date(), twitch: null, youtube: null };
      user[profile.provider] = publicAccount(profile, date());
      try {
        await store.commit([
          { op: 'create', path: accountPath(profile.provider, profile.id), data: { uid, provider: profile.provider, createdAt: date() } },
          { op: 'create', path: userPath(uid), data: user },
          await tokenWrite(uid, profile.provider, tokens),
        ]);
        return uid;
      } catch (error) {
        if (!(error instanceof StoreConflict)) throw error;
        // outra aba criou o mesmo perfil ao mesmo tempo: tenta de novo como login
      }
    }
    throw new AppError('conflict', 409);
  }

  async function link(uid, profile, tokens) {
    const user = await store.get(userPath(uid));
    if (!user) throw new AppError('no_user', 404);
    const mapping = await store.get(accountPath(profile.provider, profile.id));
    if (mapping && mapping.uid !== uid) throw new AppError('already_linked', 409);
    const current = user[profile.provider];
    if (current && current.id !== profile.id) throw new AppError('provider_taken', 409);
    const writes = [];
    if (!mapping) writes.push({ op: 'create', path: accountPath(profile.provider, profile.id), data: { uid, provider: profile.provider, createdAt: date() } });
    writes.push({ op: 'merge', path: userPath(uid), data: { [profile.provider]: publicAccount(profile, (current && current.linkedAt) || date()), updatedAt: date() } });
    writes.push(await tokenWrite(uid, profile.provider, tokens));
    try {
      await store.commit(writes);
    } catch (error) {
      if (error instanceof StoreConflict) throw new AppError('already_linked', 409);
      throw error;
    }
  }

  async function unlink(uid, provider) {
    const user = await store.get(userPath(uid));
    if (!user) throw new AppError('no_user', 404);
    if (!user[provider]) throw new AppError('not_linked', 400);
    if (!user[OTHER[provider]]) throw new AppError('last_account', 400);
    const tokens = await readTokens(uid, provider);
    await store.commit([
      { op: 'delete', path: accountPath(provider, user[provider].id) },
      { op: 'delete', path: tokenPath(uid, provider) },
      { op: 'merge', path: userPath(uid), data: { [provider]: null, updatedAt: date() } },
    ]);
    return tokens;
  }

  async function me(uid) {
    const user = await store.get(userPath(uid));
    if (!user) return null;
    const main = user.twitch || user.youtube || {};
    const pub = (a) => (a ? { id: a.id, name: a.name, login: a.login, avatar: a.avatar, channelId: a.channelId, linkedAt: a.linkedAt } : null);
    return {
      uid,
      name: main.name || '',
      avatar: main.avatar || '',
      createdAt: user.createdAt,
      accounts: { twitch: pub(user.twitch), youtube: pub(user.youtube) },
    };
  }

  // ------------------------------------------------------------ sessões do site
  async function createSession(uid) {
    const token = randomToken(32);
    await store.commit([{
      op: 'create',
      path: `ovl_sessions/${await sha256Hex(token)}`,
      data: { uid, createdAt: date(), expiresAt: new Date(now() + SESSION_DAYS * DAY) },
    }]);
    return token;
  }

  async function getSession(token) {
    if (!token || token.length < 40 || token.length > 64) return null;
    const path = `ovl_sessions/${await sha256Hex(token)}`;
    const session = await store.get(path);
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= now()) {
      await store.commit([{ op: 'delete', path }]).catch(() => {});
      return null;
    }
    return session.uid;
  }

  async function deleteSession(token) {
    if (!token) return;
    await store.commit([{ op: 'delete', path: `ovl_sessions/${await sha256Hex(token)}` }]);
  }

  // ------------------------------------------------------------ volta do login (uso único)
  async function saveHandoff(data) {
    const code = randomToken(32);
    await store.commit([{
      op: 'create',
      path: `ovl_handoffs/${await sha256Hex(code)}`,
      data: { ...data, expiresAt: new Date(now() + HANDOFF_SECONDS * 1000) },
    }]);
    return code;
  }

  async function claimHandoff(code) {
    if (!code || code.length < 40 || code.length > 64) return null;
    const path = `ovl_handoffs/${await sha256Hex(code)}`;
    const data = await store.get(path);
    if (!data) return null;
    try {
      await store.commit([{ op: 'delete', path, mustExist: true }]);
    } catch (error) {
      if (error instanceof StoreConflict) return null; // já usado por outra requisição
      throw error;
    }
    if (new Date(data.expiresAt).getTime() <= now()) return null;
    return data;
  }

  // ------------------------------------------------------------ excluir tudo (LGPD)
  async function deleteAccount(uid) {
    const user = await store.get(userPath(uid));
    if (!user) throw new AppError('no_user', 404);
    const revoke = [];
    const writes = [];
    for (const provider of ['twitch', 'youtube']) {
      if (!user[provider]) continue;
      revoke.push({ provider, tokens: await readTokens(uid, provider) });
      writes.push({ op: 'delete', path: accountPath(provider, user[provider].id) });
      writes.push({ op: 'delete', path: tokenPath(uid, provider) });
    }
    for (const s of await store.queryEq('ovl_sessions', 'uid', uid, 400)) writes.push({ op: 'delete', path: `ovl_sessions/${s.id}` });
    writes.push({ op: 'delete', path: userPath(uid) });
    await store.commit(writes);
    return revoke;
  }

  return { loginOrCreate, link, unlink, me, readTokens, createSession, getSession, deleteSession, saveHandoff, claimHandoff, deleteAccount };
}
