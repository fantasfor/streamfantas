/**
 * StreamFantas — servidor (Cloudflare Worker "streamfantas-api").
 *
 * Segredos (nunca no código; `npx.cmd wrangler secret put NOME`):
 *   OVL_SECRET                segredo longo e aleatório; dele saem as chaves de cifra (src/crypto.js)
 *   TWITCH_CLIENT_ID          app em dev.twitch.tv
 *   TWITCH_CLIENT_SECRET
 *   GOOGLE_CLIENT_ID          cliente OAuth "Aplicativo da Web" no Google Cloud
 *   GOOGLE_CLIENT_SECRET
 *   FIREBASE_SERVICE_ACCOUNT  JSON da conta de serviço do Firebase (gdmbot-141e7)
 * Variáveis comuns (wrangler.toml): ALLOWED_ORIGINS, SITE_URL.
 * Teste local sem Firebase: DEV_MEMORY_STORE = "1" no arquivo .dev.vars (os dados somem ao reiniciar).
 *
 * Rotas:
 *   GET  /auth/{twitch|youtube}/start     vai para a tela de autorização (login ou vínculo)
 *   GET  /auth/{twitch|youtube}/callback  volta da plataforma -> site (#entrar?codigo=...)
 *   POST /api/auth/exchange               código + verifier PKCE -> sessão (ou conclui o vínculo)
 *   POST /api/auth/link-ticket            bilhete curto para vincular a outra conta
 *   POST /api/auth/logout                 apaga a sessão
 *   GET  /api/me                          perfil e contas vinculadas
 *   POST /api/accounts/unlink             desvincula uma conta (precisa sobrar uma)
 *   POST /api/account/delete              exclui o perfil inteiro
 *   GET  /api/health                      o que está configurado (sem mostrar segredos)
 *   Fase 2 (tempo real, overlays, multichat, webhook da Twitch): ver src/realtime.js
 * Durable Object: classe Canal (fim deste arquivo; lógica em src/canal.js). Variável YT_DAILY_BUDGET.
 */
import { makeVault, pkceChallenge, randomToken, timingSafeEqual, PKCE_RE } from './crypto.js';
import { MemoryStore } from './memory-store.js';
import { createFirestore } from './firestore.js';
import { PROVIDERS, OAuthError, providerConfigured, authorizeUrl, exchangeCode, fetchIdentity, revokeToken } from './oauth.js';
import { makeAccounts, AppError } from './accounts.js';
import { makeRealtime } from './realtime.js';
import { channelHeader } from './mods.js'; // 0.11.2
import { makeTokens } from './tokens.js';
import { CanalCore } from './canal.js';
import { makeCanalDeps } from './canal-deps.js';
import { makeRateLimiter, bucketFor } from './ratelimit.js';
import { handleSpeech, azureOn } from './speech.js';

const STATE_SECONDS = 600;
const TICKET_SECONDS = 300;
const DEFAULT_SITE = 'https://fantasfor.github.io/streamfantas/';
const globalFetch = (...args) => globalThis.fetch(...args);
// um por instância do Worker (createApp roda a cada pedido; o limite precisa sobreviver entre eles)
const sharedLimiter = makeRateLimiter();

// ------------------------------------------------------------------ utilidades HTTP
export function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || 'https://fantasfor.github.io')
    .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
}

function corsHeaders(env, request) {
  const origin = request.headers.get('Origin');
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Sf-Channel', // 0.11.2: canal escolhido (moderador)
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...extra },
  });
}

function redirect(location, extra = {}) {
  return new Response(null, { status: 302, headers: { Location: location, ...SECURITY_HEADERS, ...extra } });
}

function htmlError(message, status = 400) {
  const safe = String(message).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
  return new Response(`<!doctype html><meta charset="utf-8"><title>StreamFantas</title>
<body style="background:#0b0a09;color:#f3efe8;font-family:sans-serif;padding:40px"><h1>StreamFantas</h1><p>${safe}</p></body>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", ...SECURITY_HEADERS },
  });
}

function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
}

function cookie(name, value, url, maxAge) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/auth/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/** Endereço de volta: só para origens permitidas (sem redirecionamento aberto). Tira o # que vier. */
export function safeReturnUrl(env, value) {
  try {
    const url = new URL(String(value || ''));
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    if (!allowedOrigins(env).includes(url.origin)) return null;
    url.hash = '';
    return url.toString();
  } catch (error) {
    return null;
  }
}

const backToSite = (returnTo, params) => `${returnTo}#entrar?${new URLSearchParams(params).toString()}`;

function bearer(request) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,128})$/.exec(request.headers.get('Authorization') || '');
  return m ? m[1] : '';
}

