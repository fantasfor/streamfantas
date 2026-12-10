// Página do OBS: overlay.html#<id>.<chave>
// Confere a chave no servidor (no corpo do POST, nunca no endereço), desenha os widgets e escuta o tempo real.
import { API_BASE } from './config.js';
import { connectRealtime } from './realtime.js';
import { renderOverlay } from './widgets/render.js';
import { STAGE } from './widgets/schema.js';

const lang = /^en/i.test(navigator.language || '') ? 'en' : 'pt';
const T = {
  pt: {
    bad: 'Este link de overlay não vale mais (a chave foi trocada ou o overlay foi excluído). Copie a URL nova no editor do Fantasfor Overlay.',
    missing: 'Link de overlay incompleto. Copie a URL no editor do Fantasfor Overlay.',
    offline: 'Sem conexão com o servidor. Tentando de novo...',
  },
  en: {
    bad: 'This overlay link is no longer valid (the key was changed or the overlay was deleted). Copy the new URL from the Fantasfor Overlay editor.',
    missing: 'Incomplete overlay link. Copy the URL from the Fantasfor Overlay editor.',
    offline: 'No connection to the server. Retrying...',
  },
}[lang];

const stage = document.getElementById('stage');
const msg = document.getElementById('ovl-msg');
let view = null;

function say(text, small = false) {
  msg.textContent = text || '';
  msg.hidden = !text;
  msg.classList.toggle('small', small);
}

function fit() {
  const s = Math.min(window.innerWidth / STAGE.w, window.innerHeight / STAGE.h);
  stage.style.transform = `scale(${s})`;
}
window.addEventListener('resize', fit);

const [id, key] = (location.hash.slice(1) || '').split('.');
if (!id || !key) {
  say(T.missing);
} else {
  start();
}

async function connectOverlay() {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/overlay/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, key }),
      cache: 'no-store',
    });
  } catch (e) {
    return { error: 'offline' };
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403) return { error: 'revoked', fatal: true };
  if (!res.ok) return { error: data.error || 'offline' };
  return data;
}

function show(overlay) {
  if (!view) {
    view = renderOverlay(stage, overlay, { preview: false, lang });
    fit();
  } else {
    view.update(overlay);
  }
}

async function start() {
  connectRealtime({
    async getTicket() {
      const r = await connectOverlay();
      if (r.overlay) show(r.overlay);
      if (r.overlay && !r.realtime) return { error: 'no_realtime', fatal: true };
      return r;
    },
    onMessage(m) {
      if (m.t === 'overlay' && m.overlay) show(m.overlay);
      else if (m.t === 'history' && view) view.history(m.events || []);
      else if (m.t === 'event' && view) view.event(m.e);
      else if (view) view.channel(m); // config, goals, top, alertctl, celebrate (Fase 3)
    },
    onState(state) {
      if (state === 'revoked') {
        if (view) view.destroy();
        view = null;
        say(T.bad);
      } else if (state === 'offline') {
        say(view ? '' : T.offline, true);
      } else if (state === 'online') {
        say('');
      }
    },
  });
}
