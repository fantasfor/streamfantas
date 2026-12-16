/**
 * 0.11.2: moderadores / pessoas de confiança.
 *
 *   ovl_mods/{id}  { owner, provider, login, pid, cid, name, perms, addedAt, pkey, lkey, ckey }
 *
 * O dono adiciona pelo login da Twitch ("fantasfor") ou pelo @ / id do canal do YouTube.
 * Quando o id da plataforma é conhecido (Twitch: buscado na hora; senão: fixado no primeiro acesso),
 * a ligação passa a ser pelo id, então trocar de nome não passa a permissão para outra pessoa.
 *
 * As permissões são independentes; nenhuma dá acesso ao que é só do dono (contas, segredos, URLs do OBS,
 * arquivos, configurações de alertas/TTS/pontos, moderadores, exclusão de dados). Quem confere é o Worker.
 */
import { AppError } from './accounts.js';
import { randomToken } from './crypto.js';

export const MOD_PERMS = ['chat', 'alerts', 'points', 'shop', 'giveaway', 'poll', 'goals', 'commands', 'moderation'];
export const MAX_MODS = 30;

/** Canal em que a pessoa quer agir (cabeçalho X-Sf-Channel). '' = o próprio; 'invalid' = valor estranho (recusado). */
export function channelHeader(request) {
  const v = String(request.headers.get('X-Sf-Channel') || '').trim();
  return /^[A-Za-z0-9_-]{10,40}$/.test(v) ? v : (v ? 'invalid' : '');
}

/** Só as chaves conhecidas, todas booleanas. */
export function cleanPerms(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(MOD_PERMS.map((k) => [k, src[k] === true]));
}

/** Login limpo: Twitch "fantasfor"; YouTube "@handle" ou id do canal "UC..." (devolve { login, cid }). */
export function cleanLogin(provider, raw) {
  const s = String(raw || '').trim();
  if (provider === 'twitch') {
    const m = /^(?:https?:\/\/(?:www\.)?twitch\.tv\/)?@?([A-Za-z0-9_]{1,25})\/?$/.exec(s);
    return m ? { login: m[1].toLowerCase(), cid: '' } : null;
  }
  if (provider === 'youtube') {
    const url = /^(?:https?:\/\/(?:www\.)?youtube\.com\/)?(.+?)\/?$/.exec(s);
    const rest = url ? url[1] : s;
    const ch = /^(?:channel\/)?(UC[A-Za-z0-9_-]{22})$/.exec(rest);
    if (ch) return { login: '', cid: ch[1] };
    const h = /^@?([A-Za-z0-9._-]{3,30})$/.exec(rest);
    return h ? { login: `@${h[1].toLowerCase()}`, cid: '' } : null;
  }
  return null;
}

const normLogin = (provider, login) => {
  const s = String(login || '').trim().toLowerCase();
  if (!s) return '';
  return provider === 'youtube' ? (s.startsWith('@') ? s : `@${s}`) : s.replace(/^@/, '');
};

/** A conta da plataforma (do perfil do moderador) é a desta linha? */
export function rowMatches(row, acc) {
  if (!acc) return false;
  if (row.pid) return String(acc.id) === row.pid;
  if (row.cid) return Boolean(acc.channelId) && String(acc.channelId) === row.cid;
  return Boolean(row.login) && normLogin(row.provider, acc.login) === row.login;
}

