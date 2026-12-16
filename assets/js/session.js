// Sessão do site e login pelo servidor (OAuth feito no Worker).
//
// Como funciona o "Entrar com Twitch/YouTube":
//  1. o site cria um segredo (verifier PKCE) que fica só nesta aba (sessionStorage) e manda ao servidor
//     apenas o "desafio" (o hash dele);
//  2. o servidor leva você à Twitch/Google e, na volta, devolve ao site um código de uso único em #entrar?codigo=...;
//  3. o site troca o código + o verifier por um token de sessão do site. Os tokens da Twitch/Google ficam no servidor.
import { API_BASE } from './config.js';

const TOKEN_KEY = 'ovl_session';
const PKCE_KEY = 'ovl_pkce';

let meCache = null;

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}

function setToken(token) {
  try { localStorage.setItem(TOKEN_KEY, token); } catch (e) { /* armazenamento bloqueado */ }
}

function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignora */ }
  try { sessionStorage.removeItem(CH_KEY); } catch (e) { /* ignora */ }
  meCache = null;
}

// ------------------------------------------------------------------ 0.11.2: moderador em outro canal
// Só nesta aba (sessionStorage). O servidor confere tudo de novo a cada pedido; isto só ajusta a tela.
const CH_KEY = 'sf_channel';

/** Canal em que estou agindo como moderador: { owner, name, perms } ou null (o meu). */
export function getChannel() {
  try {
    const c = JSON.parse(sessionStorage.getItem(CH_KEY) || 'null');
    return c && /^[A-Za-z0-9_-]{10,40}$/.test(c.owner || '') ? c : null;
  } catch (e) { return null; }
}

export function setChannel(ch) {
  try {
    if (ch) sessionStorage.setItem(CH_KEY, JSON.stringify({ owner: ch.owner, name: String(ch.name || ''), perms: ch.perms || {} }));
    else sessionStorage.removeItem(CH_KEY);
  } catch (e) { /* armazenamento bloqueado */ }
  changed();
}

function changed() {
  window.dispatchEvent(new CustomEvent('session-change'));
}

/** Chamada à API. Devolve { ok, status, data }. status 0 = servidor fora do ar. */
export async function api(path, { method = 'GET', body, raw } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const ch = path.startsWith('/api/auth/') ? null : getChannel(); // 0.11.2
  if (ch) headers['X-Sf-Channel'] = ch.owner;
  if (raw) headers['Content-Type'] = 'application/octet-stream'; // arquivo (Fase 6)
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, { method, headers, body: raw || (body !== undefined ? JSON.stringify(body) : undefined), cache: 'no-store' });
  } catch (e) {
    return { ok: false, status: 0, data: { error: 'offline' } };
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && ch && data.error === 'forbidden') data.error = 'mod_forbidden'; // 0.11.2
  if (res.status === 401 && token) {
    clearToken();
    changed();
  }
  return { ok: res.ok, status: res.status, data };
}

/** Perfil de quem está logado (ou null). { me } | { me: null, offline: true } */
export async function loadMe({ force = false } = {}) {
  if (!getToken()) return { me: null };
  if (meCache && !force) return { me: meCache };
  const r = await api('/api/me');
  if (r.status === 0) return { me: null, offline: true };
  meCache = r.ok ? r.data.me : null;
  return { me: meCache };
}

export function setMe(me) {
  meCache = me;
  changed();
}

// ------------------------------------------------------------------ PKCE no navegador
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function canUseOAuth() {
  return Boolean(window.isSecureContext && window.crypto && crypto.subtle);
}

async function newPkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge: b64url(hash) };
}

/**
 * Vai para a Twitch/Google. mode = 'login' | 'link'. Em caso de erro, devolve { error }.
 * perm = permissão extra (ex.: 'chat' da Twitch, 'send' do YouTube); back = página para voltar depois (ex.: 'multichat').
 */
export async function startOAuth(provider, mode = 'login', { perm = '', back = '' } = {}) {
  if (!canUseOAuth()) return { error: 'insecure' };
  const { verifier, challenge } = await newPkce();
  const q = new URLSearchParams({ mode, challenge, return: `${location.origin}${location.pathname}` });
  if (perm) q.set('perm', perm);
  if (mode === 'link') {
    const r = await api('/api/auth/link-ticket', { method: 'POST', body: { provider, challenge } });
    if (!r.ok) return { error: r.data.error || 'offline' };
    q.set('ticket', r.data.ticket);
  }
  try {
    sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, provider, mode, back: /^[a-z-]{2,20}$/.test(back) ? back : '', at: Date.now() }));
  } catch (e) {
    return { error: 'insecure' };
  }
  location.assign(`${API_BASE}/auth/${provider}/start?${q.toString()}`);
  return {};
}

/** Volta do login: troca o código pelo token de sessão (ou conclui o vínculo). */
export async function finishOAuth(code) {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null');
    sessionStorage.removeItem(PKCE_KEY);
  } catch (e) { /* ignora */ }
  if (!saved || !saved.verifier || Date.now() - saved.at > 15 * 60 * 1000) return { error: 'state' };
  const r = await api('/api/auth/exchange', { method: 'POST', body: { code, verifier: saved.verifier } });
  if (!r.ok) return { error: r.data.error || 'offline', provider: saved.provider, back: saved.back };
  if (r.data.token) setToken(r.data.token);
  setMe(r.data.me);
  return { ok: true, mode: r.data.mode, provider: r.data.provider, back: saved.back };
}

/** Só no teste local (servidor com DEV_LOGIN=1): entra como "Streamer de teste", sem Twitch/Google. */
export async function devLogin() {
  const r = await api('/api/auth/dev-login', { method: 'POST' });
  if (r.ok) {
    setToken(r.data.token);
    setMe(r.data.me);
  }
  return r;
}

export async function logout() {
  if (getToken()) await api('/api/auth/logout', { method: 'POST' });
  clearToken();
  changed();
}

export async function unlink(provider) {
  const r = await api('/api/accounts/unlink', { method: 'POST', body: { provider } });
  if (r.ok) setMe(r.data.me);
  return r;
}

export async function deleteAccount() {
  const r = await api('/api/account/delete', { method: 'POST', body: { confirm: 'EXCLUIR' } });
  if (r.ok) {
    clearToken();
    changed();
  }
  return r;
}
