// Página Sorteio (Fase 4): abrir e fechar inscrições, escolher o modo (comum ou minigame), sortear, cancelar,
// lista de participantes ao vivo, ganhadores e histórico com "Conferir" (refaz o resultado com a semente).
import { t, getLang } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { renderOverlay, keepChannel, replayChannel } from '../widgets/render.js';
import { newWidget } from '../widgets/schema.js';
import { GIVEAWAY_SPEC, cleanGiveaway, REVEAL_STYLES } from '../games/giveaway-spec.js';
import { GAME_MODES } from '../games/logic.js';
import { verifyRecord } from '../games/verify.js';
import { requireLogin, headHtml, noticer, formHtml, readField, dashRealtime, createOverlay, loadSettings, pageTabsHtml, GIVEAWAY_TABS, applyDeps } from './live-common.js';
import { mountObsBar } from './obs-bar.js';
import { MAX_PRESETS } from '../widgets/settings.js';
import { onLeavePage } from '../page-life.js';
import { setTip } from '../tips.js';

const OPTS_KEY = 'ovl.gwOpts';
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const ACTIVE = ['open', 'closed', 'game'];

const classic = (o) => o.mode === 'classic';
/** Quando cada campo do sorteio vale (os outros ficam escondidos). */
const GW_DEPS = {
  revealTime: (o) => classic(o) && o.style !== 'instant',
  gameBonus: (o) => !classic(o),
  shooterWin: (o) => o.mode === 'shooter',
  shooterTime: (o) => o.mode === 'shooter' && o.shooterWin === 'kills',
  chatCommands: (o) => o.mode === 'arena' || o.mode === 'race',
  onlyFollowers: (o) => o.platforms !== 'youtube',
  subWeight: (o) => o.platforms !== 'youtube',
  memberWeight: (o) => o.platforms !== 'twitch',
  winnerMsg: (o) => o.announce,
  confirmMode: (o) => o.confirm, // 0.10.5: qualquer mensagem (padrão) ou uma palavra
  confirmWord: (o) => o.confirm && o.confirmMode === 'word', // 0.10.4
  confirmSecs: (o) => o.confirm,
};

function loadOpts() {
  try { return cleanGiveaway(JSON.parse(localStorage.getItem(OPTS_KEY) || '{}')); } catch (e) { return cleanGiveaway({}); }
}
function saveOpts(o) {
  try { localStorage.setItem(OPTS_KEY, JSON.stringify(o)); } catch (e) { /* sem armazenamento */ }
}