async function readBody(request, max = 4096) {
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return {};
  const text = await request.text();
  if (text.length > max) throw new AppError('body_too_large', 413);
  try {
    return JSON.parse(text || '{}');
  } catch (error) {
    throw new AppError('bad_json', 400);
  }
}

// ------------------------------------------------------------------ banco
let memoryStore = null;

function parseServiceAccount(env) {
  let text = env.FIREBASE_SERVICE_ACCOUNT || '';
  if (!text && env.FIREBASE_SERVICE_ACCOUNT_B64) {
    try { text = new TextDecoder().decode(Uint8Array.from(atob(env.FIREBASE_SERVICE_ACCOUNT_B64.trim()), (c) => c.charCodeAt(0))); } catch (error) { text = ''; }
  }
  try {
    const account = text ? JSON.parse(text) : null;
    return account && account.client_email && account.private_key && account.project_id ? account : null;
  } catch (error) {
    return null;
  }
}

let firestoreCache = null;
function defaultStore(env) {
  const account = parseServiceAccount(env);
  if (account) {
    if (!firestoreCache || firestoreCache.email !== account.client_email) {
      firestoreCache = { email: account.client_email, store: createFirestore(account) };
    }
    return { store: firestoreCache.store, kind: 'firestore' };
  }
  if (env.DEV_MEMORY_STORE === '1') {
    memoryStore = memoryStore || new MemoryStore();
    return { store: memoryStore, kind: 'memory' };
  }
  return { store: null, kind: 'missing' };
}

// ------------------------------------------------------------------ aplicação
/**
 * createApp({ env, store, fetchFn, now }) -> { fetch(request) }
 * Os testes passam um banco em memória e um fetch falso; em produção vem tudo do env.
 */
