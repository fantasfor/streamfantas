// Partes comuns das páginas da Fase 3 (Alertas, Metas, Pontos, Moderação):
// login, configurações do canal (ler e salvar com atraso), formulário gerado pelo esquema e o WebSocket do painel.
import { t, getLang } from '../i18n.js';
import { TTS_VOICE_IDS, voiceLabel, visibleVoice } from '../tts.js';
import { loadMe, api } from '../session.js';
import { esc, errorText } from '../util.js';
import { connectRealtime } from '../realtime.js';
import { onLeavePage } from '../page-life.js';
import { needLoginHtml, wireDevLogin } from './need-login.js';
import { FONTS } from '../widgets/schema.js';
import { cleanBySpec } from '../widgets/settings.js';
import { mediaButtonsHtml } from './media-picker.js';
import { isPctField, sliderHtml } from '../slider.js';

/** Devolve true se há login; se não, desenha a caixa "entre para usar". */
export async function requireLogin(box, titleKey, textKey, again) {
  const { me, offline } = await loadMe({ force: true });
  if (me) return me;
  box.innerHTML = needLoginHtml(t(titleKey), textKey, offline);
  wireDevLogin(box, again);
  return null;
}

export function headHtml(titleKey, leadKey) {
  return `
    <div class="page-head">
      <h1>${esc(t(titleKey))} <span class="rt-pill" data-rt>${esc(t('rt.connecting'))}</span></h1>
      <p>${esc(t(leadKey))}</p>
    </div>
    <div class="lv-notice" aria-live="polite"></div>`;
}

/**
 * 0.10.0: abas internas de uma página, como links (cada uma tem endereço próprio, o voltar do navegador funciona).
 * tabs: [{ href, key, icon? }]; current: href da aba aberta.
 */
export function pageTabsHtml(labelKey, tabs, current) {
  return `<nav class="page-tabs" aria-label="${esc(t(labelKey))}">${tabs.map((x) => `
    <a class="page-tab" href="${esc(x.href)}"${x.href === current ? ' aria-current="page"' : ''}>${x.icon || ''}<span>${esc(t(x.key))}</span></a>`).join('')}</nav>`;
}

/**
 * 0.10.0: abas dentro da página (sem trocar o endereço). tabs: [{ id, label }]; o conteúdo de cada uma fica em
 * [data-tabpanel="id"]. Teclado: setas esquerda/direita, Home e End (padrão WAI-ARIA). A aba aberta é lembrada.
 */
export function inPageTabsHtml(labelKey, tabs, prefix) {
  return `<div class="page-tabs" role="tablist" aria-label="${esc(t(labelKey))}">${tabs.map((x, i) => `
    <button type="button" class="page-tab" role="tab" id="${prefix}-tab-${x.id}" aria-controls="${prefix}-panel-${x.id}"
      aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-tab="${x.id}">${esc(x.label)}</button>`).join('')}</div>`;
}
export function wireInPageTabs(box, prefix, storeKey) {
  const list = box.querySelector('[role="tablist"]');
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  box.querySelectorAll('[data-tabpanel]').forEach((p) => {
    p.id = `${prefix}-panel-${p.dataset.tabpanel}`;
    p.setAttribute('role', 'tabpanel');
    p.setAttribute('aria-labelledby', `${prefix}-tab-${p.dataset.tabpanel}`);
  });
  function select(id, focus) {
    for (const b of tabs) {
      const on = b.dataset.tab === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    }
    box.querySelectorAll('[data-tabpanel]').forEach((p) => { p.hidden = p.dataset.tabpanel !== id; });
    try { localStorage.setItem(storeKey, id); } catch (e) { /* sem armazenamento */ }
  }
  list.addEventListener('click', (ev) => { const b = ev.target.closest('[role="tab"]'); if (b) select(b.dataset.tab); });
  list.addEventListener('keydown', (ev) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const go = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[ev.key];
    if (go === undefined) return;
    ev.preventDefault();
    select(tabs[(go + tabs.length) % tabs.length].dataset.tab, true);
  });
  let saved = '';
  try { saved = localStorage.getItem(storeKey) || ''; } catch (e) { /* sem armazenamento */ }
  select(tabs.some((b) => b.dataset.tab === saved) ? saved : tabs[0].dataset.tab);
  return { select };
}

