/**
 * YouTube: leitura do chat da live com controle de cota (ver ARQUITETURA.md, seção 3.2).
 *
 * Custos (unidades por chamada): achar a live 1, ler o chat 5, enviar mensagem 50.
 * A cota (10.000/dia por projeto do Google Cloud) zera à meia-noite do horário do Pacífico.
 */
const API = 'https://www.googleapis.com/youtube/v3';

export const COST = { findLive: 1, poll: 5, send: 50, viewers: 1 };
export const MIN_DELAY_BUSY = 6_000;   // chat movimentado
export const MIN_DELAY_CALM = 10_000;  // chat calmo
export const SLOW_DELAY = 20_000;      // perto do teto do dia

export class YouTubeError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/** Dia da cota do YouTube (fuso do Pacífico), ex.: "2026-12-09". */
export function quotaDay(now = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

/** Espera até a próxima leitura: respeita o YouTube, mínimo maior com chat calmo, devagar perto do teto. */
export function nextDelay({ pollingIntervalMillis = 0, count = 0, used = 0, budget = 4000 }) {
  let delay = Math.max(Number(pollingIntervalMillis) || 0, count >= 5 ? MIN_DELAY_BUSY : MIN_DELAY_CALM);
  if (used >= budget * 0.8) delay = Math.max(delay, SLOW_DELAY);
  return delay;
}

async function call(fetchFn, token, url, init = {}) {
  const res = await fetchFn(url, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = (((data.error || {}).errors || [])[0] || {}).reason || '';
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || reason === 'rateLimitExceeded') throw new YouTubeError('quota', res.status);
    if (reason === 'liveChatEnded' || reason === 'liveChatNotFound' || res.status === 404) throw new YouTubeError('chat_ended', res.status);
    if (reason === 'liveChatDisabled') throw new YouTubeError('chat_disabled', res.status);
    if (res.status === 401) throw new YouTubeError('reauth_needed', res.status);
    if (res.status === 403) throw new YouTubeError('forbidden', res.status);
    throw new YouTubeError('youtube_error', res.status);
  }
  return data;
}

/** Live ativa do canal (1 unidade). Devolve { liveChatId, title } ou null. */
export async function findLiveChat(fetchFn, token) {
  const data = await call(fetchFn, token, `${API}/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=5`);
  const live = (data.items || []).find((b) => b.snippet && b.snippet.liveChatId);
  if (!live) return null;
  const started = Date.parse(live.snippet.actualStartTime || '') || 0; // 0.7.0: para o !uptime
  // 0.8.0: id do vídeo para o contador de espectadores (videos.list, 1 unidade)
  return { liveChatId: live.snippet.liveChatId, title: String(live.snippet.title || '').slice(0, 120), startedAt: started, videoId: String(live.id || '') };
}

/** Uma leitura do chat (5 unidades). */
export async function listMessages(fetchFn, token, liveChatId, pageToken) {
  const q = new URLSearchParams({ liveChatId, part: 'snippet,authorDetails', maxResults: '200' });
  if (pageToken) q.set('pageToken', pageToken);
  const data = await call(fetchFn, token, `${API}/liveChat/messages?${q.toString()}`);
  if (data.offlineAt) throw new YouTubeError('chat_ended', 200);
  return { items: data.items || [], nextPageToken: data.nextPageToken || '', pollingIntervalMillis: Number(data.pollingIntervalMillis) || 0 };
}

/** Envia uma mensagem (50 unidades, escopo youtube.force-ssl). */
export async function sendMessage(fetchFn, token, liveChatId, text) {
  await call(fetchFn, token, `${API}/liveChat/messages?part=snippet`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ snippet: { liveChatId, type: 'textMessageEvent', textMessageDetails: { messageText: text } } }),
  });
}
