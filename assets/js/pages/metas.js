// Página Metas: seguidores, subs, bits, Super Chat, membros ou manual. Barra ao vivo, ajuste manual, zerar
// e teste da comemoração. O desenho no OBS é o widget "Meta" do editor.
import { mountObsBar } from './obs-bar.js';
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { GOAL_SPEC, MAX_GOALS, cleanBySpec } from '../widgets/settings.js';
import { goalPercent } from '../widgets/render.js';
import {
  requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime, createOverlay, randomId,
} from './live-common.js';

const FORM_KEYS = ['title', 'type', 'target', 'start', 'endsAt', 'sound'];

export async function initGoalsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'gl.title', 'gl.needLogin', () => initGoalsPage(root));
  if (!me) return;
  const settings = await loadSettings();
  box.innerHTML = headHtml('gl.title', 'gl.lead');
  const show = noticer(box);
  mountObsBar(box, { types: ['goal'], template: 'goal', name: t('gl.overlayName'), show }); // 0.10.0: URL do OBS no topo
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const goals = settings.goals;
  let live = {}; // id -> { current, reached }

  box.insertAdjacentHTML('beforeend', `
    <div class="panel">
      <div class="lv-row lv-between">
        <div class="lv-row">
          <button type="button" class="gb-btn small primary" data-add>+ ${esc(t('gl.add'))}</button>
          <button type="button" class="gb-btn small" data-create>${esc(t('gl.createOverlay'))}</button>
        </div>
        <span class="ed-save" data-save-state></span>
      </div>
      <p class="auth-small">${esc(t('gl.hint'))}</p>
    </div>
    <div class="lv-goals" data-list></div>`);

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('goals', () => goals, $('[data-save-state]'), show);

  const fmt = (n, type) => (type === 'superchat'
    ? Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 })
    : Math.floor(Number(n)).toLocaleString('pt-BR'));

  function barHtml(g) {
    const st = live[g.id] || { current: g.start, reached: false };
    const pct = goalPercent({ current: st.current, target: g.target });
    // largura aplicada depois por JS (a CSP do site não aceita style="" dentro do HTML)
    return `<div class="lv-bar"><div class="lv-bar-fill" data-pct="${pct}"></div>
      <span>${esc(fmt(st.current, g.type))} / ${esc(fmt(g.target, g.type))} (${Math.floor(pct)}%)${st.reached ? ` · ${esc(t('gl.reached'))}` : ''}</span></div>`;
  }

  function render() {
    $('[data-add]').disabled = goals.length >= MAX_GOALS;
    if (!goals.length) {
      $('[data-list]').innerHTML = `<div class="panel"><p>${esc(t('gl.none'))}</p></div>`;
      return;
    }
    $('[data-list]').innerHTML = goals.map((g) => `
      <div class="panel lv-goal" data-goal="${esc(g.id)}">
        <div class="lv-row lv-between"><h2>${esc(g.title)}</h2>
          <button type="button" class="gb-btn small danger" data-act="remove">${esc(t('ed.remove'))}</button></div>
        <div data-bar>${barHtml(g)}</div>
        <div class="lv-row lv-adjust">
          <button type="button" class="gb-btn small" data-act="minus">−1</button>
          <button type="button" class="gb-btn small" data-act="plus">+1</button>
          <label class="ed-field lv-small"><span>${esc(t('gl.setTo'))}</span><input type="number" min="0" step="1" data-set-value></label>
          <button type="button" class="gb-btn small" data-act="set">${esc(t('gl.set'))}</button>
          <button type="button" class="gb-btn small" data-act="reset">${esc(t('gl.reset'))}</button>
          <button type="button" class="gb-btn small" data-act="celebrate">${esc(t('gl.testParty'))}</button>
        </div>
        <details class="mc-more" ${g.title === t('gl.newTitle') ? 'open' : ''}><summary>${esc(t('gl.edit'))}</summary>
          ${formHtml('gl.f', GOAL_SPEC, g, FORM_KEYS)}
          <p class="auth-small">${esc(t(`gl.typeHint.${g.type}`))}</p>
        </details>
      </div>`).join('');
    applyWidths();
  }

  function applyWidths() {
    box.querySelectorAll('.lv-bar-fill[data-pct]').forEach((n) => { n.style.width = `${n.dataset.pct}%`; });
  }

  function refreshBars() {
    for (const g of goals) {
      const n = box.querySelector(`[data-goal="${CSS.escape(g.id)}"] [data-bar]`);
      if (n) n.innerHTML = barHtml(g);
    }
    applyWidths();
  }

  $('[data-list]').addEventListener('input', (ev) => {
    const card = ev.target.closest('[data-goal]');
    if (!card || !ev.target.dataset.k) return;
    const g = goals.find((x) => x.id === card.dataset.goal);
    if (!readField(ev.target, GOAL_SPEC, g)) return;
    if (ev.target.dataset.k === 'endsAt') {
      const ts = g.endsAt ? new Date(g.endsAt).getTime() : 0; // fuso do streamer
      g.endsAtTs = Number.isFinite(ts) ? ts : 0;
    }
    if (ev.target.dataset.k === 'title') card.querySelector('h2').textContent = g.title;
    if (ev.target.dataset.k === 'type') card.querySelector('details .auth-small').textContent = t(`gl.typeHint.${g.type}`);
    refreshBars();
    saver.schedule();
  });

  $('[data-list]').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-act]');
    const card = ev.target.closest('[data-goal]');
    if (!b || !card) return;
    const id = card.dataset.goal;
    const act = b.dataset.act;
    if (act === 'remove') {
      if (!window.confirm(t('gl.confirmRemove'))) return;
      goals.splice(goals.findIndex((x) => x.id === id), 1);
      render();
      saver.schedule();
      return;
    }
    const body = { id };
    if (act === 'plus') body.delta = 1;
    if (act === 'minus') body.delta = -1;
    if (act === 'reset') {
      if (!window.confirm(t('gl.confirmReset'))) return;
      body.reset = true;
    }
    if (act === 'celebrate') body.celebrate = true;
    if (act === 'set') {
      const v = Number(card.querySelector('[data-set-value]').value);
      if (!Number.isFinite(v) || card.querySelector('[data-set-value]').value === '') return;
      body.set = v;
    }
    b.disabled = true;
    await saver.flush(); // a meta precisa existir no servidor antes do ajuste
    const r = await api('/api/goals/adjust', { method: 'POST', body });
    b.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else if (act === 'celebrate') show(t('gl.partySent'), 'ok');
  });

  $('[data-add]').addEventListener('click', () => {
    goals.push({ id: randomId('g'), ...cleanBySpec(GOAL_SPEC, { title: t('gl.newTitle') }) });
    render();
    saver.schedule();
  });

  $('[data-create]').addEventListener('click', (ev) => {
    ev.target.disabled = true;
    saver.flush();
    createOverlay('goal', t('gl.overlayName'), show).finally(() => { ev.target.disabled = false; });
  });

  dashRealtime(box, (m) => {
    if (m.t !== 'goals') return;
    live = Object.fromEntries((m.goals || []).map((g) => [g.id, { current: g.current, reached: g.reached }]));
    refreshBars();
  });

  render();
}