/** Abas do Sorteio: o sorteio de verdade e o teste dos minigames. */
export const GIVEAWAY_TABS = [
  { href: '#sorteio', key: 'gw.tab.draw' },
  { href: '#sorteio?aba=jogos', key: 'gw.tab.games' },
];

/**
 * Mostra só os campos que valem para as opções escolhidas. deps: { chave: (obj) => boolean }.
 * Usa o atributo hidden no rótulo do campo (some da tela e do teclado).
 */
export function applyDeps(container, deps, obj) {
  for (const [k, ok] of Object.entries(deps)) {
    const input = container.querySelector(`[data-k="${k}"]`);
    const label = input && input.closest('label');
    if (label) label.hidden = !ok(obj);
  }
}

/**
 * 0.11.0: campos que só aparecem quando valem (borda nas letras, barra do chat, visual do total).
 * attr: 'k' (formulários das páginas) ou 'prop' (painel do editor). Só mexe nos campos que o objeto tem.
 */
const LOOK_DEPS = {
  strokeColor: ['strokeOn', (o) => o.strokeOn],
  strokeWidth: ['strokeOn', (o) => o.strokeOn],
  barMode: ['platformBorder', (o) => o.platformBorder],
  barWidth: ['platformBorder', (o) => o.platformBorder],
  barTwitch: ['platformBorder', (o) => o.platformBorder && o.barMode === 'platform'],
  barYoutube: ['platformBorder', (o) => o.platformBorder && o.barMode === 'platform'],
  barSolid: ['platformBorder', (o) => o.platformBorder && o.barMode === 'solid'],
  vwSumStyle: ['vwShow', (o) => o.vwShow === 'sum'],
};
export function applyLookDeps(container, obj, attr = 'k') {
  if (!container || !obj) return;
  for (const [k, [need, ok]] of Object.entries(LOOK_DEPS)) {
    if (!(need in obj) || !(k in obj)) continue;
    const input = container.querySelector(`[data-${attr}="${k}"]`);
    const label = input && (input.closest('label') || input.closest('.ed-field'));
    if (label) label.hidden = !ok(obj);
  }
}

export function noticer(box) {
  const n = box.querySelector('.lv-notice');
  let timer = null;
  return (text, kind = 'error') => {
    clearTimeout(timer);
    n.innerHTML = text ? `<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${esc(text)}</div>` : '';
    if (text && kind === 'ok') timer = setTimeout(() => { n.innerHTML = ''; }, 3500);
  };
}

export async function loadSettings() {
  const r = await api('/api/settings');
  return r.ok ? r.data.settings : { error: r.data.error || 'offline' };
}

/**
 * Salvar uma parte das configurações com atraso (vários cliques = uma gravação).
 * get() devolve o valor atual; el mostra "Salvando..." / "Salvo".
 */
export function autoSaver(part, get, el, show, delay = 800) {
  let timer = null;
  let busy = false;
  let again = false;
  async function run() {
    if (busy) {
      again = true;
      while (busy) await new Promise((r) => { setTimeout(r, 50); });
      return;
    }
    busy = true;
    const r = await api(`/api/settings/${part}`, { method: 'POST', body: get() });
    busy = false;
    if (!r.ok) {
      if (el) el.textContent = t('ed.saveError');
      show(errorText(r.data.error || 'offline'));
    } else if (el && !again) el.textContent = t('ed.saved');
    if (again) { again = false; run(); }
  }
  const api2 = {
    schedule() {
      if (el) el.textContent = t('ed.saving');
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    /** Grava já o que estiver pendente. Devolve uma promessa (espere antes de usar a configuração no servidor). */
    flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
        return run();
      }
      return Promise.resolve();
    },
  };
  onLeavePage(() => api2.flush());
  return api2;
}

