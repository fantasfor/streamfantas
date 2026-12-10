// Conexão em tempo real (WebSocket com o Durable Object do canal).
// Usado pelo painel (multichat, editor) e pelo overlay do OBS. Reconecta sozinho, com espera crescente.
//
// connectRealtime({ getTicket, onMessage, onState }) -> { close() }
//   getTicket(): Promise<{ ticket } | { error, fatal? }>  (bilhete de 60 s pedido ao servidor a cada conexão)
//   onState('connecting' | 'online' | 'offline' | 'revoked' | 'unavailable')
import { WS_BASE } from './config.js';

export function connectRealtime({ getTicket, onMessage, onState = () => {} }) {
  let ws = null;
  let stopped = false;
  let retry = 0;
  let timer = null;
  let ping = null;

  function schedule() {
    if (stopped) return;
    const wait = Math.min(30_000, 1000 * 2 ** retry) + Math.random() * 500;
    retry += 1;
    timer = setTimeout(open, wait);
  }

  async function open() {
    if (stopped) return;
    onState('connecting');
    const r = await getTicket().catch(() => ({ error: 'offline' }));
    if (stopped) return;
    if (!r || !r.ticket) {
      if (r && r.fatal) {
        stopped = true;
        onState(r.error === 'revoked' ? 'revoked' : 'unavailable', r.error);
        return;
      }
      onState('offline', r && r.error);
      schedule();
      return;
    }
    try {
      ws = new WebSocket(`${WS_BASE}/ws?ticket=${encodeURIComponent(r.ticket)}`);
    } catch (e) {
      onState('offline');
      schedule();
      return;
    }
    ws.addEventListener('open', () => {
      retry = 0;
      onState('online');
      clearInterval(ping);
      ping = setInterval(() => { try { ws.send('ping'); } catch (e) { /* ignora */ } }, 30_000);
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.t === 'revoked') {
        stopped = true;
        onState('revoked');
      }
      onMessage(msg);
    });
    ws.addEventListener('close', (ev) => {
      clearInterval(ping);
      if (ev.code === 4001) {
        stopped = true;
        onState('revoked');
        return;
      }
      if (!stopped) {
        onState('offline');
        schedule();
      }
    });
  }

  open();

  return {
    close() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(ping);
      if (ws) try { ws.close(1000, 'bye'); } catch (e) { /* ignora */ }
    },
  };
}
