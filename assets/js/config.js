// Endereço do servidor (Cloudflare Worker "streamfantas-api").
// - No PC (localhost/127.0.0.1) ou no celular na rede de casa (192.168.x.x etc.), usa o servidor local
//   (cd servidor; npm run dev -> porta 8787) no mesmo endereço do site.
// - No site publicado, usa o Worker publicado.
// Se o Worker ganhar um domínio próprio (ex.: api.seudominio.com.br), troque só PRODUCTION_API.
const PRODUCTION_API = 'https://streamfantas-api.gdmbot-loja.workers.dev';

const LOCAL_RE = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;
// 0.10.1: também é lido pelo servidor (tts.js), onde não existe "location"
const HOST = globalThis.location ? globalThis.location.hostname : '';
export const IS_LOCAL = LOCAL_RE.test(HOST);

export const API_BASE = IS_LOCAL ? `http://${HOST}:8787` : PRODUCTION_API;

/** Endereço do WebSocket (ws:// no PC, wss:// no publicado). */
export const WS_BASE = API_BASE.replace(/^http/, 'ws');
