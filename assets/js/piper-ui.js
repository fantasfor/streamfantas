// 0.10.6: aviso das vozes locais (Piper) nas páginas do site: progresso do download, voz pronta, erro e
// "falou com a voz do Google". Também começa a baixar a voz assim que ela é escolhida em qualquer lista de voz.
import { t, getLang } from './i18n.js';
import { TTS_VOICES, voiceLabel, preloadPiper, onVoiceFallback, setPiperWait } from './tts.js';
import { onPiper } from './piper.js';

let box = null;
let hideTimer = 0;
const name = (id) => voiceLabel(id, getLang());
const mb = (n) => (n / 1e6).toFixed(0);

function show(text, kind, keep) {
  if (!box) {
    box = document.createElement('div');
    box.className = 'pp-toast';
    box.setAttribute('role', 'status');
    box.innerHTML = '<span class="pp-text"></span><span class="pp-bar"><span></span></span>';
    document.body.appendChild(box);
  }
  box.dataset.kind = kind;
  box.querySelector('.pp-text').textContent = text;
  box.hidden = false;
  clearTimeout(hideTimer);
  if (!keep) hideTimer = setTimeout(() => { box.hidden = true; }, kind === 'error' ? 12_000 : 4000);
}

function bar(frac) {
  if (box) box.querySelector('.pp-bar span').style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
}

export function setupPiperUi() {
  setPiperWait(Infinity); // nas páginas a pessoa vê o progresso: espera o download terminar
  onPiper((s) => {
    if (s.state === 'loading' && s.cached) {
      show(t('pp.opening', { n: name(s.voice) }), 'loading', true);
      bar(0.5);
    } else if (s.state === 'loading' && s.total) {
      show(t('pp.loading', { n: name(s.voice), p: Math.floor((s.loaded / s.total) * 100), a: mb(s.loaded), b: mb(s.total) }), 'loading', true);
      bar(s.loaded / s.total);
    } else if (s.state === 'ready') {
      show(t('pp.ready', { n: name(s.voice) }), 'ok');
      bar(1);
    } else if (s.state === 'error') {
      show(t('pp.error', { n: name(s.voice), m: s.msg || '' }), 'error');
      bar(0);
    }
  });
  onVoiceFallback((f) => {
    show(t(f.msg === 'still_downloading' ? 'pp.stillLoading' : 'pp.fallback', { n: name(f.voice), g: name(f.fallback) }), 'error');
    bar(0);
  });
  // escolheu uma voz local numa lista (alertas, TTS, loja, editor...): já começa a baixar
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el && el.tagName === 'SELECT' && String(el.value).startsWith('pp:') && TTS_VOICES.some((v) => v.id === el.value)) preloadPiper([el.value]);
  });
}
