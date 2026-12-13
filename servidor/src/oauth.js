/**
 * OAuth com a Twitch e com o Google (YouTube). Só o servidor fala com estes endereços:
 * o client secret e os tokens nunca chegam ao navegador.
 *
 * Permissões mínimas na Fase 1:
 *   Twitch  -> nenhum escopo (só a identidade pública: id, login, nome, foto)
 *   YouTube -> openid + profile + youtube.readonly (para saber qual é o canal). Sem e-mail.
 * Os escopos de chat, alertas etc. serão pedidos só quando o streamer ligar cada recurso (Fases 2 e 3).
 */
import { b64urlToBytes } from './crypto.js';

export const PROVIDERS = {
  twitch: {
    label: 'Twitch',
    authorizeUrl: 'https://id.twitch.tv/oauth2/authorize',
    tokenUrl: 'https://id.twitch.tv/oauth2/token',
    revokeUrl: 'https://id.twitch.tv/oauth2/revoke',
    // 0.10.7: o login já pede ler/enviar no chat e os avisos dos alertas, para tudo ligar sozinho na primeira entrada
    // (são as mesmas permissões que antes eram pedidas pelos botões "Autorizar")
    scopes: ['user:read:chat', 'user:bot', 'channel:bot', 'user:write:chat',
      'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'moderator:read:chatters'],
    pkce: false, // a Twitch não usa PKCE: a proteção é o state + o client secret
    idKey: 'TWITCH_CLIENT_ID',
    secretKey: 'TWITCH_CLIENT_SECRET',
    // permissões extras, pedidas só quando o streamer liga o recurso (autorização incremental)
    perms: {
      chat: ['user:read:chat', 'user:bot', 'channel:bot', 'user:write:chat'],
      // a Twitch troca o token inteiro: "alerts" repete os do chat para não perder o chat ao autorizar os alertas
      alerts: ['user:read:chat', 'user:bot', 'channel:bot', 'user:write:chat',
        'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'moderator:read:chatters'],
    },
  },
  youtube: {
    label: 'YouTube',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scopes: ['openid', 'profile', 'https://www.googleapis.com/auth/youtube.readonly'],
    pkce: true,
    idKey: 'GOOGLE_CLIENT_ID',
    secretKey: 'GOOGLE_CLIENT_SECRET',
    // ler o chat usa o youtube.readonly do login; enviar mensagem precisa do force-ssl (opcional)
    perms: {
      send: ['https://www.googleapis.com/auth/youtube.force-ssl'],
    },
  },
};

/** Escopos de um pedido: os do login + os da permissão extra (se existir). */
export function scopesFor(name, perm) {
  const p = PROVIDERS[name];
  return [...new Set([...p.scopes, ...((perm && p.perms[perm]) || [])])]; // 0.10.7: sem repetir os do login
}

export class OAuthError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

/** Valor de configuração sem espaços/quebras de linha que às vezes vêm ao colar o segredo no terminal. */
const cfg = (env, key) => String(env[key] || '').trim();

export function providerConfigured(env, name) {
  const p = PROVIDERS[name];
  return Boolean(p && cfg(env, p.idKey) && cfg(env, p.secretKey));
}

/** Endereço da tela de autorização da plataforma. */
export function authorizeUrl(env, name, { redirectUri, state, codeChallenge, forceVerify = false, perm = null }) {
  const p = PROVIDERS[name];
  const q = new URLSearchParams({
    client_id: cfg(env, p.idKey),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopesFor(name, perm).join(' '),
    state,
  });
  if (name === 'twitch' && forceVerify) q.set('force_verify', 'true');
  if (name === 'youtube') {
    q.set('access_type', 'offline'); // token de renovação, para ler o chat nas próximas fases
    q.set('include_granted_scopes', 'true');
    q.set('prompt', forceVerify ? 'select_account consent' : 'select_account');
  }
  if (p.pkce) {
    q.set('code_challenge', codeChallenge);
    q.set('code_challenge_method', 'S256');
  }
  return `${p.authorizeUrl}?${q.toString()}`;
}

async function readJson(res) {
  return res.json().catch(() => ({}));
}

/** Troca o código da volta por tokens. */
export async function exchangeCode(env, name, { code, redirectUri, codeVerifier }, fetchFn) {
  const p = PROVIDERS[name];
  const body = new URLSearchParams({
    client_id: cfg(env, p.idKey),
    client_secret: cfg(env, p.secretKey),
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  if (p.pkce) body.set('code_verifier', codeVerifier);
  const res = await fetchFn(p.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
  });
  const data = await readJson(res);
  if (!res.ok || !data.access_token) throw new OAuthError('token_exchange', `${p.label}: troca do código falhou (${res.status})`);
  const scopes = Array.isArray(data.scope) ? data.scope : String(data.scope || '').split(' ').filter(Boolean);
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scopes,
    idToken: data.id_token || null,
  };
}

function decodeJwtPayload(jwt) {
  const part = String(jwt || '').split('.')[1];
  if (!part) throw new OAuthError('id_token', 'id_token ausente');
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
}

/**
 * Busca quem é a pessoa, já no formato do site:
 *   { provider, id, name, login, avatar, channelId }
 */
export async function fetchIdentity(env, name, tokens, fetchFn, now = Date.now()) {
  if (name === 'twitch') {
    const res = await fetchFn('https://api.twitch.tv/helix/users', {
      headers: { Authorization: `Bearer ${tokens.accessToken}`, 'Client-Id': cfg(env, 'TWITCH_CLIENT_ID') },
    });
    const data = await readJson(res);
    const user = res.ok && data.data && data.data[0];
    if (!user || !user.id) throw new OAuthError('profile', 'Twitch: não foi possível ler o perfil');
    return {
      provider: 'twitch',
      id: String(user.id),
      name: user.display_name || user.login,
      login: user.login,
      avatar: user.profile_image_url || '',
      channelId: String(user.id),
    };
  }

  // Google: o id_token veio direto do endpoint de token do Google, por HTTPS, então dá para confiar no
  // conteúdo sem conferir a assinatura (OpenID Connect, seção 3.1.3.7). Conferimos destino, emissor e validade.
  const claims = decodeJwtPayload(tokens.idToken);
  if (claims.aud !== cfg(env, 'GOOGLE_CLIENT_ID')) throw new OAuthError('id_token', 'id_token de outro app');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) throw new OAuthError('id_token', 'emissor inválido');
  if (!(claims.exp * 1000 > now)) throw new OAuthError('id_token', 'id_token vencido');
  if (!claims.sub) throw new OAuthError('id_token', 'id_token sem usuário');

  // canal do YouTube (1 unidade de cota); quem não tem canal entra mesmo assim
  let channel = null;
  const res = await fetchFn('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
  });
  if (res.ok) {
    const data = await readJson(res);
    channel = (data.items && data.items[0]) || null;
  }
  const snippet = (channel && channel.snippet) || {};
  const thumbs = snippet.thumbnails || {};
  return {
    provider: 'youtube',
    id: String(claims.sub),
    name: snippet.title || claims.name || 'YouTube',
    login: snippet.customUrl || '',
    avatar: (thumbs.default && thumbs.default.url) || claims.picture || '',
    channelId: channel ? String(channel.id) : null,
  };
}

/** Revoga o token na plataforma (ao desvincular ou excluir a conta). Erros são ignorados. */
export async function revokeToken(env, name, token, fetchFn) {
  if (!token) return;
  const p = PROVIDERS[name];
  try {
    if (name === 'twitch') {
      await fetchFn(p.revokeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: cfg(env, p.idKey), token }).toString(),
      });
    } else {
      await fetchFn(p.revokeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
      });
    }
  } catch (error) {
    // revogar é cortesia: o token é apagado do nosso lado de qualquer jeito
  }
}
