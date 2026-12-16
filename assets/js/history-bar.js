// 0.10.2: barra "Desfazer / Refazer / Salvar" das páginas de configuração (Alertas, Multichat, Loja...).
// A página já grava sozinha a cada mudança (autoSaver); a barra entra no meio disso: cada saver.schedule() vira um
// passo do histórico, sem precisar mexer em cada campo. Mudanças seguidas (digitando, arrastando) viram um passo só.
import { t } from './i18n.js';
import { esc } from './util.js';
import { onLeavePage } from './page-life.js';

const MAX_STEPS = 60;

/**
 * get(): o objeto que a página edita. set(copia): troca o conteúdo e redesenha a página.
 * saver: o autoSaver da página (schedule/flush). Devolve { el, reset } (reset: começa um histórico novo).
 */
export function historyBar({ get, set, saver }) {
  const el = document.createElement('div');
  el.className = 'hist-bar';
  el.innerHTML = `
    <button type="button" class="gb-btn small" data-h="undo" title="${esc(t('hist.undoKey'))}">${esc(t('hist.undo'))}</button>
    <button type="button" class="gb-btn small" data-h="redo" title="${esc(t('hist.redoKey'))}">${esc(t('hist.redo'))}</button>
    <button type="button" class="gb-btn small primary" data-h="save">${esc(t('hist.save'))}</button>`;
  const btn = (k) => el.querySelector(`[data-h="${k}"]`);

  let undo = [];
  let redo = [];
  const snap = () => JSON.stringify(get());
  let last = snap();
  let timer = null;

  function paint() {
    btn('undo').disabled = !undo.length;
    btn('redo').disabled = !redo.length;
  }

  function record(now = false) {
    clearTimeout(timer);
    const run = () => {
      const s = snap();
      if (s === last) return;
      undo.push(last);
      if (undo.length > MAX_STEPS) undo.shift();
      redo = [];
      last = s;
      paint();
    };
    if (now) run();
    else timer = setTimeout(run, 500);
  }

  const schedule = saver.schedule.bind(saver);
  saver.schedule = () => {
    schedule();
    record();
  };

  function travel(from, to) {
    record(true); // fecha o passo que estava sendo digitado
    if (!from.length) return;
    to.push(last);
    last = from.pop();
    set(JSON.parse(last));
    schedule();
    paint();
  }

  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-h]');
    if (!b) return;
    if (b.dataset.h === 'undo') travel(undo, redo);
    else if (b.dataset.h === 'redo') travel(redo, undo);
    else {
      b.disabled = true;
      schedule();
      await saver.flush();
      b.disabled = false;
    }
  });

  // Ctrl+Z / Ctrl+Y fora dos campos de texto (dentro deles, o navegador desfaz o que foi digitado)
  const onKey = (ev) => {
    if (!el.isConnected || !el.offsetParent || !(ev.ctrlKey || ev.metaKey)) return; // só com a barra à vista
    const tg = ev.target;
    if (tg && (tg.isContentEditable || tg.tagName === 'TEXTAREA' || (tg.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'color', 'button'].includes(tg.type)))) return;
    const k = ev.key.toLowerCase();
    if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); travel(undo, redo); } else if (k === 'y' || (k === 'z' && ev.shiftKey)) { ev.preventDefault(); travel(redo, undo); }
  };
  document.addEventListener('keydown', onKey);
  onLeavePage(() => document.removeEventListener('keydown', onKey));

  paint();
  return {
    el,
    /** 0.11.0: fecha agora o passo em andamento (o "Desfazer" de um aviso volta exatamente até aqui). */
    mark() { record(true); },
    /** 0.11.0: desfaz o último passo (ex.: botão "Desfazer" de um aviso). */
    back() { travel(undo, redo); },
    reset() {
      clearTimeout(timer);
      undo = [];
      redo = [];
      last = snap();
      paint();
    },
  };
}

/** Atualiza o número ao lado de uma barra deslizante depois de mudar o valor por código. */
export function syncSlider(input) {
  if (input.type !== 'range') return;
  const out = input.parentElement && input.parentElement.querySelector('.ed-slider-val');
  if (out) out.textContent = `${input.value}%`;
}

/** Troca o conteúdo de um objeto pelo de outro (a página continua com a mesma referência). */
export function replaceContents(target, src) {
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, src);
}
