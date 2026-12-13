/* 0.10.6: vozes Piper rodando no próprio navegador/OBS (Web Worker, para não travar a animação do overlay).
 *
 * Peças (todas de código aberto, baixadas só quando uma voz Piper é usada e guardadas no cache do navegador):
 *  - ONNX Runtime Web 1.18.0 (MIT, Microsoft): roda o modelo da voz. CDN jsDelivr.
 *  - piper-phonemize + espeak-ng em WebAssembly (pacote @diffusionstudio/piper-wasm 1.0.0; piper-phonemize MIT,
 *    espeak-ng GPL-3.0): transforma o texto em fonemas. CDN jsDelivr.
 *  - Modelos de voz do projeto Piper (rhasspy/piper-voices no Hugging Face), cada um com a sua licença.
 * Nada do texto sai do computador: a voz é gerada aqui mesmo.
 *
 * Mensagens recebidas:  { t: 'load', req, voice: { id, path } }   { t: 'speak', req, voice, text }
 * Mensagens enviadas:   { t: 'progress', req, part, loaded, total }   { t: 'ready', req }
 *                       { t: 'audio', req, pcm (Float32Array), rate }   { t: 'error', req, msg }
 */
'use strict';

const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/';
const PHON_BASE = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';
const HF_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/';
const CACHE = 'fo-piper-v1';

let engine = null; // promessa: { ort, phonWasm (WebAssembly.Module), phonData (ArrayBuffer) }
const sessions = new Map(); // id da voz -> promessa { session, cfg }

/** Baixa com progresso, guardando no Cache API (a segunda vez vem do disco, sem internet). */
async function cachedFetch(url, onProgress) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) { cache = null; }
  if (cache) {
    const hit = await cache.match(url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      if (onProgress) onProgress(buf.byteLength, buf.byteLength, true); // true = veio do cache (sem download)
      return buf;
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (onProgress) onProgress(loaded, total || loaded, false);
  }
  const out = new Uint8Array(loaded);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  if (cache) {
    try { await cache.put(url, new Response(out.slice().buffer, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (e) { /* disco cheio: segue sem cache */ }
  }
  return out.buffer;
}

function loadEngine(progress) {
  if (!engine) {
    engine = (async () => {
      // os dois scripts são pequenos; o cache HTTP do navegador cuida deles
      importScripts(`${ORT_BASE}ort.wasm.min.js`, `${PHON_BASE}.js`);
      const parts = { ort: [0, 10.6e6, true], wasm: [0, 0.64e6, true], data: [0, 18.1e6, true] };
      const tell = () => {
        const loaded = parts.ort[0] + parts.wasm[0] + parts.data[0];
        const total = parts.ort[1] + parts.wasm[1] + parts.data[1];
        progress('engine', loaded, total, parts.ort[2] && parts.wasm[2] && parts.data[2]);
      };
      const step = (k) => (l, t, c) => { parts[k] = [l, Math.max(t, l), c]; tell(); };
      const [ortWasm, phonWasmBuf, phonData] = await Promise.all([
        cachedFetch(`${ORT_BASE}ort-wasm-simd.wasm`, step('ort')),
        cachedFetch(`${PHON_BASE}.wasm`, step('wasm')),
        cachedFetch(`${PHON_BASE}.data`, step('data')),
      ]);
      const ort = self.ort;
      const ortUrl = URL.createObjectURL(new Blob([ortWasm], { type: 'application/wasm' }));
      ort.env.wasm.numThreads = 1; // sem isolamento entre origens não há threads
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': ortUrl, 'ort-wasm.wasm': ortUrl };
      const phonWasm = await WebAssembly.compile(phonWasmBuf);
      return { ort, phonWasm, phonData };
    })();
    engine.catch(() => { engine = null; }); // deu erro: tenta de novo na próxima
  }
  return engine;
}

function loadVoice(voice, progress) {
  if (!sessions.has(voice.id)) {
    const p = (async () => {
      const eng = await loadEngine(progress);
      const base = HF_BASE + voice.path.split('/').map(encodeURIComponent).join('/');
      const cfg = JSON.parse(new TextDecoder().decode(await cachedFetch(`${base}.json`)));
      const model = await cachedFetch(base, (l, t, c) => progress('voice', l, t, c));
      const session = await eng.ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      return { session, cfg };
    })();
    p.catch(() => sessions.delete(voice.id));
    sessions.set(voice.id, p);
    // no máximo 2 vozes na memória (cada uma ocupa ~150 MB)
    while (sessions.size > 2) sessions.delete(sessions.keys().next().value);
  }
  return sessions.get(voice.id);
}

/** Texto -> números dos fonemas (espeak-ng em WebAssembly). Um módulo novo por frase, com tudo já em memória. */
async function phonemeIds(eng, lang, text) {
  let out = null;
  let err = '';
  const mod = await createPiperPhonemize({
    print: (line) => { try { out = JSON.parse(line).phoneme_ids; } catch (e) { /* ignora */ } },
    printErr: (m) => { err = String(m); },
    getPreloadedPackage: () => eng.phonData,
    instantiateWasm: (imports, ok) => {
      WebAssembly.instantiate(eng.phonWasm, imports).then((inst) => ok(inst, eng.phonWasm));
      return {};
    },
    locateFile: (u) => u,
  });
  mod.callMain(['-l', lang, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
  if (!out) throw new Error(err || 'phonemize');
  return out;
}

async function speak(voice, text, progress) {
  const eng = await loadEngine(progress);
  const { session, cfg } = await loadVoice(voice, progress);
  const ids = await phonemeIds(eng, cfg.espeak.voice, text);
  const ort = eng.ort;
  const inf = cfg.inference || {};
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids.map((x) => BigInt(x))), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, inf.length_scale ?? 1, inf.noise_w ?? 0.8]), [3]),
  };
  if (cfg.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  const res = await session.run(feeds);
  return { pcm: res.output.data, rate: cfg.audio.sample_rate };
}

self.onmessage = async (ev) => {
  const m = ev.data || {};
  const progress = (part, loaded, total, cached) => self.postMessage({ t: 'progress', req: m.req, voice: m.voice && m.voice.id, part, loaded, total, cached: Boolean(cached) });
  try {
    if (m.t === 'load') {
      await loadVoice(m.voice, progress);
      self.postMessage({ t: 'ready', req: m.req });
    } else if (m.t === 'speak') {
      const { pcm, rate } = await speak(m.voice, m.text, progress);
      const copy = new Float32Array(pcm);
      self.postMessage({ t: 'audio', req: m.req, pcm: copy, rate }, [copy.buffer]);
    }
  } catch (e) {
    self.postMessage({ t: 'error', req: m.req, msg: String((e && e.message) || e) });
  }
};
