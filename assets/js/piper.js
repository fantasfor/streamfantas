// 0.10.6: vozes Piper no navegador/OBS. Este módulo fala com o Web Worker (piper-worker.js), que baixa o motor e o
// modelo da voz só quando a voz é usada, guarda tudo no cache do navegador e gera o áudio aqui mesmo (sem servidor).
// Avisos para as páginas (progresso do download, erro): onPiper(fn).
import { withVersion } from './site-version.js';

const HF_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/';
const CACHE = 'fo-piper-v1';

let worker = null;
let seq = 0;
const pending = new Map(); // req -> { ok, bad, voice }
const listeners = new Set();
/** Estado por voz: { state: 'loading'|'ready'|'error', loaded, total, part, msg } */
export const piperState = new Map();

/** Recebe { voice, state, loaded, total, part, msg } a cada mudança (para barra de progresso e avisos). */
export function onPiper(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(id, patch) {
  const cur = { ...(piperState.get(id) || {}), ...patch };
  piperState.set(id, cur);
  for (const fn of listeners) { try { fn({ voice: id, ...cur }); } catch (e) { /* ignora */ } }
}

/** O navegador consegue rodar as vozes Piper? */
export const piperSupported = () => typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof BigInt64Array !== 'undefined';

function getWorker() {
  if (!worker) {
    const url = new URL(withVersion('assets/js/piper-worker.js'), document.baseURI);
    worker = new Worker(url);
    worker.onmessage = (ev) => {
      const m = ev.data || {};
      const p = pending.get(m.req);
      if (!p) return;
      if (m.t === 'progress') {
        // motor (~29 MB, uma vez só) e modelo da voz (~20 a 63 MB) somados numa barra só
        const prev = piperState.get(p.voice.id) || {};
        const parts = { ...(prev.parts || {}), [m.part]: [m.loaded, m.total, m.cached] };
        const sum = (i) => Object.values(parts).reduce((s, x) => s + x[i], 0);
        const cached = Object.values(parts).every((x) => x[2]); // tudo do cache: só abrindo, sem download
        emit(p.voice.id, { state: 'loading', parts, part: m.part, cached, loaded: sum(0), total: Math.max(sum(1), sum(0)) });
        return;
      }
      pending.delete(m.req);
      if (m.t === 'error') p.bad(new Error(m.msg || 'piper'));
      else p.ok(m);
    };
    worker.onerror = (ev) => {
      for (const [req, p] of pending) { pending.delete(req); p.bad(new Error(ev.message || 'worker')); }
      worker = null;
    };
  }
  return worker;
}

function ask(voice, msg) {
  return new Promise((ok, bad) => {
    const req = ++seq;
    pending.set(req, { ok, bad, voice });
    getWorker().postMessage({ ...msg, req, voice: { id: voice.id, path: voice.path } });
  });
}

const loads = new Map();
/** Baixa (se precisar) e prepara a voz. Erros viram estado 'error' (com aviso) e a promessa rejeita. */
export function piperLoad(voice) {
  if (!piperSupported()) return Promise.reject(new Error('unsupported'));
  const st = piperState.get(voice.id);
  if (st && st.state === 'ready') return Promise.resolve();
  if (!loads.has(voice.id)) {
    emit(voice.id, { state: 'loading', msg: '' });
    const p = ask(voice, { t: 'load' })
      .then(() => { emit(voice.id, { state: 'ready', loaded: 1, total: 1 }); })
      .catch((e) => { emit(voice.id, { state: 'error', msg: String(e.message || e) }); throw e; })
      .finally(() => loads.delete(voice.id));
    loads.set(voice.id, p);
  }
  return loads.get(voice.id);
}

/** A voz já está no cache do navegador (não precisa baixar)? */
export async function piperCached(voice) {
  try {
    const c = await caches.open(CACHE);
    const url = HF_BASE + voice.path.split('/').map(encodeURIComponent).join('/');
    return Boolean(await c.match(url));
  } catch (e) {
    return false;
  }
}

/** Gera a fala. -> { url (WAV em blob:), ms } */
export async function piperSpeak(voice, text) {
  await piperLoad(voice);
  const m = await ask(voice, { t: 'speak', text });
  const wav = pcmToWav(m.pcm, m.rate);
  return { url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), ms: (m.pcm.length / m.rate) * 1000 };
}

/** Float32 (-1..1) -> WAV 16 bits mono. */
function pcmToWav(pcm, rate) {
  const n = pcm.length;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0, p = 44; i < n; i++, p += 2) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return v.buffer;
}
