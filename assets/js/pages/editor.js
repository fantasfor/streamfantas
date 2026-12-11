// Editor de overlays (estilo StreamElements): vários overlays, widgets arrastáveis numa tela 1920x1080,
// propriedades geradas a partir do esquema, salvamento automático e prévia ao vivo no OBS.
import { t, getLang } from '../i18n.js';
import { loadMe, api } from '../session.js';
import { esc, errorText } from '../util.js';
import { connectRealtime } from '../realtime.js';
import { onLeavePage } from '../page-life.js';
import { needLoginHtml, wireDevLogin } from './need-login.js';
import { renderOverlay, keepChannel, replayChannel } from '../widgets/render.js';
import { WIDGETS, WIDGET_GROUPS, FONTS, STAGE, MAX_WIDGETS, newWidget, cleanProp } from '../widgets/schema.js';
import { mediaButtonsHtml, wireMediaButtons } from './media-picker.js';

const TESTS = ['chat', 'follow', 'sub', 'gift', 'bits', 'raid', 'superchat', 'supersticker', 'member', 'milestone'];
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const SAVE_DELAY = 700;

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

export function overlayUrl(o) {
  const base = location.pathname.replace(/[^/]*$/, '');
  return `${location.origin}${base}overlay.html#${o.id}.${o.key}`;
}