export function makeMods({ store, accounts, now = () => Date.now(), lookupTwitch = null }) {
  const pub = (r) => ({ id: r.id, provider: r.provider, login: r.login || r.cid, name: r.name || r.login || r.cid, perms: cleanPerms(r.perms), linked: Boolean(r.pid), addedAt: r.addedAt });

  async function rows(owner) {
    const list = await store.queryEq('ovl_mods', 'owner', owner, MAX_MODS + 5);
    return list.map((x) => ({ id: x.id, ...x.data })).sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)));
  }

  async function list(owner) {
    return (await rows(owner)).map(pub);
  }

  async function add(owner, { provider, login, perms }) {
    if (!['twitch', 'youtube'].includes(provider)) throw new AppError('bad_provider', 400);
    const who = cleanLogin(provider, login);
    if (!who) throw new AppError('bad_login', 400);
    const existing = await rows(owner);
    if (existing.length >= MAX_MODS) throw new AppError('too_many_mods', 400);
    let pid = '';
    let name = who.login.replace(/^@/, '') || who.cid;
    if (provider === 'twitch' && lookupTwitch) {
      const u = await lookupTwitch(who.login).catch(() => null);
      if (u && u.id) { pid = String(u.id); name = u.name || name; }
    }
    const row = { provider, login: who.login, cid: who.cid, pid };
    // não dá para adicionar a si mesmo
    const me = await accounts.me(owner);
    if (me && rowMatches(row, me.accounts[provider])) throw new AppError('self', 400);
    if (existing.some((r) => r.provider === provider && ((pid && r.pid === pid) || (who.login && r.login === who.login) || (who.cid && r.cid === who.cid)))) {
      throw new AppError('already_mod', 409);
    }
    const id = randomToken(12);
    const data = {
      owner, provider, login: who.login, cid: who.cid, pid, name: String(name).slice(0, 80),
      perms: cleanPerms(perms), addedAt: new Date(now()).toISOString(),
      pkey: pid ? `${provider}:${pid}` : '', lkey: who.login ? `${provider}:${who.login}` : '', ckey: who.cid ? `${provider}:${who.cid}` : '',
    };
    await store.commit([{ op: 'create', path: `ovl_mods/${id}`, data }]);
    return pub({ id, ...data });
  }

  async function own(owner, id) {
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(String(id || ''))) throw new AppError('not_found', 404);
    const row = await store.get(`ovl_mods/${id}`);
    if (!row || row.owner !== owner) throw new AppError('not_found', 404); // de outro canal: como se não existisse
    return row;
  }

  async function update(owner, id, perms) {
    const row = await own(owner, id);
    await store.commit([{ op: 'merge', path: `ovl_mods/${id}`, data: { perms: cleanPerms(perms) } }]);
    return pub({ id, ...row, perms: cleanPerms(perms) });
  }

  async function remove(owner, id) {
    await own(owner, id);
    await store.commit([{ op: 'delete', path: `ovl_mods/${id}` }]);
  }

  async function removeAll(owner) {
    const list = await rows(owner);
    if (list.length) await store.commit(list.map((r) => ({ op: 'delete', path: `ovl_mods/${r.id}` })));
  }

  /** Fixa o id da plataforma na primeira vez que a pessoa entra (depois só vale o id). */
  async function pin(row, acc) {
    if (row.pid || !acc || !acc.id) return;
    const pid = String(acc.id);
    await store.commit([{ op: 'merge', path: `ovl_mods/${row.id}`, data: { pid, pkey: `${row.provider}:${pid}`, name: String(acc.name || row.name).slice(0, 80) } }]).catch(() => {});
  }

  /** Permissões do usuário modUid no canal owner (null se não for moderador de lá). */
  async function grantFor(owner, modUid) {
    if (!owner || !modUid || owner === modUid) return null;
    const me = await accounts.me(modUid);
    if (!me) return null;
    for (const row of await rows(owner)) {
      const acc = me.accounts[row.provider];
      if (!rowMatches(row, acc)) continue;
      await pin(row, acc);
      return cleanPerms(row.perms);
    }
    return null;
  }

  /** Canais em que este usuário é moderador: [{ owner, name, avatar, perms }]. */
  async function channelsOf(modUid) {
    const me = await accounts.me(modUid);
    if (!me) return [];
    const found = new Map();
    for (const provider of ['twitch', 'youtube']) {
      const acc = me.accounts[provider];
      if (!acc) continue;
      const keys = [
        ['pkey', `${provider}:${acc.id}`],
        ...(acc.login ? [['lkey', `${provider}:${normLogin(provider, acc.login)}`]] : []),
        ...(acc.channelId ? [['ckey', `${provider}:${acc.channelId}`]] : []),
      ];
      for (const [field, value] of keys) {
        for (const x of await store.queryEq('ovl_mods', field, value, 50)) {
          const row = { id: x.id, ...x.data };
          if (row.owner === modUid || found.has(row.owner) || !rowMatches(row, acc)) continue;
          await pin(row, acc);
          found.set(row.owner, cleanPerms(row.perms));
        }
      }
    }
    const out = [];
    for (const [owner, perms] of found) {
      const o = await accounts.me(owner).catch(() => null);
      if (o) out.push({ owner, name: o.name, avatar: o.avatar, perms });
    }
    return out;
  }

  return { list, add, update, remove, removeAll, grantFor, channelsOf };
}