export function createApp({ env, store, storeKind = 'custom', fetchFn = globalFetch, now = () => Date.now(), limiter = sharedLimiter, waitUntil }) {
  let vault = null;
  let vaultError = null;
  try {
    vault = makeVault(String(env.OVL_SECRET || '').trim(), { now });
  } catch (error) {
    vaultError = error;
  }
  const accounts = store && vault ? makeAccounts({ store, vault, now }) : null;
  const realtime = accounts ? makeRealtime({
    env, store, storeKind, vault, accounts, fetchFn, now,
    sessionUid: (request) => sessionUid(request),
    rawSessionUid: (request) => rawSessionUid(request), // 0.11.2: moderadores
    readBody, json, allowedOrigins: allowedOrigins(env),
    waitUntil, // 0.10.7: conferência da Twitch depois de responder
  }) : null;

  function requireReady() {
    if (!vault) throw new AppError('server_secret_missing', 503);
    if (!accounts) throw new AppError('server_store_missing', 503);
  }

  /** Quem está logado, sem olhar o canal escolhido. */
  async function rawSessionUid(request) {
    const uid = await accounts.getSession(bearer(request));
    if (!uid) throw new AppError('unauthorized', 401);
    return uid;
  }

  /**
   * Quem está logado, para rotas SÓ DO DONO. 0.11.2: se o pedido vier "como moderador" de outro canal
   * (cabeçalho X-Sf-Channel diferente do próprio), recusa com 403. As rotas que moderadores podem usar
   * passam por realtime (actingUid), que confere a permissão de cada uma.
   */
  async function sessionUid(request) {
    const uid = await rawSessionUid(request);
    const ch = channelHeader(request);
    if (ch && ch !== uid) throw new AppError('forbidden', 403);
    return uid;
  }

  // ---------------------------------------------------------------- /auth/{provider}/start
  async function authStart(request, url, provider) {
    const q = url.searchParams;
    const returnTo = safeReturnUrl(env, q.get('return'));
    if (!returnTo) return htmlError('Endereço de volta não permitido.');
    if (!vault || !accounts) return redirect(backToSite(returnTo, { erro: 'server_not_ready' }));
    if (!providerConfigured(env, provider)) return redirect(backToSite(returnTo, { erro: 'provider_not_configured', p: provider }));
    const mode = q.get('mode') === 'link' ? 'link' : 'login';
    const challenge = q.get('challenge') || '';
    if (!PKCE_RE.test(challenge)) return redirect(backToSite(returnTo, { erro: 'bad_request' }));

    // permissão extra (ex.: chat da Twitch): só no modo vínculo, só as listadas em PROVIDERS
    const permRaw = q.get('perm') || '';
    const perm = mode === 'link' && PROVIDERS[provider].perms && PROVIDERS[provider].perms[permRaw] ? permRaw : null;

    let uid = null;
    if (mode === 'link') {
      const ticket = await vault.open(q.get('ticket') || '', 'ticket');
      if (!ticket || ticket.provider !== provider || !timingSafeEqual(ticket.challenge, challenge)) {
        return redirect(backToSite(returnTo, { erro: 'link_expired' }));
      }
      uid = ticket.uid;
    }

    const state = randomToken(24);
    const verifier = randomToken(48);
    const sealed = await vault.seal({ state, verifier, provider, mode, uid, challenge, returnTo }, 'state', STATE_SECONDS);
    const location = authorizeUrl(env, provider, {
      redirectUri: `${url.origin}/auth/${provider}/callback`,
      state,
      codeChallenge: await pkceChallenge(verifier),
      forceVerify: mode === 'link',
      perm,
    });
    return redirect(location, { 'Set-Cookie': cookie(`ovl_oauth_${provider}`, sealed, url, STATE_SECONDS) });
  }

  // ---------------------------------------------------------------- /auth/{provider}/callback
  async function authCallback(request, url, provider) {
    const clear = { 'Set-Cookie': cookie(`ovl_oauth_${provider}`, '', url, 0) };
    if (!vault || !accounts) return htmlError('Servidor ainda não configurado.', 503);
    const saved = await vault.open(readCookie(request, `ovl_oauth_${provider}`), 'state');
    if (!saved || saved.provider !== provider) {
      const site = safeReturnUrl(env, env.SITE_URL || DEFAULT_SITE);
      return site ? redirect(backToSite(site, { erro: 'state' }), clear) : htmlError('O login expirou. Volte ao site e tente de novo.');
    }
    const q = url.searchParams;
    if (!timingSafeEqual(q.get('state') || '', saved.state)) return redirect(backToSite(saved.returnTo, { erro: 'state' }), clear);
    if (q.get('error')) return redirect(backToSite(saved.returnTo, { erro: 'denied' }), clear);
    const code = q.get('code');
    if (!code) return redirect(backToSite(saved.returnTo, { erro: 'bad_request' }), clear);

    try {
      const tokens = await exchangeCode(env, provider, {
        code,
        redirectUri: `${url.origin}/auth/${provider}/callback`,
        codeVerifier: saved.verifier,
      }, fetchFn);
      const profile = await fetchIdentity(env, provider, tokens, fetchFn, now());
      // nada é gravado no perfil ainda: só quando o site provar que é ele (verifier PKCE) em /api/auth/exchange
      const handoff = await accounts.saveHandoff({
        mode: saved.mode,
        provider,
        uid: saved.uid || null,
        challenge: saved.challenge,
        profile,
        enc: await vault.seal({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
          scopes: tokens.scopes,
        }, 'handoff'),
      });
      return redirect(backToSite(saved.returnTo, { codigo: handoff, p: provider }), clear);
    } catch (error) {
      console.error('OVL_CALLBACK', provider, error && error.message);
      const code = error instanceof OAuthError ? 'provider_error' : 'server_error';
      return redirect(backToSite(saved.returnTo, { erro: code, p: provider }), clear);
    }
  }

  // ---------------------------------------------------------------- API
  const api = {
    async 'POST /api/auth/exchange'(request) {
      const body = await readBody(request);
      const verifier = String(body.verifier || '');
      if (!PKCE_RE.test(verifier)) throw new AppError('bad_request', 400);
      const handoff = await accounts.claimHandoff(String(body.code || ''));
      if (!handoff) throw new AppError('invalid_code', 400);
      if (!timingSafeEqual(await pkceChallenge(verifier), handoff.challenge)) throw new AppError('invalid_code', 400);
      const tokens = await vault.open(handoff.enc, 'handoff');
      if (!tokens) throw new AppError('invalid_code', 400);

      if (handoff.mode === 'link') {
        const uid = await sessionUid(request);
        if (uid !== handoff.uid) throw new AppError('forbidden', 403);
        await accounts.link(uid, handoff.profile, tokens);
        return json({ ok: true, mode: 'link', provider: handoff.provider, me: await accounts.me(uid) });
      }
      const uid = await accounts.loginOrCreate(handoff.profile, tokens);
      const token = await accounts.createSession(uid);
      return json({ ok: true, mode: 'login', provider: handoff.provider, token, me: await accounts.me(uid) });
    },

    async 'POST /api/auth/link-ticket'(request) {
      const uid = await sessionUid(request);
      const body = await readBody(request);
      const provider = String(body.provider || '');
      if (!PROVIDERS[provider]) throw new AppError('bad_provider', 400);
      if (!PKCE_RE.test(String(body.challenge || ''))) throw new AppError('bad_request', 400);
      if (!providerConfigured(env, provider)) throw new AppError('provider_not_configured', 503);
      const ticket = await vault.seal({ uid, provider, challenge: body.challenge }, 'ticket', TICKET_SECONDS);
      return json({ ok: true, ticket });
    },

    async 'POST /api/auth/logout'(request) {
      await accounts.deleteSession(bearer(request));
      return json({ ok: true });
    },

    async 'GET /api/me'(request) {
      const uid = await rawSessionUid(request); // 0.11.2: o painel do moderador também lê o próprio perfil
      const me = await accounts.me(uid);
      if (!me) throw new AppError('unauthorized', 401);
      return json({ ok: true, me });
    },

    async 'POST /api/accounts/unlink'(request) {
      const uid = await sessionUid(request);
      const provider = String((await readBody(request)).provider || '');
      if (!PROVIDERS[provider]) throw new AppError('bad_provider', 400);
      await realtime.onUnlink(uid, provider).catch((e) => console.error('OVL_UNLINK_RT', e && e.message));
      const tokens = await accounts.unlink(uid, provider);
      if (tokens) await revokeToken(env, provider, tokens.refreshToken || tokens.accessToken, fetchFn);
      return json({ ok: true, me: await accounts.me(uid) });
    },

    async 'POST /api/account/delete'(request) {
      const uid = await sessionUid(request);
      if ((await readBody(request)).confirm !== 'EXCLUIR') throw new AppError('confirm_required', 400);
      await realtime.onDeleteAccount(uid);
      const revoke = await accounts.deleteAccount(uid);
      for (const r of revoke) if (r.tokens) await revokeToken(env, r.provider, r.tokens.refreshToken || r.tokens.accessToken, fetchFn);
      return json({ ok: true });
    },
  };

  function health() {
    return json({
      ok: Boolean(vault && accounts && providerConfigured(env, 'twitch') && providerConfigured(env, 'youtube')),
      servico: 'streamfantas-api',
      fase: 11.2, // 0.11.2: moderadores com permissões por pessoa (cabeçalho X-Sf-Channel, conferido no servidor; rotas /api/mods). 0.11.1: quem não ganha pontos (bots, dono, mods, VIPs, subs, lista) e aba Ranking (/api/points/ranking). 0.11.0: valida borda nas letras, barra do chat, visual do total. 0.10.8: guarda "Sem som" (noSound) nos alertas. 0.10.7: chat e alertas da Twitch ligam sozinhos (e assinam de novo se caírem), login da Twitch já pede essas permissões, chat do YouTube começa sozinho quando a live abre, !tts da aba TTS vence item da loja. 0.10.6: vozes locais (Piper) aceitas nas configurações e lista das vozes em uso para o OBS; alerta próprio de resub (com sequência). 0.10.5: ritmo variado nos minigames (fo-games-4), imagens das insígnias do canal, confirmação com qualquer mensagem, mais vozes (e vozes com nome da Azure, desligadas sem a chave). 0.10.4: velocidade da fala, voz da frase por alerta, confirmação de presença no sorteio. 0.10.2: frase falada nos alertas (ttsText). 0.10.1: vozes do TTS pelo servidor (rota /tts). 0.10.0: vídeo nos alertas, TTS pago, loja com TTS/minigame
      tempoReal: env.CANAL ? 'ok' : 'faltando o Durable Object CANAL (wrangler.toml)',
      segredo: vault ? 'ok' : 'faltando OVL_SECRET (mínimo 32 caracteres)',
      banco: storeKind,
      twitch: providerConfigured(env, 'twitch') ? 'ok' : 'faltando TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET',
      youtube: providerConfigured(env, 'youtube') ? 'ok' : 'faltando GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET',
      origens: allowedOrigins(env),
      vozesComNome: azureOn(env) ? 'ok (Azure)' : 'desligadas (sem AZURE_SPEECH_KEY / AZURE_SPEECH_REGION)', // 0.10.5
    });
  }

  return {
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, '') || '/';

      const bucket = request.method === 'OPTIONS' ? null : bucketFor(path);
      if (bucket) {
        const rl = limiter(request.headers.get('CF-Connecting-IP') || '', bucket);
        if (!rl.ok) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': String(rl.retryAfter), ...corsHeaders(env, request) });
      }

      const auth = /^\/auth\/(twitch|youtube)\/(start|callback)$/.exec(path);
      if (auth && request.method === 'GET') {
        try {
          return auth[2] === 'start' ? await authStart(request, url, auth[1]) : await authCallback(request, url, auth[1]);
        } catch (error) {
          console.error('OVL_AUTH', error && error.message);
          return htmlError('Erro no login. Tente de novo.', 500);
        }
      }

      // 0.10.1: áudio das vozes online do TTS (público, como os arquivos /m/; limite por IP no bucket 'tts')
      if (path === '/tts' || path === '/tts/info') {
        try {
          return await handleSpeech(request, url, { fetchFn, env });
        } catch (error) {
          console.error('OVL_TTS', error && error.message);
          return json({ ok: false, error: 'server_error' }, 500);
        }
      }

      // webhook da Twitch, WebSocket e arquivos públicos (/m/...): fora do /api (sem CORS; cada um confere o que precisa)
      if ((path === '/eventsub' && request.method === 'POST') || (path === '/ws' && request.method === 'GET') || path.startsWith('/m/')) {
        if (!realtime) return json({ ok: false, error: 'server_not_ready' }, 503);
        try {
          return (await realtime.handle(request, url, path)) || json({ ok: false, error: 'not_found' }, 404);
        } catch (error) {
          if (error instanceof AppError) return json({ ok: false, error: error.code }, error.status);
          console.error('OVL_RT', path, error && error.message);
          return json({ ok: false, error: 'server_error' }, 500);
        }
      }

      if (path.startsWith('/api/')) {
        const cors = corsHeaders(env, request);
        const origin = request.headers.get('Origin');
        if (origin && !cors['Access-Control-Allow-Origin']) return json({ ok: false, error: 'origin_not_allowed' }, 403);
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        if (path === '/api/health') return health();
        const handler = api[`${request.method} ${path}`];
        try {
          requireReady();
          if (handler) return withHeaders(await handler(request), cors);
          const res = await realtime.handle(request, url, path);
          if (!res) return json({ ok: false, error: 'not_found' }, 404, cors);
          return withHeaders(res, cors);
        } catch (error) {
          if (error instanceof AppError) return json({ ok: false, error: error.code }, error.status, cors);
          console.error('OVL_API', path, error && error.message);
          return json({ ok: false, error: 'server_error' }, 500, cors);
        }
      }

      if (path === '/') return json({ ok: true, servico: 'streamfantas-api', erroSegredo: vaultError ? true : undefined });
      return json({ ok: false, error: 'not_found' }, 404);
    },
  };
}

function withHeaders(response, extra) {
  for (const [k, v] of Object.entries(extra)) response.headers.set(k, v);
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const { store, kind } = defaultStore(env);
    const waitUntil = ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : undefined;
    return createApp({ env, store, storeKind: kind, waitUntil }).fetch(request);
  },
};

/** Durable Object "Canal" (um por streamer). A lógica fica em src/canal.js (CanalCore), testada sem a Cloudflare. */
export class Canal {
  constructor(ctx, env) {
    const { store } = defaultStore(env);
    let tokens = null;
    try {
      const vault = makeVault(String(env.OVL_SECRET || '').trim());
      if (store) tokens = makeTokens({ store, vault, env, fetchFn: globalFetch });
    } catch (error) {
      tokens = null;
    }
    this.core = new CanalCore(ctx, makeCanalDeps({ env, store, tokens, fetchFn: globalFetch }));
  }

  fetch(request) { return this.core.fetch(request); }
  alarm() { return this.core.alarm(); }
  webSocketMessage(ws, message) { return this.core.webSocketMessage(ws, message); }
  webSocketClose(ws, code) { return this.core.webSocketClose(ws, code); }
}
