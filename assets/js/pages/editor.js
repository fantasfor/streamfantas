// Editor de overlays (0.9.0, no estilo do StreamElements): a tela da live ocupa quase toda a página, com fundo
// pontilhado; barra flutuante embaixo (adicionar widget, emular, desfazer/refazer, zoom, ajustar, tela cheia,
// grade e som); painel à direita com posição, tamanho, camadas e configurações do widget selecionado.
// Vários overlays, salvamento automático, URL do OBS, duplicar e prévia ao vivo continuam como antes.
import { t, getLang } from '../i18n.js';
import { playDefaultSound } from '../alert-sounds.js'; // 0.10.8
import { loadMe, api } from '../session.js';
import { esc, errorText } from '../util.js';
import { connectRealtime } from '../realtime.js';
import { onLeavePage } from '../page-life.js';
import { needLoginHtml, wireDevLogin } from './need-login.js';
import { renderOverlay, keepChannel, replayChannel } from '../widgets/render.js';
import { WIDGETS, FONTS, STAGE, MAX_WIDGETS, newWidget, cleanProp } from '../widgets/schema.js';
import { mediaButtonsHtml, wireMediaButtons } from './media-picker.js';
import { PRESETS, PARCH, presetWidgets } from '../widgets/presets.js'; // 0.5.4: Pirâmide Azul; 0.5.5: Pergaminho
import { isPctField, sliderHtml } from '../slider.js';
import { ALERT_TYPES, ALERT_SPEC, ALERT_GROUPS, ALERT_HAS_MESSAGE, alertTypesFor } from '../widgets/settings.js';
import { fieldHtml as lvField, readField, loadSettings, autoSaver, applyLookDeps } from './live-common.js';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const SAVE_DELAY = 700;
const MAX_UNDO = 80;
const GRID = 40; // linhas da grade, em pixels da live
const SNAP = 20; // com a grade ligada, mover e redimensionar encaixam de 20 em 20 px
const MAGNET = 8; // encaixe nas bordas e centros (px na tela); Alt ou Shift desliga
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3];

// categorias do menu "Adicionar widget"
const CATEGORIES = [
  { id: 'alerts', icon: 'bell', types: ['alert', 'events'] },
  { id: 'engage', icon: 'heart', types: ['chat', 'poll', 'emotes', 'giveaway', 'minigame', 'points', 'goal'] },
  { id: 'labels', icon: 'tag', types: ['viewers', 'lastFollow', 'lastSub', 'lastGift', 'lastBits', 'lastRaid', 'lastMember', 'lastSuperchat', 'topSupporter', 'sessionCount'] },
  { id: 'static', icon: 'square', types: ['text', 'image', 'shape', 'ticker', 'video', 'web'] },
  { id: 'tools', icon: 'tools', types: ['clock'] },
];

// botões do menu "Emular" (usam o simulador de eventos: /api/simulate)
const EMULATE = [
  { id: 'twitch', types: ['follow', 'sub', 'resub', 'gift', 'bits', 'raid'] },
  { id: 'youtube', types: ['member', 'milestone', 'ytgift', 'superchat', 'supersticker'] },
  { id: 'chat', types: ['chat', 'emotes', 'vote', 'redeem', 'viewers'] },
];

