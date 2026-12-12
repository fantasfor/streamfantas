/**
 * Limite de pedidos por IP (janela fixa de 1 minuto), na memória de cada instância do Worker.
 * Não é um limite global exato (a Cloudflare roda várias instâncias), mas segura abuso de um único endereço
 * sem custo e sem banco. Sem o cabeçalho CF-Connecting-IP (PC e testes) não limita.
 */
export const LIMITS = {
  auth: 30, // login, troca do código, bilhete de vínculo, conexão do OBS
  ws: 60, // abrir WebSocket
  api: 300, // o resto da API (o painel faz vários pedidos por página)
  upload: 20, // envio de arquivos (Fase 6)
  media: 600, // arquivos públicos /m/... (o OBS carrega imagens e sons)
  tts: 120, // 0.10.1: áudio das vozes online (/tts); cada mensagem longa vira 1 a 2 pedidos
};

const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;

export function makeRateLimiter({ now = () => Date.now(), limits = LIMITS } = {}) {
  const hits = new Map();

  function sweep(t) {
    for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
    // ainda cheio (ataque com muitos IPs): começa do zero em vez de crescer sem fim
    if (hits.size > MAX_KEYS) hits.clear();
  }

  /** -> { ok, retryAfter } */
  return function check(ip, bucket) {
    if (!ip) return { ok: true, retryAfter: 0 };
    const t = now();
    if (hits.size > MAX_KEYS) sweep(t);
    const key = `${bucket}|${ip}`;
    let v = hits.get(key);
    if (!v || v.reset <= t) {
      v = { n: 0, reset: t + WINDOW_MS };
      hits.set(key, v);
    }
    v.n += 1;
    const max = limits[bucket] || limits.api;
    if (v.n > max) return { ok: false, retryAfter: Math.max(1, Math.ceil((v.reset - t) / 1000)) };
    return { ok: true, retryAfter: 0 };
  };
}

/** Qual limite vale para o caminho (null = sem limite: webhook da Twitch, que já confere a assinatura). */
export function bucketFor(path) {
  if (path === '/eventsub') return null;
  if (path === '/ws') return 'ws';
  if (/^\/auth\//.test(path) || ['/api/auth/exchange', '/api/auth/link-ticket', '/api/auth/dev-login', '/api/overlay/connect'].includes(path)) return 'auth';
  if (path === '/api/media/upload') return 'upload';
  if (path.startsWith('/api/')) return 'api';
  if (path.startsWith('/m/')) return 'media';
  if (path === '/tts' || path === '/tts/info') return 'tts'; // 0.10.5: /tts/info também
  return null;
}