// ---------------------------------------------------------------- formulário pelo esquema
// Rótulos: t(`${prefix}.${chave}`) e, para opções de select, t(`${prefix}.${chave}.${opção}`).
export function fieldHtml(prefix, key, spec, value, extra = '') {
  const id = `f-${prefix.replace(/\W/g, '')}-${key}${extra}`;
  const label = esc(t(`${prefix}.${key}`));
  const data = `data-k="${key}"`;
  switch (spec.type) {
    case 'bool':
      return `<label class="ed-check"><input type="checkbox" id="${id}" ${data} ${value ? 'checked' : ''}> ${label}</label>`;
    case 'color':
      return `<label class="ed-field ed-color"><span>${label}</span><input type="color" id="${id}" ${data} value="${esc(value)}"></label>`;
    case 'number':
      if (isPctField(key, spec, label)) return sliderHtml({ id, attrs: data, value, spec, label }); // 0.10.1
      return `<label class="ed-field"><span>${label}</span><input type="number" id="${id}" ${data} value="${esc(value)}" min="${spec.min}" max="${spec.max}" step="${spec.step || 1}"></label>`;
    case 'select': {
      // 0.10.0: lista de vozes (nomes vêm de tts.js; só "automática"/"padrão" usam a tradução)
      const optLabel = (o) => (spec.voices && TTS_VOICE_IDS.includes(o) ? voiceLabel(o, getLang()) : t(`${prefix}.${key}.${o}`));
      // 0.10.5: vozes com nome (Azure) só aparecem com a chave configurada no servidor (ou se já estão escolhidas)
      const opts = spec.voices ? spec.options.filter((o) => visibleVoice(o) || o === value) : spec.options;
      return `<label class="ed-field"><span>${label}</span><select id="${id}" ${data}>${opts.map((o) => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(optLabel(o))}</option>`).join('')}</select></label>`;
    }
    case 'font':
      return `<label class="ed-field"><span>${label}</span><select id="${id}" ${data}>${FONTS.map((f) => `<option ${f === value ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label>`;
    case 'datetime':
      return `<label class="ed-field"><span>${label}</span><input type="datetime-local" id="${id}" ${data} value="${esc(value)}"></label>`;
    case 'url':
      return `<label class="ed-field ed-wide"><span>${label}</span><input type="url" id="${id}" ${data} value="${esc(value)}" maxlength="${spec.max || 600}" placeholder="https://">${mediaButtonsHtml(spec.media)}</label>`;
    case 'list':
      return `<label class="ed-field ed-wide"><span>${label}</span><textarea id="${id}" ${data} rows="6" spellcheck="false">${esc((value || []).join('\n'))}</textarea></label>`;
    default:
      return `<label class="ed-field ed-wide"><span>${label}</span><input type="text" id="${id}" ${data} value="${esc(value)}" maxlength="${spec.max || 200}"></label>`;
  }
}

export function formHtml(prefix, spec, obj, keys = Object.keys(spec)) {
  return `<div class="ed-props-grid">${keys.map((k) => fieldHtml(prefix, k, spec[k], obj[k])).join('')}</div>`;
}

/** Lê um campo do formulário para dentro de obj (limpando pelo esquema). Devolve true se mudou algo. */
export function readField(input, spec, obj) {
  const k = input.dataset.k;
  if (!k || !spec[k]) return false;
  const s = spec[k];
  if (s.type === 'number' && input.value === '') return false;
  const raw = s.type === 'bool' ? input.checked : input.value;
  obj[k] = cleanBySpec({ [k]: s }, { [k]: raw })[k];
  return true;
}

// ---------------------------------------------------------------- tempo real do painel
export function dashRealtime(box, onMessage) {
  const pill = box.querySelector('[data-rt]');
  const conn = connectRealtime({
    async getTicket() {
      const r = await api('/api/realtime/ticket', { method: 'POST', body: {} });
      if (r.ok && !r.data.realtime) return { error: 'realtime_not_configured', fatal: true };
      if (r.status === 401) return { error: 'unauthorized', fatal: true };
      return r.ok ? r.data : { error: r.data.error || 'offline' };
    },
    onMessage,
    onState(state) {
      if (!pill) return;
      pill.textContent = t(`rt.${state === 'revoked' ? 'unavailable' : state}`);
      pill.dataset.state = state;
    },
  });
  onLeavePage(() => conn.close());
  return conn;
}

/** Botão "criar overlay com este widget" -> abre no editor. */
export async function createOverlay(template, name, show) {
  const r = await api('/api/overlays', { method: 'POST', body: { template, name } });
  if (!r.ok) {
    show(errorText(r.data.error || 'offline'));
    return;
  }
  location.hash = `#editor?id=${encodeURIComponent(r.data.overlay.id)}`;
}

export function randomId(prefix) {
  return `${prefix}${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')}`;
}