// ícones (SVG simples, sem estilo embutido por causa da CSP)
const P = {
  grip: '<circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/>',
  plus: '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>',
  bell: '<path d="M12 3a6 6 0 0 0-6 6v4l-2 3v1h16v-1l-2-3V9a6 6 0 0 0-6-6zm0 19a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 22z"/>',
  undo: '<path d="M8 7V3L2 9l6 6v-4h6a4 4 0 0 1 0 8h-3v2h3a6 6 0 0 0 0-12z"/>',
  redo: '<path d="M16 7V3l6 6-6 6v-4h-6a4 4 0 0 0 0 8h3v2h-3a6 6 0 0 1 0-12z"/>',
  zin: '<path d="M10 3a7 7 0 0 1 5.6 11.2l5.6 5.6-1.4 1.4-5.6-5.6A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm-1 2h2v2h2v2h-2v2H9v-2H7V9h2z"/>',
  zout: '<path d="M10 3a7 7 0 0 1 5.6 11.2l5.6 5.6-1.4 1.4-5.6-5.6A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM7 9h6v2H7z"/>',
  fit: '<path d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z"/>',
  full: '<path d="M3 3h7v2H6.4l4.3 4.3-1.4 1.4L5 6.4V10H3zm11 0h7v7h-2V6.4l-4.3 4.3-1.4-1.4L17.6 5H14zM9.3 13.3l1.4 1.4L6.4 19H10v2H3v-7h2v3.6zm5.4 0 4.3 4.3V14h2v7h-7v-2h3.6l-4.3-4.3z"/>',
  grid: '<path d="M3 3h18v18H3zm2 2v4h4V5zm6 0v4h2V5zm4 0v4h4V5zM5 11v2h4v-2zm6 0v2h2v-2zm4 0v2h4v-2zM5 15v4h4v-4zm6 0v4h2v-4zm4 0v4h4v-4z"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4zm12.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4zm12.6.2 1.4-1.4 2 2 2-2 1.4 1.4-2 2 2 2-1.4 1.4-2-2-2 2-1.4-1.4 2-2z"/>',
  panel: '<path d="M3 4h18v16H3zm2 2v12h9V6zm11 0v12h3V6z"/>',
  close: '<path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/>',
  search: '<path d="M10 3a7 7 0 0 1 5.6 11.2l5.6 5.6-1.4 1.4-5.6-5.6A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z"/>',
  chev: '<path d="m9 5 7 7-7 7-1.4-1.4 5.6-5.6-5.6-5.6z"/>',
  back: '<path d="m15 5-7 7 7 7 1.4-1.4-5.6-5.6 5.6-5.6z"/>',
  heart: '<path d="M12 21 4.3 13.4a5 5 0 0 1 7-7.1l.7.7.7-.7a5 5 0 0 1 7 7.1z"/>',
  tag: '<path d="M3 3h8l10 10-8 8L3 11zm4 2.5A1.5 1.5 0 1 0 7 8.5a1.5 1.5 0 0 0 0-3z"/>',
  square: '<path d="M4 4h16v16H4zm2 2v12h12V6z"/>',
  tools: '<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 3v4.6l3.2 3.2-1.4 1.4L11 12.4V7z"/>',
  link: '<path d="M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14zM5 5h6v2H5v12h12v-6h2v8H3V5z"/>',
  more: '<path d="M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[k]}</svg>`;

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const isTyping = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export function overlayUrl(o) {
  const base = location.pathname.replace(/[^/]*$/, '');
  return `${location.origin}${base}overlay.html#${o.id}.${o.key}`;
}

function loadPrefs() {
  try { return { grid: false, sound: false, panel: true, ...JSON.parse(localStorage.getItem('ed_prefs') || '{}') }; } catch (e) { return { grid: false, sound: false, panel: true }; }
}

export async function initEditorPage(root, params) {
  const box = root.querySelector('#ed-root');
  const { me, offline } = await loadMe({ force: true });
  if (!me) {
    box.innerHTML = needLoginHtml(t('ed.title'), 'ed.needLogin', offline);
    wireDevLogin(box, () => initEditorPage(root, new URLSearchParams()));
    return;
  }
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem('ed_prefs', JSON.stringify(prefs)); } catch (e) { /* sem espaço */ } };
  const tool = (attr, ic, label, extra = '') => `<button type="button" class="ed-tool" ${attr} title="${esc(label)}" aria-label="${esc(label)}" ${extra}>${icon(ic)}</button>`;

  box.innerHTML = `
    <div class="ed-top">
      <div class="ed-top-title">
        <h1>${esc(t('ed.title'))}<span class="tip"><button type="button" class="tip-btn" aria-label="${esc(t('tip.open', { t: t('ed.title') }))}" aria-expanded="false" aria-controls="tip-ed-keys">?</button><span class="tip-pop" id="tip-ed-keys" role="note" hidden><p>${esc(t('ed.keys2'))}</p><p>${esc(t('ed.mobile'))}</p></span></span></h1>
        <span class="rt-pill" data-rt>${esc(t('rt.connecting'))}</span>
        <span class="ed-save" data-save-state aria-live="polite"></span>
        <button type="button" class="gb-btn small primary" data-save-now>${esc(t('hist.save'))}</button>
      </div>
      <div class="ed-top-row">
        <label class="ed-field"><span>${esc(t('ed.overlays'))}</span><select data-list></select></label>
        <label class="ed-field"><span>${esc(t('ed.name'))}</span><input type="text" maxlength="60" data-name></label>
        <div class="ed-field ed-new">
          <span id="ed-new-label">${esc(t('ed.new'))}</span>
          <div class="ed-inline">
            <select data-template aria-labelledby="ed-new-label">
              ${['starter', 'chat', 'giveaway', 'labels', 'poll', 'emotes', 'blank'].map((k) => `<option value="${k}">${esc(t(`ed.tpl.${k}`))}</option>`).join('')}
              <optgroup label="${esc(t('ed.tpl.parchGroup'))}">${['parch-all', ...PARCH].map((k) => `<option value="${k}">${esc(t(`ed.tpl.${k}`))}</option>`).join('')}</optgroup>
              <optgroup label="${esc(t('ed.tpl.pyrGroup'))}">${['pyr-all', ...PRESETS].map((k) => `<option value="${k}">${esc(t(`ed.tpl.${k}`))}</option>`).join('')}</optgroup>
            </select>
            <button type="button" class="gb-btn small primary" data-new>${esc(t('ed.create'))}</button>
          </div>
        </div>
        <div class="ed-top-actions" data-url-row>
          <button type="button" class="gb-btn small primary" data-copy>${esc(t('ed.copyUrl'))}</button>
          <a class="gb-btn small" data-open target="_blank" rel="noopener">${esc(t('ed.open'))}</a>
          <details class="ed-more">
            <summary class="gb-btn small" aria-label="${esc(t('ed.more'))}" title="${esc(t('ed.more'))}">${icon('more')}<span class="ed-more-text">${esc(t('ed.more'))}</span></summary>
            <div class="ed-more-box">
              <label class="ed-field"><span>${esc(t('ed.urlLabel'))}</span><input type="text" readonly data-url spellcheck="false"></label>
              <button type="button" class="gb-btn small" data-rotate>${esc(t('ed.rotate'))}</button>
              <button type="button" class="gb-btn small" data-dup-overlay>${esc(t('ed.dupOverlay'))}</button>
              <button type="button" class="gb-btn small danger" data-delete>${esc(t('ed.delete'))}</button>
            </div>
          </details>
          <details class="ed-more ed-links" data-links>
            <summary class="gb-btn small" title="${esc(t('ed.linksHint'))}">${icon('link')}<span class="ed-more-text" data-links-label>${esc(t('ed.links'))}</span></summary>
            <div class="ed-more-box ed-links-box">
              <p class="auth-small">${esc(t('ed.linksHint'))}</p>
              <ul class="ed-links-list" data-links-list></ul>
            </div>
          </details>
        </div>
      </div>
    </div>
    <div class="ed-notice" aria-live="polite"></div>
    <div class="ed-empty panel" data-empty hidden><p>${esc(t('ed.none'))}</p></div>
    <div class="ed-work" data-main hidden>
      <div class="ed-viewport" data-wrap tabindex="0" role="application" aria-roledescription="${esc(t('ed.canvas'))}" aria-label="${esc(t('ed.canvasLabel'))}">
        <div class="ed-board" data-board>
          <div class="ed-stage" data-stage></div>
          <div class="ed-gridlines" data-grid hidden></div>
          <div class="ed-guide ed-guide-v" data-guide-v hidden></div>
          <div class="ed-guide ed-guide-h" data-guide-h hidden></div>
          <div class="ed-sel" data-sel hidden>${HANDLES.map((h) => `<span class="ed-h ed-h-${h}" data-h="${h}"></span>`).join('')}</div>
        </div>
      </div>

      <aside class="ed-panel" data-panel aria-label="${esc(t('ed.props'))}">
        <div class="ed-panel-head">
          <h2 data-panel-title>${esc(t('ed.props'))}</h2>
          ${tool('data-panel-close', 'close', t('ed.panelHide'))}
        </div>
        <div class="ed-panel-body">
          <div class="ed-props" data-props></div>
          <details class="ed-panel-sec" open>
            <summary>${esc(t('ed.layers'))} <span class="tag" data-layer-count>0</span></summary>
            <ol class="ed-layers" data-layers></ol>
          </details>
        </div>
      </aside>

      <div class="ed-dock" data-dock role="toolbar" aria-label="${esc(t('ed.toolbar'))}">
        <button type="button" class="ed-tool ed-grip" data-grip title="${esc(t('ed.dockMove'))}" aria-label="${esc(t('ed.dockMove'))}">${icon('grip')}</button>
        <button type="button" class="ed-tool ed-tool-text" data-open-add aria-haspopup="menu" aria-expanded="false">${icon('plus')}<span>${esc(t('ed.add'))}</span></button>
        <button type="button" class="ed-tool ed-tool-text" data-open-emu aria-haspopup="menu" aria-expanded="false">${icon('bell')}<span>${esc(t('ed.emulate'))}</span></button>
        <span class="ed-dock-sep" aria-hidden="true"></span>
        ${tool('data-undo', 'undo', t('ed.undo'))}
        ${tool('data-redo', 'redo', t('ed.redo'))}
        <span class="ed-dock-sep" aria-hidden="true"></span>
        ${tool('data-zoom-in', 'zin', t('ed.zoomIn'))}
        <span class="ed-zoom" data-zoom-label aria-live="polite">100%</span>
        ${tool('data-zoom-out', 'zout', t('ed.zoomOut'))}
        ${tool('data-fit', 'fit', t('ed.fit'))}
        ${tool('data-full', 'full', t('ed.fullscreen'))}
        <span class="ed-dock-sep" aria-hidden="true"></span>
        ${tool('data-grid-toggle', 'grid', t('ed.grid'), `aria-pressed="${prefs.grid}"`)}
        ${tool('data-sound', prefs.sound ? 'sound' : 'mute', t('ed.sound'), `aria-pressed="${prefs.sound}"`)}
        ${tool('data-panel-toggle', 'panel', t('ed.panelToggle'), `aria-pressed="${prefs.panel}"`)}
      </div>

      <div class="ed-menu ed-add-menu" data-add-menu role="menu" aria-label="${esc(t('ed.add'))}" hidden>
        <div class="ed-menu-main">
          <label class="ed-search">${icon('search')}<span class="sr-only">${esc(t('ed.search'))}</span>
            <input type="search" data-search placeholder="${esc(t('ed.search'))}" autocomplete="off"></label>
          <div class="ed-cats" data-cats>
            ${CATEGORIES.map((c) => `<button type="button" class="ed-cat" role="menuitem" data-cat="${c.id}" aria-haspopup="menu" aria-expanded="false">${icon(c.icon)}<span>${esc(t(`ed.cat.${c.id}`))}</span>${icon('chev')}</button>`).join('')}
          </div>
          <div class="ed-results" data-results hidden></div>
        </div>
        <div class="ed-menu-sub" data-sub hidden></div>
      </div>

      <div class="ed-menu ed-emu-menu" data-emu-menu role="menu" aria-label="${esc(t('ed.emulate'))}" hidden>
        ${EMULATE.map((g) => `
          <div class="ed-emu-group">
            <h3>${esc(t(`ed.emu.${g.id}`))}</h3>
            <div class="ed-emu-btns">${g.types.map((k) => `<button type="button" class="gb-btn small" role="menuitem" data-emu="${k}">${esc(t(`sim.t.${k}`))}</button>`).join('')}</div>
          </div>`).join('')}
        <div class="ed-emu-group">
          <h3>${esc(t('gw.testGame'))}</h3>
          <div class="ed-emu-btns">${['arena', 'shooter', 'race'].map((k) => `<button type="button" class="gb-btn small" role="menuitem" data-game="${k}">${esc(t(`gw.mode.${k}`))}</button>`).join('')}</div>
        </div>
        <label class="ed-check"><input type="checkbox" data-emu-real> ${esc(t('sim.real'))}</label>
        <p class="auth-small">${esc(t('ed.emuHint'))}</p>
        <a class="gb-btn small block" href="#simulador" target="_blank" rel="noopener">${icon('link')}${esc(t('ed.emuFull'))}</a>
      </div>
    </div>
    <p class="auth-small ed-keys">${esc(t('ed.keys2'))} <span class="ed-mobile-hint">${esc(t('ed.mobile'))}</span></p>`;

  const $ = (s) => box.querySelector(s);
  const noticeBox = $('.ed-notice');
  let noticeTimer = null;
  const show = (text, kind = 'error') => {
    clearTimeout(noticeTimer);
    noticeBox.innerHTML = text ? `<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${esc(text)}</div>` : '';
    if (text && kind === 'ok') noticeTimer = setTimeout(() => { noticeBox.innerHTML = ''; }, 4000);
  };
  const work = $('[data-main]');
  // 0.10.0: a área do editor ocupa o resto da tela (sem rolar a página), mesmo se a barra de cima quebrar linha
  const topBar = box.querySelector('.ed-top');
  const fitHeight = () => { box.style.setProperty('--ed-top', `${Math.round(topBar.getBoundingClientRect().bottom + window.scrollY + 26)}px`); };
  const topRo = new ResizeObserver(fitHeight);
  topRo.observe(topBar);
  window.addEventListener('resize', fitHeight);
  onLeavePage(() => { topRo.disconnect(); window.removeEventListener('resize', fitHeight); });
  const wrap = $('[data-wrap]');
  const board = $('[data-board]');
  const stage = $('[data-stage]');
  const sel = $('[data-sel]');
  const gridEl = $('[data-grid]');
  const panel = $('[data-panel]');
  const dock = $('[data-dock]');
  const lang = getLang();
  wireMediaButtons(box, show);

  let overlays = [];
  let current = null; // { id, name, widgets, key, keyVersion }
  let view = null;
  let selected = null;
  let scale = 1;
  let zoom = 1; // 1 = ajustado à tela
  let fitScale = 1;
  let panelOpen = true;

  // ---------------------------------------------------------------- salvar (automático)
  let saveTimer = null;
  let saving = false;
  let dirty = false;
  const saveState = $('[data-save-state]');

  function scheduleSave() {
    dirty = true;
    saveState.textContent = t('ed.saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY);
  }

  async function save() {
    if (!current || saving) return;
    saving = true;
    dirty = false;
    const r = await api(`/api/overlays/${encodeURIComponent(current.id)}/save`, { method: 'POST', body: { name: current.name, widgets: current.widgets } });
    saving = false;
    if (!r.ok) {
      saveState.textContent = t('ed.saveError');
      show(errorText(r.data.error || 'offline'));
      return;
    }
    if (dirty) {
      scheduleSave();
      return;
    }
    saveState.textContent = t('ed.saved');
    const item = overlays.find((o) => o.id === current.id);
    if (item) item.name = current.name;
  }

  function flushSave() {
    if (dirty) {
      clearTimeout(saveTimer);
      save();
    }
  }

  // ---------------------------------------------------------------- desfazer / refazer
  // Guardamos fotos da lista de widgets. commit() é chamado depois de cada mudança; mudanças seguidas no mesmo
  // campo (digitando) viram um passo só.
  let undoStack = [];
  let redoStack = [];
  let lastSnap = '[]';
  let commitTimer = null;
  const snap = () => JSON.stringify(current ? current.widgets : []);

  function resetHistory() {
    undoStack = [];
    redoStack = [];
    clearTimeout(commitTimer);
    lastSnap = snap();
    renderUndo();
  }

  function commit(now = true) {
    clearTimeout(commitTimer);
    const run = () => {
      const s = snap();
      if (s === lastSnap) return;
      undoStack.push(lastSnap);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack = [];
      lastSnap = s;
      renderUndo();
    };
    if (now) run();
    else commitTimer = setTimeout(run, 600);
  }

  function travel(from, to) {
    commit(); // termina o passo que estava sendo digitado
    if (!from.length) return;
    to.push(lastSnap);
    lastSnap = from.pop();
    current.widgets = JSON.parse(lastSnap);
    if (selected && !widget(selected)) selected = null;
    redraw();
    renderLayers();
    renderProps();
    renderUndo();
    scheduleSave();
  }
  const undo = () => travel(undoStack, redoStack);
  const redo = () => travel(redoStack, undoStack);

  function renderUndo() {
    $('[data-undo]').disabled = !undoStack.length;
    $('[data-redo]').disabled = !redoStack.length;
  }

  // ---------------------------------------------------------------- lista de overlays
  function renderList() {
    const list = $('[data-list]');
    list.innerHTML = overlays.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('');
    if (current) list.value = current.id;
    $('[data-empty]').hidden = overlays.length > 0;
    work.hidden = !current;
    $('.ed-keys').hidden = !current;
    $('[data-url-row]').hidden = !current;
    $('[data-name]').disabled = !current;
    renderLinks();
    if (current) requestAnimationFrame(fit);
  }

  // 0.5.7: um link do OBS por overlay ("Jogando", "Começando"...). A chave só é buscada na hora de copiar/abrir,
  // para nenhuma chave ficar escrita na página.
  function renderLinks() {
    $('[data-links-label]').textContent = t('ed.linksN', { n: overlays.length });
    $('[data-links-list]').innerHTML = overlays.map((o) => {
      const name = current && current.id === o.id ? current.name : o.name;
      return `<li class="ed-links-row${current && current.id === o.id ? ' is-current' : ''}">
        <span class="ed-links-name" title="${esc(name)}">${esc(name)}</span>
        <button type="button" class="gb-btn small primary" data-link-copy="${esc(o.id)}">${esc(t('ed.copyUrl'))}</button>
        <button type="button" class="gb-btn small" data-link-open="${esc(o.id)}">${esc(t('ed.linkOpen'))}</button>
      </li>`;
    }).join('');
  }
  async function urlOf(id) {
    if (current && current.id === id && current.key) return overlayUrl(current);
    const r = await api(`/api/overlays/${encodeURIComponent(id)}`);
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return ''; }
    return overlayUrl(r.data.overlay);
  }
  $('[data-links]').addEventListener('toggle', (ev) => { if (ev.currentTarget.open) renderLinks(); }); // nome editado agora
  $('[data-links-list]').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.linkOpen) {
      const win = window.open('', '_blank'); // abre já no clique (bloqueador de pop-up), endereço depois
      const url = await urlOf(b.dataset.linkOpen);
      if (win) { win.opener = null; if (url) win.location.href = url; else win.close(); }
      return;
    }
    if (!b.dataset.linkCopy) return;
    const url = await urlOf(b.dataset.linkCopy);
    if (!url) return;
    const o = overlays.find((x) => x.id === b.dataset.linkCopy);
    try {
      await navigator.clipboard.writeText(url);
      b.textContent = t('obs.copied');
      setTimeout(() => { if (b.isConnected) b.textContent = t('ed.copyUrl'); }, 2000);
      show(t('ed.linkCopied', { name: o ? o.name : '' }), 'ok');
    } catch (e) {
      window.prompt(t('ed.urlLabel'), url);
    }
  });

  async function loadList(preferId) {
    const r = await api('/api/overlays');
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    overlays = r.data.overlays;
    const id = (preferId && overlays.some((o) => o.id === preferId)) ? preferId : (overlays[0] && overlays[0].id);
    if (id) await openOverlay(id);
    else {
      current = null;
      renderList();
    }
  }

  function mountView() {
    if (view) view.destroy();
    view = renderOverlay(stage, current, { preview: true, lang, previewSound: prefs.sound });
    for (const m of replayChannel(channelState)) view.channel(m);
    if (recentEvents.length) view.history(recentEvents);
  }

  async function openOverlay(id) {
    flushSave();
    const r = await api(`/api/overlays/${encodeURIComponent(id)}`);
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    current = r.data.overlay;
    selected = null;
    $('[data-name]').value = current.name;
    renderUrl();
    renderList();
    mountView();
    zoom = 1;
    fit();
    resetHistory();
    renderLayers();
    renderProps();
    saveState.textContent = '';
  }

  function renderUrl() {
    const url = overlayUrl(current);
    $('[data-url]').value = url;
    $('[data-open]').href = url;
  }

  $('[data-list]').addEventListener('change', (ev) => openOverlay(ev.target.value));
  $('[data-name]').addEventListener('input', (ev) => {
    current.name = ev.target.value.slice(0, 60);
    scheduleSave();
  });

  $('[data-new]').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    const tpl = $('[data-template]');
    const template = tpl.value;
    // 0.5.4: modelos Pirâmide Azul: cria em branco e salva os widgets prontos ("pyr-all" cria os 4)
    if (template === 'pyr-all' || template === 'parch-all' || PRESETS.includes(template) || PARCH.includes(template)) {
      const kinds = template === 'pyr-all' ? PRESETS : template === 'parch-all' ? PARCH : [template];
      let lastId = '';
      for (const kind of kinds) {
        const made = await api('/api/overlays', { method: 'POST', body: { name: t(`ed.tpl.${kind}`).slice(0, 60), template: 'blank' } });
        if (!made.ok) { btn.disabled = false; show(errorText(made.data.error || 'offline')); if (lastId) await loadList(lastId); return; }
        lastId = made.data.overlay.id;
        const saved = await api(`/api/overlays/${encodeURIComponent(lastId)}/save`, { method: 'POST', body: { name: made.data.overlay.name, widgets: presetWidgets(kind) } });
        if (!saved.ok) { btn.disabled = false; show(errorText(saved.data.error || 'offline')); await loadList(lastId); return; }
      }
      btn.disabled = false;
      await loadList(lastId);
      return;
    }
    const name = { starter: 'Overlay', chat: 'Chat', blank: 'Overlay' }[template] || tpl.options[tpl.selectedIndex].textContent.trim() || 'Overlay';
    const r = await api('/api/overlays', { method: 'POST', body: { name: `${name} ${overlays.length + 1}`.slice(0, 60), template } });
    btn.disabled = false;
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    await loadList(r.data.overlay.id);
  });

  $('[data-dup-overlay]').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    flushSave();
    btn.disabled = true;
    const r = await api('/api/overlays', { method: 'POST', body: { name: `${current.name} (${t('ed.copy')})`.slice(0, 60), copyFrom: current.id } });
    btn.disabled = false;
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    $('.ed-more').open = false;
    await loadList(r.data.overlay.id);
    show(t('ed.dupDone'), 'ok');
  });

  // ---------------------------------------------------------------- URL / chave
  $('[data-copy]').addEventListener('click', async () => {
    const input = $('[data-url]');
    let ok = false;
    try {
      await navigator.clipboard.writeText(input.value);
      ok = true;
    } catch (e) {
      $('.ed-more').open = true;
      input.focus();
      input.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    }
    show(ok ? t('ed.copied') : t('ed.copyFail'), ok ? 'ok' : 'error');
  });

  $('[data-rotate]').addEventListener('click', async () => {
    if (!window.confirm(t('ed.rotateConfirm'))) return;
    const r = await api(`/api/overlays/${encodeURIComponent(current.id)}/rotate-key`, { method: 'POST', body: {} });
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    current.key = r.data.overlay.key;
    current.keyVersion = r.data.overlay.keyVersion;
    renderUrl();
    show(t('ed.rotated'), 'ok');
  });

  $('[data-delete]').addEventListener('click', async () => {
    if (!window.confirm(t('ed.deleteConfirm', { name: current.name }))) return;
    clearTimeout(saveTimer);
    dirty = false;
    const r = await api(`/api/overlays/${encodeURIComponent(current.id)}/delete`, { method: 'POST', body: {} });
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    $('.ed-more').open = false;
    if (view) view.destroy();
    view = null;
    current = null;
    await loadList();
  });

  // ---------------------------------------------------------------- tela: escala, zoom, grade e seleção
  function applyScale() {
    scale = fitScale * zoom;
    board.style.width = `${Math.round(STAGE.w * scale)}px`;
    board.style.height = `${Math.round(STAGE.h * scale)}px`;
    stage.style.transform = `scale(${scale})`;
    gridEl.style.backgroundSize = `${GRID * scale}px ${GRID * scale}px`;
    $('[data-zoom-label]').textContent = `${Math.round(scale * 100)}%`;
    $('[data-zoom-out]').disabled = zoom <= ZOOMS[0] + 0.001;
    $('[data-zoom-in]').disabled = zoom >= ZOOMS[ZOOMS.length - 1] - 0.001;
    placeSel();
  }

  function fit() {
    if (work.hidden) return;
    const cs = getComputedStyle(wrap);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const availW = Math.max(100, wrap.clientWidth - padX);
    const availH = Math.max(80, wrap.clientHeight - padY);
    fitScale = Math.min(availW / STAGE.w, availH / STAGE.h);
    applyScale();
  }

  function setZoom(z, anchor) {
    const before = scale;
    const sx = wrap.scrollLeft;
    const sy = wrap.scrollTop;
    zoom = clamp(z, ZOOMS[0], ZOOMS[ZOOMS.length - 1]);
    applyScale();
    // mantém o ponto do mouse (ou o centro) no lugar
    const a = anchor || { x: wrap.clientWidth / 2, y: wrap.clientHeight / 2 };
    const k = scale / before;
    wrap.scrollLeft = (sx + a.x) * k - a.x;
    wrap.scrollTop = (sy + a.y) * k - a.y;
  }
  const stepZoom = (dir, anchor) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 0.001);
    const next = dir > 0 ? ZOOMS[Math.min(ZOOMS.length - 1, (ZOOMS[i] > zoom + 0.001 ? i : i + 1))] : ZOOMS[Math.max(0, i - 1)];
    setZoom(next, anchor);
  };

  const ro = new ResizeObserver(() => fit());
  ro.observe(wrap);

  wrap.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    const r = wrap.getBoundingClientRect();
    stepZoom(ev.deltaY < 0 ? 1 : -1, { x: ev.clientX - r.left, y: ev.clientY - r.top });
  }, { passive: false });

  const widget = (id) => current && current.widgets.find((w) => w.id === id);

  function placeSel() {
    const w = selected && widget(selected);
    sel.hidden = !w;
    if (!w) return;
    sel.style.left = `${w.x * scale}px`;
    sel.style.top = `${w.y * scale}px`;
    sel.style.width = `${w.w * scale}px`;
    sel.style.height = `${w.h * scale}px`;
    sel.classList.toggle('is-hidden', Boolean(w.hidden));
  }

  function select(id, { openPanel = true } = {}) {
    selected = id;
    placeSel();
    renderLayers();
    renderProps();
    if (id && openPanel && !panelOpen) setPanel(true, false);
  }

  function redraw() {
    view.update(current);
    placeSel();
  }

  const snapTo = (n) => (prefs.grid ? Math.round(n / SNAP) * SNAP : n);

  // ---------------------------------------------------------------- encaixe (ímã) com linha-guia
  const guideV = box.querySelector('[data-guide-v]');
  const guideH = box.querySelector('[data-guide-h]');
  function hideGuides() { guideV.hidden = true; guideH.hidden = true; }
  // linhas onde dá para encaixar: bordas e centro da cena e dos outros elementos visíveis
  function snapLines(skipId) {
    const xs = [0, STAGE.w / 2, STAGE.w];
    const ys = [0, STAGE.h / 2, STAGE.h];
    for (const o of current.widgets) {
      if (o.id === skipId || o.hidden) continue;
      xs.push(o.x, o.x + o.w / 2, o.x + o.w);
      ys.push(o.y, o.y + o.h / 2, o.y + o.h);
    }
    return { xs, ys };
  }
  // edges: posições do elemento que podem encaixar; devolve o ajuste e a linha (ou null)
  function nearest(edges, lines) {
    const lim = MAGNET / scale;
    let best = null;
    for (const e of edges) {
      for (const l of lines) {
        const d = l - e;
        if (Math.abs(d) <= lim && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: l };
      }
    }
    return best;
  }
  function showGuide(node, axis, at) {
    if (at === null) { node.hidden = true; return; }
    node.hidden = false;
    if (axis === 'x') Object.assign(node.style, { left: `${Math.round(at * scale)}px`, top: '0px', height: `${STAGE.h * scale}px`, width: '' });
    else Object.assign(node.style, { top: `${Math.round(at * scale)}px`, left: '0px', width: `${STAGE.w * scale}px`, height: '' });
  }

  // arrastar (mover) e alças (redimensionar)
  let drag = null;
  wrap.addEventListener('pointerdown', (ev) => {
    if (!current || ev.button > 0) return;
    const handle = ev.target.closest('[data-h]');
    let id = selected;
    if (!handle) {
      const node = ev.target.closest('.ow-widget');
      const inSel = ev.target.closest('[data-sel]');
      id = node ? node.dataset.wid : (inSel ? selected : null);
      if (id !== selected) select(id);
    }
    const w = id && widget(id);
    if (!w) return;
    ev.preventDefault();
    closeMenus();
    wrap.focus({ preventScroll: true });
    wrap.setPointerCapture(ev.pointerId);
    drag = { id, mode: handle ? handle.dataset.h : 'move', sx: ev.clientX, sy: ev.clientY, start: { x: w.x, y: w.y, w: w.w, h: w.h }, moved: false };
  });

  wrap.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const w = widget(drag.id);
    const dx = Math.round((ev.clientX - drag.sx) / scale);
    const dy = Math.round((ev.clientY - drag.sy) / scale);
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
    drag.moved = true;
    const s = drag.start;
    const magnet = !(ev.altKey || ev.shiftKey);
    const lines = magnet ? snapLines(w.id) : null;
    let gx = null;
    let gy = null;
    if (drag.mode === 'move') {
      let nx = snapTo(s.x + dx);
      let ny = snapTo(s.y + dy);
      if (magnet) {
        const bx = nearest([nx, nx + w.w / 2, nx + w.w], lines.xs);
        const by = nearest([ny, ny + w.h / 2, ny + w.h], lines.ys);
        if (bx) { nx = Math.round(nx + bx.d); gx = bx.at; }
        if (by) { ny = Math.round(ny + by.d); gy = by.at; }
      }
      w.x = clamp(nx, -w.w + 20, STAGE.w - 20);
      w.y = clamp(ny, -w.h + 20, STAGE.h - 20);
    } else {
      const m = drag.mode;
      // posição da borda que está sendo puxada, com grade e ímã
      const edge = (v, axis) => {
        const g = snapTo(v);
        if (!magnet) return g;
        const b = nearest([g], axis === 'x' ? lines.xs : lines.ys);
        if (!b) return g;
        if (axis === 'x') gx = b.at; else gy = b.at;
        return Math.round(b.at);
      };
      let { x, y, w: ww, h } = s;
      if (m.includes('e')) ww = edge(s.x + s.w + dx, 'x') - x;
      if (m.includes('s')) h = edge(s.y + s.h + dy, 'y') - y;
      if (m.includes('w')) { x = edge(s.x + dx, 'x'); ww = s.x + s.w - x; }
      if (m.includes('n')) { y = edge(s.y + dy, 'y'); h = s.y + s.h - y; }
      if (ww < 20) { if (m.includes('w')) x -= 20 - ww; ww = 20; gx = null; }
      if (h < 20) { if (m.includes('n')) y -= 20 - h; h = 20; gy = null; }
      Object.assign(w, { x, y, w: ww, h });
    }
    showGuide(guideV, 'x', gx);
    showGuide(guideH, 'y', gy);
    const node = view.node(w.id);
    if (node) Object.assign(node.style, { left: `${w.x}px`, top: `${w.y}px`, width: `${w.w}px`, height: `${w.h}px` });
    placeSel();
  });

  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    hideGuides();
    if (moved) {
      redraw();
      renderProps();
      commit();
      scheduleSave();
    }
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);

  // ---------------------------------------------------------------- atalhos de teclado
  function nudge(dx, dy) {
    const w = selected && widget(selected);
    if (!w) return;
    w.x = clamp(w.x + dx, -w.w + 20, STAGE.w - 20);
    w.y = clamp(w.y + dy, -w.h + 20, STAGE.h - 20);
    redraw();
    renderProps();
    commit(false); // vários toques nas setas viram um passo só
    scheduleSave();
  }

  function onKey(ev) {
    if (work.hidden || !box.isConnected) return;
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (ev.key === 'Escape') {
      if (closeMenus()) { ev.preventDefault(); return; }
      if (!isTyping(ev.target) && selected) { select(null, { openPanel: false }); return; }
      return;
    }
    if (isTyping(ev.target)) return;
    // só reage com o foco no editor (não em outro campo da página)
    const k = ev.key.toLowerCase();
    if (ctrl && k === 'z' && !ev.shiftKey) { ev.preventDefault(); undo(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && ev.shiftKey))) { ev.preventDefault(); redo(); return; }
    if (ctrl && k === 'd' && selected) { ev.preventDefault(); const w = widget(selected); if (w) addWidget(w.type, w); return; }
    if (ctrl && (k === '=' || k === '+')) { ev.preventDefault(); stepZoom(1); return; }
    if (ctrl && k === '-') { ev.preventDefault(); stepZoom(-1); return; }
    if (ctrl && k === '0') { ev.preventDefault(); zoom = 1; fit(); return; }
    if (ctrl) return;
    const step = ev.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[ev.key] && selected && (wrap.contains(ev.target) || ev.target === document.body)) {
      ev.preventDefault();
      nudge(...moves[ev.key]);
    } else if ((ev.key === 'Delete' || (ev.key === 'Backspace' && wrap.contains(ev.target))) && selected) {
      ev.preventDefault();
      removeWidget(selected);
    }
  }
  document.addEventListener('keydown', onKey);

  // ---------------------------------------------------------------- widgets: adicionar, camadas
  function addWidget(type, copyFrom) {
    if (current.widgets.length >= MAX_WIDGETS) {
      show(t('ed.maxWidgets'));
      return;
    }
    const id = randomId();
    let w;
    if (copyFrom) w = { ...structuredClone(copyFrom), id, x: copyFrom.x + 30, y: copyFrom.y + 30 };
    else {
      w = { ...newWidget(type, id), name: t(`w.${type}`) };
      // aparece no meio da parte visível da tela
      const vx = (wrap.scrollLeft + wrap.clientWidth / 2 - board.offsetLeft) / scale;
      const vy = (wrap.scrollTop + wrap.clientHeight / 2 - board.offsetTop) / scale;
      if (w.w < STAGE.w) w.x = clamp(Math.round(vx - w.w / 2), 0, STAGE.w - w.w);
      if (w.h < STAGE.h) w.y = clamp(Math.round(vy - w.h / 2), 0, STAGE.h - w.h);
    }
    current.widgets.push(w);
    redraw();
    select(id);
    commit();
    scheduleSave();
    show(t('ed.added', { n: w.name || t(`w.${type}`) }), 'ok');
  }

  function removeWidget(id) {
    current.widgets = current.widgets.filter((w) => w.id !== id);
    if (selected === id) selected = null;
    redraw();
    renderLayers();
    renderProps();
    commit();
    scheduleSave();
    wrap.focus({ preventScroll: true });
  }

  function renderLayers() {
    const ol = $('[data-layers]');
    $('[data-layer-count]').textContent = String(current ? current.widgets.length : 0);
    if (!current || !current.widgets.length) {
      ol.innerHTML = `<li class="ed-layer-empty">${esc(t('ed.noLayers'))}</li>`;
      return;
    }
    // a última da lista fica na frente: mostramos de cima (frente) para baixo
    ol.innerHTML = current.widgets.slice().reverse().map((w, i, arr) => {
      const label = w.name || t(`w.${w.type}`);
      return `
      <li class="ed-layer ${w.id === selected ? 'is-selected' : ''} ${w.hidden ? 'is-hidden' : ''}" data-layer="${esc(w.id)}">
        <button type="button" class="ed-layer-name" data-act="select" aria-current="${w.id === selected}">${esc(label)}${w.name && w.name !== t(`w.${w.type}`) ? ` <small>${esc(t(`w.${w.type}`))}</small>` : ''}</button>
        <span class="ed-layer-tools">
          <button type="button" data-act="toggle" title="${esc(w.hidden ? t('ed.show') : t('ed.hide'))}" aria-label="${esc(`${w.hidden ? t('ed.show') : t('ed.hide')}: ${label}`)}" aria-pressed="${!w.hidden}">${w.hidden ? '○' : '●'}</button>
          <button type="button" data-act="up" title="${esc(t('ed.up'))}" aria-label="${esc(`${t('ed.up')}: ${label}`)}" ${i === 0 ? 'disabled' : ''}>▲</button>
          <button type="button" data-act="down" title="${esc(t('ed.down'))}" aria-label="${esc(`${t('ed.down')}: ${label}`)}" ${i === arr.length - 1 ? 'disabled' : ''}>▼</button>
          <button type="button" data-act="dup" title="${esc(t('ed.dup'))}" aria-label="${esc(`${t('ed.dup')}: ${label}`)}">⧉</button>
          <button type="button" data-act="remove" class="ed-layer-del" title="${esc(t('ed.remove'))}" aria-label="${esc(`${t('ed.remove')}: ${label}`)}">✕</button>
        </span>
      </li>`;
    }).join('');
  }

  $('[data-layers]').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act]');
    const li = ev.target.closest('[data-layer]');
    if (!btn || !li) return;
    const id = li.dataset.layer;
    const i = current.widgets.findIndex((w) => w.id === id);
    const w = current.widgets[i];
    const act = btn.dataset.act;
    switch (act) {
      case 'select': select(id); return;
      case 'toggle': w.hidden = !w.hidden; break;
      case 'up':
        if (i < current.widgets.length - 1) current.widgets.splice(i, 2, current.widgets[i + 1], w);
        break;
      case 'down':
        if (i > 0) current.widgets.splice(i - 1, 2, w, current.widgets[i - 1]);
        break;
      case 'dup': addWidget(w.type, w); return;
      case 'remove': removeWidget(id); return;
      default: return;
    }
    redraw();
    renderLayers();
    commit();
    scheduleSave();
    // mantém o foco no mesmo botão depois de redesenhar a lista
    const again = $(`[data-layer="${CSS.escape(id)}"] [data-act="${act}"]`);
    if (again && !again.disabled) again.focus();
  });

  // ---------------------------------------------------------------- painel lateral (propriedades)
  function setPanel(open, persist = true) {
    if (persist) { prefs.panel = open; savePrefs(); }
    work.classList.toggle('panel-closed', !open);
    $('[data-panel-toggle]').setAttribute('aria-pressed', String(open));
    panelOpen = open;
    panel.hidden = !open;
    requestAnimationFrame(fit);
  }
  $('[data-panel-close]').addEventListener('click', () => { setPanel(false); $('[data-panel-toggle]').focus(); });
  $('[data-panel-toggle]').addEventListener('click', () => setPanel(!panelOpen));

  function fieldHtml(key, spec, value) {
    const id = `p-${key}`;
    const label = esc(t(`p.${key}`));
    switch (spec.type) {
      case 'bool':
        return `<label class="ed-check"><input type="checkbox" id="${id}" data-prop="${key}" ${value ? 'checked' : ''}> ${label}</label>`;
      case 'color':
        return `<label class="ed-field ed-color"><span>${label}</span><input type="color" id="${id}" data-prop="${key}" value="${esc(value)}"></label>`;
      case 'number':
        if (isPctField(key, spec, label)) return sliderHtml({ id, attrs: `data-prop="${key}"`, value, spec, label }); // 0.10.1
        return `<label class="ed-field"><span>${label}</span><input type="number" id="${id}" data-prop="${key}" value="${esc(value)}" min="${spec.min}" max="${spec.max}" step="${spec.step || 1}"></label>`;
      case 'select':
        return `<label class="ed-field"><span>${label}</span><select id="${id}" data-prop="${key}">${spec.options.map((o) => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(t(`p.${key}.${o}`))}</option>`).join('')}</select></label>`;
      case 'font':
        return `<label class="ed-field"><span>${label}</span><select id="${id}" data-prop="${key}">${FONTS.map((f) => `<option value="${esc(f)}" ${f === value ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label>`;
      case 'textarea':
        return `<label class="ed-field ed-wide"><span>${label}</span><textarea id="${id}" data-prop="${key}" maxlength="${spec.max || 500}" rows="3">${esc(value)}</textarea></label>`;
      case 'datetime':
        return `<label class="ed-field"><span>${label}</span><input type="datetime-local" id="${id}" data-prop="${key}" value="${esc(value)}"></label>`;
      case 'url':
        return `<label class="ed-field ed-wide"><span>${label}</span><input type="url" id="${id}" data-prop="${key}" value="${esc(value)}" maxlength="${spec.max || 600}" placeholder="https://">${mediaButtonsHtml(spec.media)}</label>`;
      case 'frame':
        return `<label class="ed-field ed-wide"><span>${label}</span><input type="url" id="${id}" data-prop="${key}" value="${esc(value)}" maxlength="${spec.max || 600}" placeholder="https://">
          <small class="auth-small">${esc(t('p.url.frameHint'))}</small></label>`;
      case 'ref': {
        if (key === 'profile') {
          // perfil de alertas (página Alertas)
          const alerts = (channelState.config && channelState.config.config && channelState.config.config.alerts) || {};
          const opts = [`<option value="" ${value ? '' : 'selected'}>${esc(alerts.mainName || t('al.profileMain'))}</option>`]
            .concat((alerts.profiles || []).map((x) => `<option value="${esc(x.id)}" ${x.id === value ? 'selected' : ''}>${esc(x.name)}</option>`));
          return `<label class="ed-field ed-wide"><span>${label}</span><select id="${id}" data-prop="${key}">${opts.join('')}</select>
            <a class="auth-small" href="#alertas">${esc(t('p.profile.manage'))}</a></label>`;
        }
        // meta do widget de meta: lista vinda do canal
        const goals = (channelState.goals && channelState.goals.goals) || [];
        const opts = [`<option value="" ${value ? '' : 'selected'}>${esc(t('p.goalId.first'))}</option>`]
          .concat(goals.map((g) => `<option value="${esc(g.id)}" ${g.id === value ? 'selected' : ''}>${esc(g.title)}</option>`));
        return `<label class="ed-field ed-wide"><span>${label}</span><select id="${id}" data-prop="${key}">${opts.join('')}</select>
          <a class="auth-small" href="#metas">${esc(t('p.goalId.manage'))}</a></label>`;
      }
      default:
        return `<label class="ed-field ed-wide"><span>${label}</span><input type="text" id="${id}" data-prop="${key}" value="${esc(value)}" maxlength="${spec.max || 200}"></label>`;
    }
  }

  function renderProps() {
    const boxProps = $('[data-props]');
    const w = selected && widget(selected);
    $('[data-panel-title]').textContent = w ? (w.name || t(`w.${w.type}`)) : t('ed.props');
    if (!w) {
      boxProps.innerHTML = `<p class="auth-small ed-pick">${esc(t('ed.pickWidget'))}</p>`;
      return;
    }
    const specs = WIDGETS[w.type].props;
    // 0.10.2: configurações em seções que abrem e fecham (só "O que mostra" aberta no começo)
    const groups = { content: [], text: [], look: [], media: [] };
    for (const [k, spec] of Object.entries(specs)) groups[propGroup(k, spec, specs)].push(fieldHtml(k, spec, w.props[k]));
    const sec = (id, title, body) => `
      <details class="ed-sec" data-grp="${id}" ${openGroups.has(id) ? 'open' : ''}>
        <summary>${esc(title)}</summary>
        <div class="ed-props-grid">${body}</div>
      </details>`;
    boxProps.innerHTML = `
      <p class="auth-small ed-type">${esc(t(`w.${w.type}`))} · ${esc(t(`w.hint.${w.type}`))}</p>
      <div class="ed-props-grid">
        <label class="ed-field ed-wide"><span>${esc(t('p.name'))}</span><input type="text" maxlength="40" data-base="name" value="${esc(w.name)}"></label>
        <div class="ed-quick ed-wide">
          <button type="button" class="gb-btn small" data-quick="dup">${esc(t('ed.dup'))}</button>
          <button type="button" class="gb-btn small danger" data-quick="remove">${esc(t('ed.remove'))}</button>
        </div>
      </div>
      ${['content', 'text', 'look', 'media'].filter((g) => groups[g].length).map((g) => sec(g, t(`ed.grp.${g}`), groups[g].join(''))).join('')}
      ${w.type === 'alert' ? alertSectionHtml(w) : ''}
      ${sec('pos', t('ed.posSize'), `
        ${['x', 'y', 'w', 'h'].map((k) => `<label class="ed-field"><span>${esc(t(`p.${k}`))}</span><input type="number" data-base="${k}" value="${w[k]}" step="1" inputmode="numeric"></label>`).join('')}
        <div class="ed-quick ed-wide">
          <button type="button" class="gb-btn small" data-quick="center">${esc(t('ed.center'))}</button>
          <button type="button" class="gb-btn small" data-quick="full">${esc(t('ed.fillScreen'))}</button>
        </div>`)}`;
    lookDeps(w);
  }

  /** 0.11.0: esconde os campos que não valem (cor/espessura da borda só com a borda ligada etc.). */
  function lookDeps(w) {
    const box = $('[data-props]');
    applyLookDeps(box, w.props, 'prop');
    const af = box.querySelector('[data-alert-form]');
    if (af && w.type === 'alert' && alertEd.settings) applyLookDeps(af, alertCfg(w));
  }

  // 0.10.2: em que seção do painel fica cada configuração (pelo nome; serve para todos os widgets)
  const openGroups = new Set(['content', 'alerts', 'al-media']);
  const TEXT_RE = /^(font|fontSize|textColor|nameBold|bold|italic|align|shadow|strokeOn|strokeColor|strokeWidth|lineHeight|nameColorMode|nameColor|labelColor|nameSize)$/;
  const LOOK_RE = /^(bg|msgBg|msgBorder|box)|^(radius|padding|gap|accentColor|accent2Color|barColor2?|trackColor|trackOpacity|colorA|colorB|color2|gradient|opacity|borderWidth|borderColor|blur|sceneOpacity|platformBorder|barMode|barTwitch|barYoutube|barSolid|barWidth|fit|shape)$/;
  const MEDIA_RE = /^(sounds|sound|volume|muted|loop|tts)$/;
  function propGroup(key, spec, specs) {
    const hasText = Boolean(specs.font);
    if (LOOK_RE.test(key)) return 'look';
    if (TEXT_RE.test(key)) return hasText ? 'text' : 'look';
    if (spec.type === 'url' || MEDIA_RE.test(key)) return 'media';
    if (spec.type === 'color') return hasText && key === 'color' ? 'text' : 'look';
    return 'content';
  }
  // lembra quais seções ficaram abertas (o painel é redesenhado ao trocar de widget)
  $('[data-props]').addEventListener('toggle', (ev) => {
    const d = ev.target;
    if (!(d instanceof HTMLDetailsElement) || !d.dataset.grp) return;
    if (d.open) openGroups.add(d.dataset.grp); else openGroups.delete(d.dataset.grp);
  }, true);

  // ---------------------------------------------------------------- 0.10.1: alertas configurados aqui mesmo
  // No widget de alertas, o painel mostra o formulário de cada tipo (imagem/vídeo, som, texto, animação, voz) do
  // perfil que o widget usa. Grava nas configurações do canal (as mesmas da página Alertas).
  const alertEd = { settings: null, loading: false, type: 'follow', saver: null };
  function loadAlertSettings() {
    if (alertEd.loading || alertEd.settings) return;
    alertEd.loading = true;
    loadSettings().then((s) => {
      alertEd.loading = false;
      if (s.error) { show(errorText(s.error)); return; }
      alertEd.settings = s;
      alertEd.saver = autoSaver('alerts', () => alertEd.settings.alerts, null, show);
      const w = selected && widget(selected);
      if (w && w.type === 'alert') renderProps();
    });
  }
  function alertCfg(w) {
    const types = alertTypesFor(alertEd.settings.alerts, w.props.profile);
    return types[alertEd.type];
  }
  function alertSectionHtml(w) {
    if (!alertEd.settings) {
      loadAlertSettings();
      return `<p class="auth-small">${esc(t('site.loading'))}</p>`;
    }
    const on = ALERT_TYPES.filter((k) => w.props[k] !== false);
    if (!on.length) return '';
    if (!on.includes(alertEd.type)) alertEd.type = on[0];
    const cfg = alertCfg(w);
    const hasMsg = ALERT_HAS_MESSAGE.includes(alertEd.type);
    const groups = Object.entries(ALERT_GROUPS)
      .map(([g, keys]) => [g, keys.filter((k) => hasMsg || (k !== 'showMessage' && k !== 'tts'))])
      .filter(([, keys]) => keys.length);
    const al = alertEd.settings.alerts;
    const prof = (al.profiles || []).find((x) => x.id === w.props.profile);
    return `
      <details class="ed-sec" data-grp="alerts" ${openGroups.has('alerts') ? 'open' : ''}>
      <summary>${esc(t('ed.alertCfg'))} <span class="ed-save" data-al-save aria-live="polite"></span></summary>
      <div class="ed-props-grid ed-alert-cfg" data-alert-form>
        <p class="auth-small ed-wide">${esc(t('ed.alertCfgHint', { p: prof ? prof.name : (al.mainName || t('al.profileMain')) }))}</p>
        <label class="ed-field ed-wide"><span>${esc(t('ed.alertType'))}</span><select data-al-type>
          ${on.map((k) => `<option value="${k}" ${k === alertEd.type ? 'selected' : ''}>${esc(t(`al.type.${k}`))}</option>`).join('')}
        </select></label>
        ${lvField('al.f', 'enabled', ALERT_SPEC.enabled, cfg.enabled)}
        ${groups.map(([g, keys]) => `
          <details class="ed-sub ed-wide" data-grp="al-${g}" ${openGroups.has(`al-${g}`) ? 'open' : ''}><summary>${esc(t(`al.group.${g}`))}</summary>
            <div class="ed-props-grid">${keys.map((k) => lvField('al.f', k, ALERT_SPEC[k], cfg[k])).join('')}
              ${g === 'media' ? `<p class="auth-small ed-wide" data-def-sound>${esc(defSoundText(cfg))}</p>
              <button type="button" class="gb-btn small" data-hear-def>▶ ${esc(t('al.defSoundHear'))}</button>` : ''}</div>
          </details>`).join('')}
        <p class="auth-small ed-wide"><a href="#alertas">${esc(t('ed.alertMore'))}</a></p>
      </div>
      </details>`;
  }
  // 0.10.8: qual som o alerta toca (escolhido, padrão do tipo ou nenhum)
  function defSoundText(cfg) {
    return cfg.sound ? t('al.defSoundOwn') : cfg.noSound ? t('al.defSoundOff') : t('al.defSound', { n: t(`al.type.${alertEd.type}`) });
  }

  function alertChanged(ev) {
    const w = selected && widget(selected);
    if (!w || w.type !== 'alert' || !alertEd.settings) return;
    if (ev.target.matches('[data-al-type]')) {
      alertEd.type = ev.target.value;
      renderProps();
      return;
    }
    if (!readField(ev.target, ALERT_SPEC, alertCfg(w))) return;
    lookDeps(w);
    const ds = $('[data-def-sound]');
    if (ds) ds.textContent = defSoundText(alertCfg(w));
    // a prévia do editor e o OBS usam a configuração nova
    const base = (channelState.config && channelState.config.config) || {};
    const msg = { t: 'config', config: { ...base, alerts: alertEd.settings.alerts } };
    keepChannel(channelState, msg);
    if (view) view.channel(msg);
    const st = $('[data-al-save]');
    if (st) st.textContent = t('ed.saving');
    alertEd.saver.schedule();
    clearTimeout(alertEd.stTimer);
    alertEd.stTimer = setTimeout(() => { const s = $('[data-al-save]'); if (s) s.textContent = t('ed.saved'); }, 1600);
  }
  $('[data-props]').addEventListener('change', (ev) => { if (ev.target.closest('[data-alert-form]')) alertChanged(ev); });
  $('[data-props]').addEventListener('input', (ev) => {
    if (ev.target.closest('[data-alert-form]') && ev.target.type !== 'checkbox' && !ev.target.matches('select')) alertChanged(ev);
  });
  onLeavePage(() => { if (alertEd.saver) alertEd.saver.flush(); });

  $('[data-props]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-quick]');
    const w = selected && widget(selected);
    if (w && w.type === 'alert' && ev.target.closest('[data-hear-def]') && alertEd.settings) { playDefaultSound(alertEd.type, alertCfg(w).volume ?? 70); return; } // 0.10.8
    if (!b || !w) return;
    const q = b.dataset.quick;
    if (q === 'dup') { addWidget(w.type, w); return; }
    if (q === 'remove') { removeWidget(w.id); return; }
    if (q === 'center') { w.x = Math.round((STAGE.w - w.w) / 2); w.y = Math.round((STAGE.h - w.h) / 2); }
    if (q === 'full') Object.assign(w, { x: 0, y: 0, w: STAGE.w, h: STAGE.h });
    redraw();
    renderProps();
    commit();
    scheduleSave();
  });

  $('[data-props]').addEventListener('input', (ev) => {
    const w = selected && widget(selected);
    if (!w) return;
    const input = ev.target;
    if (input.dataset.base) {
      const k = input.dataset.base;
      if (k === 'name') {
        w.name = input.value.slice(0, 40);
        $('[data-panel-title]').textContent = w.name || t(`w.${w.type}`);
      } else {
        const n = Math.round(Number(input.value));
        if (input.value === '' || !Number.isFinite(n)) return;
        w[k] = k === 'w' || k === 'h' ? clamp(n, 20, STAGE[k] * 2) : n;
      }
      if (k === 'name') renderLayers();
    } else if (input.dataset.prop) {
      const k = input.dataset.prop;
      const spec = WIDGETS[w.type].props[k];
      const raw = spec.type === 'bool' ? input.checked : input.value;
      if (spec.type === 'number' && input.value === '') return;
      w.props[k] = cleanProp(spec, raw);
      lookDeps(w);
    } else return;
    redraw();
    commit(false);
    scheduleSave();
  });

  // ---------------------------------------------------------------- menus da barra: adicionar e emular
  const addMenu = $('[data-add-menu]');
  const emuMenu = $('[data-emu-menu]');
  const sub = $('[data-sub]');
  const addBtn = $('[data-open-add]');
  const emuBtn = $('[data-open-emu]');

  function placeMenu(menu, btn) {
    // abre logo acima da barra, alinhado ao botão, sem sair da área do editor
    const wr = work.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const dr = dock.getBoundingClientRect();
    menu.style.left = '0px';
    menu.style.bottom = `${Math.round(wr.bottom - dr.top + 8)}px`;
    // nunca mais alto que o espaço entre o topo do editor e a barra
    const room = `${Math.max(160, Math.round(dr.top - wr.top - 16))}px`;
    menu.style.setProperty('--menu-room', room);
    const mw = menu.offsetWidth;
    const left = clamp(br.left - wr.left, 8, Math.max(8, wr.width - mw - 8));
    menu.style.left = `${Math.round(left)}px`;
  }

  function closeMenus() {
    let closed = false;
    for (const [m, b] of [[addMenu, addBtn], [emuMenu, emuBtn]]) {
      if (!m.hidden) {
        m.hidden = true;
        b.setAttribute('aria-expanded', 'false');
        closed = true;
      }
    }
    if (closed) closeSub();
    return closed;
  }

  function itemHtml(type) {
    return `<button type="button" class="ed-item" role="menuitem" data-add="${type}">
      <strong>${esc(t(`w.${type}`))}</strong><span>${esc(t(`w.hint.${type}`))}</span></button>`;
  }

  const available = (types) => types.filter((ty) => WIDGETS[ty] && !WIDGETS[ty].soon);
  // tipos que não estão em nenhuma categoria entram em "Estático / personalizado"
  const listed = new Set(CATEGORIES.flatMap((c) => c.types));
  const extra = Object.keys(WIDGETS).filter((ty) => !listed.has(ty));
  const catTypes = (c) => available(c.id === 'static' ? [...c.types, ...extra] : c.types);

  function closeSub() {
    sub.hidden = true;
    box.querySelectorAll('[data-cat]').forEach((b) => { b.setAttribute('aria-expanded', 'false'); b.classList.remove('is-open'); });
  }

  function openSub(catId, focusFirst) {
    const c = CATEGORIES.find((x) => x.id === catId);
    if (!c) return;
    box.querySelectorAll('[data-cat]').forEach((b) => {
      const on = b.dataset.cat === catId;
      b.setAttribute('aria-expanded', String(on));
      b.classList.toggle('is-open', on);
    });
    sub.innerHTML = `
      <div class="ed-sub-head">
        <button type="button" class="ed-tool ed-sub-back" data-sub-back aria-label="${esc(t('ed.back'))}">${icon('back')}</button>
        <strong>${esc(t(`ed.cat.${c.id}`))}</strong>
      </div>
      ${catTypes(c).map(itemHtml).join('')}`;
    sub.hidden = false;
    if (focusFirst) { const f = sub.querySelector('[data-add]'); if (f) f.focus(); }
  }

  addBtn.addEventListener('click', () => {
    const open = addMenu.hidden;
    closeMenus();
    if (!open) return;
    addMenu.hidden = false;
    addBtn.setAttribute('aria-expanded', 'true');
    const s = $('[data-search]');
    s.value = '';
    renderSearch('');
    placeMenu(addMenu, addBtn);
    s.focus();
  });

  emuBtn.addEventListener('click', () => {
    const open = emuMenu.hidden;
    closeMenus();
    if (!open) return;
    emuMenu.hidden = false;
    emuBtn.setAttribute('aria-expanded', 'true');
    placeMenu(emuMenu, emuBtn);
    const f = emuMenu.querySelector('[data-emu]');
    if (f) f.focus();
  });

  function renderSearch(q) {
    const term = q.trim().toLowerCase();
    const results = $('[data-results]');
    $('[data-cats]').hidden = Boolean(term);
    results.hidden = !term;
    if (!term) return;
    closeSub();
    const all = available(Object.keys(WIDGETS));
    const found = all.filter((ty) => `${t(`w.${ty}`)} ${t(`w.hint.${ty}`)} ${ty}`.toLowerCase().includes(term));
    results.innerHTML = found.length ? found.map(itemHtml).join('') : `<p class="auth-small ed-noresult">${esc(t('ed.noResult'))}</p>`;
  }
  $('[data-search]').addEventListener('input', (ev) => renderSearch(ev.target.value));
  $('[data-search]').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      const f = addMenu.querySelector('[data-results] [data-add]');
      if (f) { ev.preventDefault(); f.click(); }
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      const f = addMenu.querySelector('[data-results]:not([hidden]) [data-add], [data-cats]:not([hidden]) [data-cat]');
      if (f) f.focus();
    }
  });

  addMenu.addEventListener('click', (ev) => {
    const add = ev.target.closest('[data-add]');
    if (add) {
      closeMenus();
      addWidget(add.dataset.add);
      return;
    }
    if (ev.target.closest('[data-sub-back]')) {
      const open = box.querySelector('[data-cat].is-open');
      closeSub();
      if (open) open.focus();
      return;
    }
    const cat = ev.target.closest('[data-cat]');
    if (cat) {
      if (cat.classList.contains('is-open')) closeSub();
      else openSub(cat.dataset.cat, ev.detail === 0); // pelo teclado, o foco vai para o primeiro widget
    }
  });
  // no computador o submenu abre ao passar o mouse
  addMenu.addEventListener('pointerover', (ev) => {
    const cat = ev.target.closest('[data-cat]');
    if (cat && ev.pointerType === 'mouse' && !cat.classList.contains('is-open')) openSub(cat.dataset.cat, false);
  });

  // setas para andar nos itens dos menus
  for (const menu of [addMenu, emuMenu]) {
    menu.addEventListener('keydown', (ev) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(ev.key) || isTyping(ev.target)) return;
      const cat = ev.target.closest('[data-cat]');
      if (cat && ev.key === 'ArrowRight') { ev.preventDefault(); openSub(cat.dataset.cat, true); return; }
      if (ev.target.closest('[data-sub]') && ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const open = box.querySelector('[data-cat].is-open');
        closeSub();
        if (open) open.focus();
        return;
      }
      const scope = ev.target.closest('[data-sub], [data-cats], [data-results]') || menu;
      const items = [...scope.querySelectorAll('[role="menuitem"]')].filter((x) => x.offsetParent);
      const i = items.indexOf(ev.target);
      if (i < 0 || !items.length) return;
      ev.preventDefault();
      const d = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : -1;
      items[(i + d + items.length) % items.length].focus();
    });
  }

  document.addEventListener('pointerdown', onOutside, true);
  function onOutside(ev) {
    if (ev.target.closest && (ev.target.closest('[data-add-menu], [data-emu-menu], [data-open-add], [data-open-emu]'))) return;
    closeMenus();
    const more = $('.ed-more');
    if (more && more.open && !ev.target.closest('.ed-more')) more.open = false;
    const links = $('[data-links]');
    if (links && links.open && !ev.target.closest('[data-links]')) links.open = false;
  }
  addMenu.addEventListener('focusout', () => setTimeout(() => {
    if (!addMenu.hidden && !addMenu.contains(document.activeElement) && document.activeElement !== addBtn && document.hasFocus()) {
      addMenu.hidden = true; addBtn.setAttribute('aria-expanded', 'false'); closeSub();
    }
  }));
  emuMenu.addEventListener('focusout', () => setTimeout(() => {
    if (!emuMenu.hidden && !emuMenu.contains(document.activeElement) && document.activeElement !== emuBtn && document.hasFocus()) {
      emuMenu.hidden = true; emuBtn.setAttribute('aria-expanded', 'false');
    }
  }));
  // ao fechar um menu pelo Esc, o foco volta para o botão que o abriu
  work.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (addMenu.contains(ev.target)) setTimeout(() => addBtn.focus());
    else if (emuMenu.contains(ev.target)) setTimeout(() => emuBtn.focus());
  }, true);

  // emular: usa o simulador de eventos (o evento chega pelo tempo real, como os de verdade)
  const realBox = $('[data-emu-real]');
  realBox.checked = (() => { try { return JSON.parse(localStorage.getItem('ed_emu_real') || 'false'); } catch (e) { return false; } })();
  realBox.addEventListener('change', () => { try { localStorage.setItem('ed_emu_real', JSON.stringify(realBox.checked)); } catch (e) { /* */ } });
  const EMU_TEXT = { chat: () => t('ed.emuChat'), emotes: () => '' };
  emuMenu.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-emu], [data-game]');
    if (!b || b.getAttribute('aria-busy') === 'true') return;
    b.setAttribute('aria-busy', 'true'); // sem "disabled": o botão continua com o foco e o menu fica aberto
    let r;
    if (b.dataset.game) {
      r = await api('/api/giveaway/action', { method: 'POST', body: { action: 'test-game', mode: b.dataset.game, bots: 20 } });
    } else {
      const type = b.dataset.emu;
      r = await api('/api/simulate', { method: 'POST', body: { type, real: realBox.checked, name: t('sim.defaultName'), text: EMU_TEXT[type] ? EMU_TEXT[type]() : '' } });
    }
    b.removeAttribute('aria-busy');
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else show(t('ed.emuSent', { n: b.textContent.trim() }), 'ok');
  });

  // ---------------------------------------------------------------- barra: desfazer, zoom, tela cheia, grade, som
  // 0.10.2: "Salvar" grava já (o editor também grava sozinho)
  $('[data-save-now]').addEventListener('click', () => {
    commit();
    clearTimeout(saveTimer);
    saveState.textContent = t('ed.saving');
    save();
    if (alertEd.saver) alertEd.saver.flush();
  });
  $('[data-undo]').addEventListener('click', undo);
  $('[data-redo]').addEventListener('click', redo);
  $('[data-zoom-in]').addEventListener('click', () => stepZoom(1));
  $('[data-zoom-out]').addEventListener('click', () => stepZoom(-1));
  $('[data-fit]').addEventListener('click', () => { zoom = 1; fit(); wrap.scrollTo(0, 0); });

  const fullBtn = $('[data-full]');
  fullBtn.hidden = !document.fullscreenEnabled;
  fullBtn.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await work.requestFullscreen();
    } catch (e) { show(t('ed.fullFail')); }
  });
  const onFull = () => {
    const on = document.fullscreenElement === work;
    fullBtn.setAttribute('aria-label', on ? t('ed.fullscreenExit') : t('ed.fullscreen'));
    fullBtn.title = fullBtn.getAttribute('aria-label');
    work.classList.toggle('is-full', on);
    requestAnimationFrame(fit);
  };
  document.addEventListener('fullscreenchange', onFull);

  function renderGrid() {
    gridEl.hidden = !prefs.grid;
    $('[data-grid-toggle]').setAttribute('aria-pressed', String(prefs.grid));
  }
  $('[data-grid-toggle]').addEventListener('click', () => {
    prefs.grid = !prefs.grid;
    savePrefs();
    renderGrid();
    show(prefs.grid ? t('ed.gridOn') : t('ed.gridOff'), 'ok');
  });

  const soundBtn = $('[data-sound]');
  soundBtn.addEventListener('click', () => {
    prefs.sound = !prefs.sound;
    savePrefs();
    soundBtn.setAttribute('aria-pressed', String(prefs.sound));
    soundBtn.innerHTML = icon(prefs.sound ? 'sound' : 'mute');
    if (current) { mountView(); placeSel(); }
    show(prefs.sound ? t('ed.soundOn') : t('ed.soundOff'), 'ok');
  });

  // a barra pode ser arrastada pela alça (fica onde a pessoa deixar)
  const grip = $('[data-grip]');
  function placeDock(pos) {
    if (!pos) { dock.style.left = ''; dock.style.bottom = ''; dock.classList.remove('is-moved'); return; }
    const wr = work.getBoundingClientRect();
    const x = clamp(pos.x, 4, Math.max(4, wr.width - dock.offsetWidth - 4));
    const y = clamp(pos.y, 4, Math.max(4, wr.height - dock.offsetHeight - 4));
    dock.classList.add('is-moved');
    dock.style.left = `${Math.round(x)}px`;
    dock.style.bottom = `${Math.round(y)}px`;
  }
  let dockDrag = null;
  grip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const wr = work.getBoundingClientRect();
    const dr = dock.getBoundingClientRect();
    dockDrag = { dx: ev.clientX - dr.left, dy: dr.bottom - ev.clientY, wr };
    grip.setPointerCapture(ev.pointerId);
    closeMenus();
  });
  grip.addEventListener('pointermove', (ev) => {
    if (!dockDrag) return;
    const { wr } = dockDrag;
    placeDock({ x: ev.clientX - wr.left - dockDrag.dx, y: wr.bottom - ev.clientY - dockDrag.dy });
  });
  grip.addEventListener('pointerup', () => { dockDrag = null; });
  // pelo teclado: setas movem a barra; Enter/duplo clique volta ao meio
  grip.addEventListener('keydown', (ev) => {
    const d = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[ev.key];
    if (!d) return;
    ev.preventDefault();
    const wr = work.getBoundingClientRect();
    const dr = dock.getBoundingClientRect();
    placeDock({ x: dr.left - wr.left + d[0], y: wr.bottom - dr.bottom + d[1] });
  });
  grip.addEventListener('dblclick', () => placeDock(null));
  grip.addEventListener('click', (ev) => { if (ev.detail === 0) placeDock(null); });

  // ---------------------------------------------------------------- tempo real
  const recentEvents = [];
  // estado do canal (configurações dos alertas, metas, top, fila): guardado para redesenhar ao trocar de overlay
  const channelState = {};

  const pill = $('[data-rt]');
  const conn = connectRealtime({
    async getTicket() {
      const r = await api('/api/realtime/ticket', { method: 'POST', body: {} });
      if (r.ok && !r.data.realtime) return { error: 'realtime_not_configured', fatal: true };
      if (r.status === 401) return { error: 'unauthorized', fatal: true };
      return r.ok ? r.data : { error: r.data.error || 'offline' };
    },
    onMessage(m) {
      if (m.t === 'history') {
        recentEvents.splice(0, recentEvents.length, ...(m.events || []));
        if (view) view.history(recentEvents);
      } else if (m.t === 'event') {
        recentEvents.push(m.e);
        if (recentEvents.length > 80) recentEvents.shift();
        if (view) view.event(m.e);
      } else if (['config', 'goals', 'top', 'alertctl', 'celebrate', 'gw', 'game', 'gameInput', 'gameEnd', 'stats', 'poll'].includes(m.t)) {
        keepChannel(channelState, m);
        if (view) view.channel(m);
        const w = selected && widget(selected);
        if (m.t === 'goals' && w && w.type === 'goal' && !$('[data-props]').contains(document.activeElement)) renderProps();
      }
    },
    onState(state) {
      pill.textContent = t(`rt.${state === 'revoked' ? 'unavailable' : state}`);
      pill.dataset.state = state;
    },
  });

  const beforeUnload = () => flushSave();
  window.addEventListener('beforeunload', beforeUnload);
  onLeavePage(() => {
    flushSave();
    conn.close();
    ro.disconnect();
    clearTimeout(commitTimer);
    window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('fullscreenchange', onFull);
    if (document.fullscreenElement === work) document.exitFullscreen().catch(() => {});
    if (view) view.destroy();
  });

  renderGrid();
  setPanel(prefs.panel && !window.matchMedia('(max-width: 900px)').matches, false);
  renderUndo();
  await loadList(params.get('id'));
}