export async function initEditorPage(root, params) {
  const box = root.querySelector('#ed-root');
  const { me, offline } = await loadMe({ force: true });
  if (!me) {
    box.innerHTML = needLoginHtml(t('ed.title'), 'ed.needLogin', offline);
    wireDevLogin(box, () => initEditorPage(root, new URLSearchParams()));
    return;
  }

  box.innerHTML = `
    <div class="page-head ed-head">
      <h1>${esc(t('ed.title'))} <span class="rt-pill" data-rt>${esc(t('rt.connecting'))}</span></h1>
      <p>${esc(t('ed.lead'))}</p>
    </div>
    <div class="ed-notice" aria-live="polite"></div>
    <div class="panel ed-bar">
      <div class="ed-bar-row">
        <label class="ed-field"><span>${esc(t('ed.overlays'))}</span><select data-list></select></label>
        <label class="ed-field"><span>${esc(t('ed.name'))}</span><input type="text" maxlength="60" data-name></label>
        <div class="ed-field ed-new">
          <span>${esc(t('ed.new'))}</span>
          <div class="ed-inline">
            <select data-template aria-label="${esc(t('ed.new'))}">
              <option value="starter">${esc(t('ed.tpl.starter'))}</option>
              <option value="chat">${esc(t('ed.tpl.chat'))}</option>
              <option value="giveaway">${esc(t('ed.tpl.giveaway'))}</option>
              <option value="labels">${esc(t('ed.tpl.labels'))}</option>
              <option value="poll">${esc(t('ed.tpl.poll'))}</option>
              <option value="emotes">${esc(t('ed.tpl.emotes'))}</option>
              <option value="blank">${esc(t('ed.tpl.blank'))}</option>
            </select>
            <button type="button" class="gb-btn small primary" data-new>+</button>
          </div>
        </div>
        <span class="ed-save" data-save-state></span>
      </div>
      <div class="ed-bar-row ed-url" data-url-row>
        <label class="ed-field ed-grow"><span>${esc(t('ed.urlLabel'))}</span><input type="text" readonly data-url spellcheck="false"></label>
        <button type="button" class="gb-btn small primary" data-copy>${esc(t('ed.copyUrl'))}</button>
        <button type="button" class="gb-btn small" data-rotate>${esc(t('ed.rotate'))}</button>
        <a class="gb-btn small" data-open target="_blank" rel="noopener">${esc(t('ed.open'))}</a>
        <button type="button" class="gb-btn small" data-dup-overlay>${esc(t('ed.dupOverlay'))}</button>
        <button type="button" class="gb-btn small danger" data-delete>${esc(t('ed.delete'))}</button>
      </div>
    </div>
    <div class="ed-empty panel" data-empty hidden>
      <p>${esc(t('ed.none'))}</p>
    </div>
    <div class="ed-main" data-main hidden>
      <div class="ed-stage-col">
        <div class="ed-stage-wrap" data-wrap tabindex="0" aria-label="1920x1080">
          <div class="ed-stage" data-stage></div>
          <div class="ed-sel" data-sel hidden>${HANDLES.map((h) => `<span class="ed-h ed-h-${h}" data-h="${h}"></span>`).join('')}</div>
        </div>
        <p class="auth-small ed-keys">${esc(t('ed.keys'))} <span class="ed-mobile-hint">${esc(t('ed.mobile'))}</span></p>
        <div class="ed-tests">
          <strong>${esc(t('ed.test'))}:</strong>
          ${TESTS.map((k) => `<button type="button" class="gb-btn small" data-test="${k}">${esc(t(`test.${k}`))}</button>`).join('')}
          <a class="gb-btn small primary" href="#simulador" target="_blank" rel="noopener" title="${esc(t('ed.simHint'))}">${esc(t('nav.simulator'))}</a>
        </div>
        <div class="ed-tests">
          <strong>${esc(t('gw.testGame'))}:</strong>
          ${['arena', 'shooter', 'race'].map((k) => `<button type="button" class="gb-btn small" data-game="${k}">${esc(t(`gw.mode.${k}`))}</button>`).join('')}
        </div>
      </div>
      <div class="ed-side">
        <div class="panel">
          <h2>${esc(t('ed.add'))}</h2>
          ${WIDGET_GROUPS.map((g) => `
            <h3 class="ed-add-group">${esc(t(`ed.group.${g}`))}</h3>
            <div class="ed-add">
              ${Object.keys(WIDGETS).filter((type) => (WIDGETS[type].group || 'site') === g && !WIDGETS[type].soon)
                .map((type) => `<button type="button" class="gb-btn small" data-add="${type}" title="${esc(t(`w.hint.${type}`))}">+ ${esc(t(`w.${type}`))}</button>`).join('')}
            </div>`).join('')}
        </div>
        <div class="panel">
          <h2>${esc(t('ed.layers'))}</h2>
          <ol class="ed-layers" data-layers></ol>
        </div>
        <div class="panel">
          <h2>${esc(t('ed.props'))}</h2>
          <div class="ed-props" data-props></div>
        </div>
      </div>
    </div>`;

  const $ = (sel) => box.querySelector(sel);
  const noticeBox = $('.ed-notice');
  const show = (text, kind = 'error') => {
    noticeBox.innerHTML = text ? `<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${esc(text)}</div>` : '';
  };
  const wrap = $('[data-wrap]');
  const stage = $('[data-stage]');
  const sel = $('[data-sel]');
  const lang = getLang();
  wireMediaButtons(box, show);

  let overlays = [];
  let current = null; // { id, name, widgets, key, keyVersion }
  let view = null;
  let selected = null;
  let scale = 1;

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

  // ---------------------------------------------------------------- lista de overlays
  function renderList() {
    const list = $('[data-list]');
    list.innerHTML = overlays.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('');
    if (current) list.value = current.id;
    $('[data-empty]').hidden = overlays.length > 0;
    $('[data-main]').hidden = !current;
    $('[data-url-row]').hidden = !current;
    $('[data-name]').disabled = !current;
  }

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
    if (view) view.destroy();
    view = renderOverlay(stage, current, { preview: true, lang });
    for (const m of replayChannel(channelState)) view.channel(m);
    if (recentEvents.length) view.history(recentEvents);
    fit();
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
    ev.target.disabled = true;
    const template = $('[data-template]').value;
    const sel = $('[data-template]');
    const name = { starter: 'Overlay', chat: 'Chat', blank: 'Overlay' }[template] || sel.options[sel.selectedIndex].textContent.trim() || 'Overlay';
    const r = await api('/api/overlays', { method: 'POST', body: { name: `${name} ${overlays.length + 1}`.slice(0, 60), template } });
    ev.target.disabled = false;
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    await loadList(r.data.overlay.id);
  });

  $('[data-dup-overlay]').addEventListener('click', async (ev) => {
    flushSave();
    ev.target.disabled = true;
    const r = await api('/api/overlays', { method: 'POST', body: { name: `${current.name} (${t('ed.copy')})`.slice(0, 60), copyFrom: current.id } });
    ev.target.disabled = false;
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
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
    if (view) view.destroy();
    view = null;
    current = null;
    await loadList();
  });

  // ---------------------------------------------------------------- palco: escala e seleção
  function fit() {
    scale = wrap.clientWidth / STAGE.w;
    stage.style.transform = `scale(${scale})`;
    placeSel();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(wrap);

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

  function select(id) {
    selected = id;
    placeSel();
    renderLayers();
    renderProps();
  }

  function redraw() {
    view.update(current);
    placeSel();
  }

  // arrastar (mover) e alças (redimensionar)
  let drag = null;
  wrap.addEventListener('pointerdown', (ev) => {
    if (!current) return;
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
    if (drag.mode === 'move') {
      w.x = clamp(s.x + dx, -w.w + 20, STAGE.w - 20);
      w.y = clamp(s.y + dy, -w.h + 20, STAGE.h - 20);
    } else {
      const m = drag.mode;
      let { x, y, w: ww, h } = s;
      if (m.includes('e')) ww = s.w + dx;
      if (m.includes('s')) h = s.h + dy;
      if (m.includes('w')) { ww = s.w - dx; x = s.x + dx; }
      if (m.includes('n')) { h = s.h - dy; y = s.y + dy; }
      if (ww < 20) { if (m.includes('w')) x -= 20 - ww; ww = 20; }
      if (h < 20) { if (m.includes('n')) y -= 20 - h; h = 20; }
      Object.assign(w, { x, y, w: ww, h });
    }
    const node = view.node(w.id);
    if (node) Object.assign(node.style, { left: `${w.x}px`, top: `${w.y}px`, width: `${w.w}px`, height: `${w.h}px` });
    placeSel();
  });

  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) {
      redraw();
      renderProps();
      scheduleSave();
    }
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);

  wrap.addEventListener('keydown', (ev) => {
    const w = selected && widget(selected);
    if (!w) return;
    const step = ev.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[ev.key]) {
      ev.preventDefault();
      w.x = clamp(w.x + moves[ev.key][0], -w.w + 20, STAGE.w - 20);
      w.y = clamp(w.y + moves[ev.key][1], -w.h + 20, STAGE.h - 20);
      redraw();
      renderProps();
      scheduleSave();
    } else if (ev.key === 'Delete') {
      ev.preventDefault();
      removeWidget(w.id);
    }
  });

  // ---------------------------------------------------------------- widgets: adicionar, camadas
  function addWidget(type, copyFrom) {
    if (current.widgets.length >= MAX_WIDGETS) {
      show(t('ed.maxWidgets'));
      return;
    }
    const id = randomId();
    const w = copyFrom
      ? { ...structuredClone(copyFrom), id, x: copyFrom.x + 30, y: copyFrom.y + 30 }
      : { ...newWidget(type, id), name: t(`w.${type}`) };
    current.widgets.push(w);
    redraw();
    select(id);
    scheduleSave();
  }

  function removeWidget(id) {
    current.widgets = current.widgets.filter((w) => w.id !== id);
    if (selected === id) selected = null;
    redraw();
    renderLayers();
    renderProps();
    scheduleSave();
  }

  box.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => addWidget(b.dataset.add)));

  function renderLayers() {
    const ol = $('[data-layers]');
    if (!current || !current.widgets.length) {
      ol.innerHTML = `<li class="ed-layer-empty">${esc(t('ed.noLayers'))}</li>`;
      return;
    }
    // a última da lista fica na frente: mostramos de cima (frente) para baixo
    ol.innerHTML = current.widgets.slice().reverse().map((w) => `
      <li class="ed-layer ${w.id === selected ? 'is-selected' : ''} ${w.hidden ? 'is-hidden' : ''}" data-layer="${esc(w.id)}">
        <button type="button" class="ed-layer-name" data-act="select">${esc(w.name || t(`w.${w.type}`))}${w.name && w.name !== t(`w.${w.type}`) ? ` <small>${esc(t(`w.${w.type}`))}</small>` : ''}</button>
        <span class="ed-layer-tools">
          <button type="button" data-act="toggle" title="${esc(w.hidden ? t('ed.show') : t('ed.hide'))}" aria-label="${esc(w.hidden ? t('ed.show') : t('ed.hide'))}">${w.hidden ? '○' : '●'}</button>
          <button type="button" data-act="up" title="${esc(t('ed.up'))}" aria-label="${esc(t('ed.up'))}">▲</button>
          <button type="button" data-act="down" title="${esc(t('ed.down'))}" aria-label="${esc(t('ed.down'))}">▼</button>
          <button type="button" data-act="dup" title="${esc(t('ed.dup'))}" aria-label="${esc(t('ed.dup'))}">⧉</button>
          <button type="button" data-act="remove" title="${esc(t('ed.remove'))}" aria-label="${esc(t('ed.remove'))}">✕</button>
        </span>
      </li>`).join('');
  }

  $('[data-layers]').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act]');
    const li = ev.target.closest('[data-layer]');
    if (!btn || !li) return;
    const id = li.dataset.layer;
    const i = current.widgets.findIndex((w) => w.id === id);
    const w = current.widgets[i];
    switch (btn.dataset.act) {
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
    scheduleSave();
  });

  // ---------------------------------------------------------------- propriedades (geradas do esquema)
  function fieldHtml(key, spec, value) {
    const id = `p-${key}`;
    const label = esc(t(`p.${key}`));
    switch (spec.type) {
      case 'bool':
        return `<label class="ed-check"><input type="checkbox" id="${id}" data-prop="${key}" ${value ? 'checked' : ''}> ${label}</label>`;
      case 'color':
        return `<label class="ed-field ed-color"><span>${label}</span><input type="color" id="${id}" data-prop="${key}" value="${esc(value)}"></label>`;
      case 'number':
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
    if (!w) {
      boxProps.innerHTML = `<p class="auth-small">${esc(t('ed.pickWidget'))}</p>`;
      return;
    }
    const specs = WIDGETS[w.type].props;
    boxProps.innerHTML = `
      <div class="ed-props-grid">
        <label class="ed-field ed-wide"><span>${esc(t('p.name'))}</span><input type="text" maxlength="40" data-base="name" value="${esc(w.name)}"></label>
        ${['x', 'y', 'w', 'h'].map((k) => `<label class="ed-field ed-quarter"><span>${esc(t(`p.${k}`))}</span><input type="number" data-base="${k}" value="${w[k]}" step="1"></label>`).join('')}
        ${Object.entries(specs).map(([k, spec]) => fieldHtml(k, spec, w.props[k])).join('')}
      </div>`;
  }

  $('[data-props]').addEventListener('input', (ev) => {
    const w = selected && widget(selected);
    if (!w) return;
    const input = ev.target;
    if (input.dataset.base) {
      const k = input.dataset.base;
      if (k === 'name') w.name = input.value.slice(0, 40);
      else {
        const n = Math.round(Number(input.value));
        if (!Number.isFinite(n)) return;
        w[k] = k === 'w' || k === 'h' ? clamp(n, 20, STAGE[k] * 2) : n;
      }
      if (k === 'name') renderLayers();
    } else if (input.dataset.prop) {
      const k = input.dataset.prop;
      const spec = WIDGETS[w.type].props[k];
      const raw = spec.type === 'bool' ? input.checked : input.value;
      if (spec.type === 'number' && input.value === '') return;
      w.props[k] = cleanProp(spec, raw);
    } else return;
    redraw();
    scheduleSave();
  });

  // ---------------------------------------------------------------- testar + tempo real
  const recentEvents = [];
  box.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const r = await api('/api/test-event', { method: 'POST', body: { type: b.dataset.test } });
    b.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else if (view && r.data.event) view.event(r.data.event);
  }));
  box.querySelectorAll('[data-game]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const r = await api('/api/giveaway/action', { method: 'POST', body: { action: 'test-game', mode: b.dataset.game, bots: 20 } });
    b.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
  }));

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
        if (m.t === 'goals' && w && w.type === 'goal' && !box.querySelector('[data-props]').contains(document.activeElement)) renderProps();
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
    window.removeEventListener('beforeunload', beforeUnload);
    if (view) view.destroy();
  });

  await loadList(params.get('id'));
}