/** Prévia 1920x1080 reduzida, com o mesmo desenho do OBS. */
export function previewStage(stage, widgets) {
  const view = renderOverlay(stage, { widgets }, { preview: true, lang: getLang() });
  const fit = () => {
    const w = stage.parentElement.clientWidth;
    stage.style.transform = `scale(${w / 1920})`;
    stage.parentElement.style.height = `${Math.round((w / 1920) * 1080)}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(stage.parentElement);
  onLeavePage(() => { ro.disconnect(); view.destroy(); });
  return view;
}

export async function initGiveawayPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'gw.title', 'gw.needLogin', () => initGiveawayPage(root));
  if (!me) return;
  box.innerHTML = headHtml('gw.title', 'gw.lead') + pageTabsHtml('gw.tabs', GIVEAWAY_TABS, '#sorteio');
  const show = noticer(box);
  mountObsBar(box, { types: ['giveaway', 'minigame'], template: 'giveaway', name: t('gw.overlayName'), show }); // 0.10.0: URL do OBS no topo
  let opts = loadOpts();
  // Fase 6: predefinições com nome, salvas na conta (servem em qualquer computador)
  const settings = await loadSettings();
  const presets = (settings && settings.presets && settings.presets.giveaway) || [];
  let presetId = '';
  let state = { gw: null, game: null, history: [] };
  let filter = '';

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        <div class="panel" data-new-panel>
          <h2>${esc(t('gw.new'))}</h2>
          <div class="gw-presets">
            <label class="ed-field"><span>${esc(t('gw.preset'))}</span><select data-preset></select></label>
            <button type="button" class="gb-btn small" data-preset-save>${esc(t('gw.presetSave'))}</button>
            <button type="button" class="gb-btn small danger" data-preset-del>${esc(t('gw.presetDel'))}</button>
          </div>
          <div data-form>${formBody()}</div>
          <p class="auth-small" data-mode-hint hidden></p>
          <p class="auth-small">${esc(t('gw.bonusHint'))}</p>
          <button type="button" class="gb-btn primary" data-act="open">${esc(t('gw.open'))}</button>
        </div>
        <div class="panel">
          <h2>${esc(t('gw.control'))}</h2>
          <p data-status></p>
          <p data-confirm hidden aria-live="polite"></p>
          <p class="auth-small" data-seed></p>
          <div class="lv-row" data-buttons></div>
          <h3>${esc(t('gw.bots'))}</h3>
          <p class="auth-small">${esc(t('gw.botsHint'))}</p>
          <div class="lv-row">
            ${[10, 50, 100].map((n) => `<button type="button" class="gb-btn small" data-bots="${n}">+${n} bots</button>`).join('')}
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('gw.obs'))}</h2>
          <p class="auth-small">${esc(t('gw.obsHint'))}</p>
          <button type="button" class="gb-btn" data-create>${esc(t('gw.create'))}</button>
        </div>
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <h2>${esc(t('gw.preview'))}</h2>
          <div class="lv-preview-wrap"><div class="lv-preview" data-preview></div></div>
        </div>
        <div class="panel">
          <div class="lv-row lv-between">
            <h2 data-count>${esc(t('gw.entries'))}</h2>
            <label class="ed-field lv-small"><span class="sr-only">${esc(t('gw.search'))}</span><input type="search" data-search placeholder="${esc(t('gw.search'))}"></label>
          </div>
          <div class="gw-list" data-list></div>
        </div>
        <div class="panel">
          <h2>${esc(t('gw.history'))}</h2>
          <p class="auth-small">${esc(t('gw.historyHint'))}</p>
          <div class="lv-table-wrap" data-history></div>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const channel = {};
  const view = previewStage($('[data-preview]'), [
    { ...newWidget('minigame', 'pg1'), x: 0, y: 0 },
    { ...newWidget('giveaway', 'pw1'), x: 510, y: 280 },
  ]);

  // ---------------------------------------------------------------- formulário
  // 0.10.0: cada opção só aparece quando vale para o modo e a animação escolhidos
  // 0.10.2: "Modo" e "Animação" viraram uma lista só: as 5 animações do sorteio comum e os 3 minigames
  function formBody() {
    const cur = opts.mode === 'classic' ? `classic:${opts.style}` : opts.mode;
    const opt = (v, label) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    const keys = Object.keys(GIVEAWAY_SPEC).filter((k) => k !== 'mode' && k !== 'style');
    const [first, ...rest] = keys; // título primeiro, depois a lista de modos
    return `${formHtml('gw.f', GIVEAWAY_SPEC, opts, [first])}
      <label class="ed-field"><span>${esc(t('gw.pick'))}</span><select data-pick>
        <optgroup label="${esc(t('gw.pickAnim'))}">${REVEAL_STYLES.map((s) => opt(`classic:${s}`, t(`gw.f.style.${s}`))).join('')}</optgroup>
        <optgroup label="${esc(t('gw.pickGame'))}">${GAME_MODES.map((m) => opt(m, t(`gw.mode.${m}`))).join('')}</optgroup>
      </select></label>
      ${formHtml('gw.f', GIVEAWAY_SPEC, opts, rest)}
      <p class="auth-small" data-confirm-hint ${opts.confirm ? '' : 'hidden'}>${esc(t('gw.confirmHint'))}</p>`;
  }

  function modeHint() {
    $('[data-mode-hint]').textContent = t(`gw.modeHint.${opts.mode}`);
    setTip($('[data-new-panel] > h2'), 'mode', t(`gw.modeHint.${opts.mode}`)); // 0.10.1: no "?" do título
    applyDeps($('[data-form]'), GW_DEPS, opts);
    const ch = $('[data-confirm-hint]');
    if (ch) ch.hidden = !opts.confirm; // 0.10.4
  }
  modeHint();

  // ---------------------------------------------------------------- predefinições
  function renderPresets() {
    $('[data-preset]').innerHTML = [`<option value="">${esc(t('gw.presetNone'))}</option>`]
      .concat(presets.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`)).join('');
    $('[data-preset]').value = presetId;
    $('[data-preset-del]').disabled = !presetId;
  }
  async function savePresets() {
    const r = await api('/api/settings/presets', { method: 'POST', body: { giveaway: presets } });
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return false; }
    return true;
  }
  $('[data-preset]').addEventListener('change', (ev) => {
    presetId = ev.target.value;
    const pr = presets.find((x) => x.id === presetId);
    if (pr) {
      opts = cleanGiveaway(structuredClone(pr.opts));
      saveOpts(opts);
      $('[data-form]').innerHTML = formBody();
      modeHint();
    }
    renderPresets();
  });
  $('[data-preset-save]').addEventListener('click', async () => {
    const cur = presets.find((x) => x.id === presetId);
    const name = window.prompt(t('gw.presetName'), cur ? cur.name : opts.title);
    if (!name || !name.trim()) return;
    const same = presets.find((x) => x.name === name.trim());
    if (same) same.opts = structuredClone(opts);
    else {
      if (presets.length >= MAX_PRESETS) { show(t('gw.presetMax', { n: MAX_PRESETS })); return; }
      presets.push({ id: randomId(), name: name.trim().slice(0, 40), opts: structuredClone(opts) });
    }
    presetId = (same || presets[presets.length - 1]).id;
    if (await savePresets()) show(t('gw.presetSaved'), 'ok');
    renderPresets();
  });
  $('[data-preset-del]').addEventListener('click', async () => {
    const i = presets.findIndex((x) => x.id === presetId);
    if (i < 0 || !window.confirm(t('gw.presetDelConfirm', { name: presets[i].name }))) return;
    presets.splice(i, 1);
    presetId = '';
    await savePresets();
    renderPresets();
  });
  renderPresets();
  $('[data-form]').addEventListener('input', (ev) => {
    if (ev.target.matches('[data-pick]')) {
      // 0.10.2: a lista única escolhe o modo e, no sorteio comum, a animação
      const [mode, style] = ev.target.value.split(':');
      opts.mode = mode;
      if (style) opts.style = style;
      saveOpts(opts);
      modeHint();
      return;
    }
    if (readField(ev.target, GIVEAWAY_SPEC, opts)) { saveOpts(opts); modeHint(); }
  });
  $('[data-form]').addEventListener('change', (ev) => {
    if (ev.target.matches('[data-pick]')) return; // já tratado no "input"
    if (readField(ev.target, GIVEAWAY_SPEC, opts)) { saveOpts(opts); modeHint(); }
  });

  // ---------------------------------------------------------------- estado
  const plat = (p) => `<span class="lv-plat ${p === 'youtube' ? 'youtube' : 'twitch'}">${LOGO[p === 'youtube' ? 'youtube' : 'twitch']}</span>`;

  function renderStatus() {
    const g = state.gw;
    const game = state.game;
    const running = game && game.status === 'running';
    let text = t('gw.st.none');
    if (g) {
      text = t(`gw.st.${g.status}`, { n: g.count, k: g.keyword, m: t(`gw.mode.${g.mode}`) });
      if (g.status === 'done' && g.winner) text += ` ${t('gw.st.winner', { n: g.winner.n })}`;
      if (g.test) text += ` ${t('gw.st.test')}`;
    } else if (running) text = t('gw.st.testGame');
    $('[data-status]').textContent = text;
    renderConfirm();
    $('[data-seed]').textContent = g ? (g.seed ? t('gw.seedOpen', { h: g.seedHash.slice(0, 16), s: g.seed }) : t('gw.seedHash', { h: g.seedHash.slice(0, 16) })) : '';
    if (g && g.warn) show(t(`gw.warn.${g.warn}`));
    const btn = (act, key, cls = '') => `<button type="button" class="gb-btn small ${cls}" data-act="${act}">${esc(t(key))}</button>`;
    const b = [];
    if (g && g.status === 'open') b.push(btn('close', 'gw.close'));
    if (g && ['open', 'closed'].includes(g.status)) b.push(btn('draw', g.mode === 'classic' ? 'gw.draw' : 'gw.start', 'primary'));
    if (g && g.status === 'done') b.push(btn('draw', g.mode === 'classic' ? 'gw.redraw' : 'gw.restart', 'primary'));
    if (running && game.chatCommands) b.push(btn('test-input', 'gw.testInput'));
    if (g && g.test && g.confirm && g.confirm.state === 'wait') b.push(btn('confirm-test', 'gw.confirmTest')); // 0.10.4
    if ((g && ACTIVE.includes(g.status)) || running) b.push(btn('cancel', 'gw.cancel', 'danger'));
    if (g && ['done', 'cancelled'].includes(g.status)) b.push(btn('reset', 'gw.reset'));
    $('[data-buttons]').innerHTML = b.join('');
    const busy = g && ACTIVE.includes(g.status);
    $('[data-new-panel]').classList.toggle('is-off', Boolean(busy));
    $('[data-act="open"]').disabled = Boolean(busy) || Boolean(running);
    box.querySelectorAll('[data-bots]').forEach((x) => { x.disabled = !g || g.status !== 'open'; });
  }

  // 0.10.4: confirmação de presença (contagem a partir do que o servidor mandou, sem depender do relógio do PC)
  function renderConfirm() {
    const el = $('[data-confirm]');
    const g = state.gw;
    const c = g && g.confirm;
    if (!c) { el.hidden = true; return; }
    el.hidden = false;
    const past = Date.now() - (state.recvAt || Date.now());
    const secs = Math.max(0, Math.min(c.secs, Math.ceil((c.left - past) / 1000)));
    let text = '';
    if (c.state === 'wait') text = c.word ? t('gw.cf.wait', { n: c.n, w: c.word, s: secs }) : t('gw.cf.waitAny', { n: c.n, s: secs });
    else if (c.state === 'ok') text = t('gw.cf.ok', { n: c.n });
    else text = t('gw.cf.none');
    if (g.noShows) text += ` ${t('gw.cf.noShows', { x: g.noShows })}`;
    el.textContent = text;
    el.className = `notice ${c.state === 'ok' ? 'ok' : ''} gw-confirm`;
  }
  const confirmTimer = setInterval(() => { if (state.gw && state.gw.confirm && state.gw.confirm.state === 'wait') renderConfirm(); }, 500);
  onLeavePage(() => clearInterval(confirmTimer));

  function renderList() {
    const g = state.gw;
    const list = (g && g.entries) || [];
    $('[data-count]').textContent = `${t('gw.entries')} (${list.length})`;
    const q = filter.toLowerCase();
    const rows = list.filter((e) => !q || e.n.toLowerCase().includes(q)).slice(-300).reverse();
    const won = new Set(((g && g.winnersList) || []).map((w) => w.n));
    const canRemove = g && ['open', 'closed'].includes(g.status);
    $('[data-list]').innerHTML = rows.length ? rows.map((e) => `
      <span class="gw-entry${won.has(e.n) ? ' is-winner' : ''}">${plat(e.p)}<span>${esc(e.n)}</span>${e.w > 1 ? `<small>x${e.w}</small>` : ''}${e.bot ? '<small>bot</small>' : ''}
      ${canRemove ? `<button type="button" class="lv-link" data-remove="${esc(e.k)}" aria-label="${esc(t('gw.remove'))}">×</button>` : ''}</span>`).join('')
      : `<p class="auth-small">${esc(t('gw.noEntries'))}</p>`;
  }

  function renderHistory() {
    const h = state.history || [];
    $('[data-history]').innerHTML = h.length ? `
      <table class="lv-table"><thead><tr><th>${esc(t('gw.h.when'))}</th><th>${esc(t('gw.h.title'))}</th><th>${esc(t('gw.h.mode'))}</th><th>${esc(t('gw.h.count'))}</th><th>${esc(t('gw.h.winner'))}</th><th></th></tr></thead>
      <tbody>${h.map((r) => `<tr>
        <td>${esc(new Date(r.at).toLocaleString(getLang() === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</td>
        <td>${esc(r.title)}${r.test ? ` <small>(${esc(t('gw.testTag'))})</small>` : ''}</td>
        <td>${esc(t(`gw.mode.${r.mode}`))}</td><td class="lv-num">${r.count}</td>
        <td><span class="lv-name">${plat(r.winner.p)}${esc(r.winner.n)}</span></td>
        <td class="lv-actions"><button type="button" class="gb-btn small" data-verify="${esc(r.id)}">${esc(t('gw.verify'))}</button> <span data-verified="${esc(r.id)}"></span></td>
      </tr>`).join('')}</tbody></table>` : `<p class="auth-small">${esc(t('gw.noHistory'))}</p>`;
  }

  function render() { renderStatus(); renderList(); renderHistory(); }

  async function refresh() {
    const r = await api('/api/giveaway');
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return; }
    state = r.data;
    state.recvAt = Date.now();
    render();
  }

  let refreshTimer = null;
  const refreshSoon = () => {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => { refreshTimer = null; refresh(); }, 700);
  };

  // ---------------------------------------------------------------- ações
  async function act(action, extra = {}) {
    show('');
    const r = await api('/api/giveaway/action', { method: 'POST', body: { action, ...extra } });
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return false; }
    await refresh();
    return true;
  }

  box.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.act) {
      if (b.dataset.act === 'cancel' && !window.confirm(t('gw.confirmCancel'))) return;
      b.disabled = true;
      await act(b.dataset.act, b.dataset.act === 'open' ? { opts } : {});
      b.disabled = false;
    } else if (b.dataset.bots) {
      b.disabled = true;
      await act('bots', { n: Number(b.dataset.bots) });
      b.disabled = false;
    } else if (b.dataset.remove) {
      await act('remove', { k: b.dataset.remove });
    } else if (b.dataset.verify) {
      const out = box.querySelector(`[data-verified="${CSS.escape(b.dataset.verify)}"]`);
      const r = await api(`/api/giveaway/history?id=${encodeURIComponent(b.dataset.verify)}`);
      if (!r.ok) { out.textContent = errorText(r.data.error || 'offline'); return; }
      const ok = verifyRecord(r.data.item);
      out.textContent = ok ? t('gw.verifyOk') : t('gw.verifyBad');
      out.className = ok ? 'gw-ok' : 'gw-bad';
    } else if (b.hasAttribute('data-create')) {
      await createOverlay('giveaway', t('gw.overlayName'), show);
    }
  });
  $('[data-search]').addEventListener('input', (ev) => { filter = ev.target.value; renderList(); });

  // ---------------------------------------------------------------- tempo real
  dashRealtime(box, (m) => {
    if (['gw', 'game', 'gameInput', 'gameEnd', 'config'].includes(m.t)) {
      keepChannel(channel, m);
      view.channel(m);
    }
    if (m.t === 'gw' || m.t === 'gameEnd' || m.t === 'game') refreshSoon();
    if (m.t === 'hello') for (const x of replayChannel(channel)) view.channel(x);
  });

  await refresh();
}

export { verifyRecord };
