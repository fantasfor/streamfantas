// Página Pontos: quanto cada coisa vale, comandos do chat, loja de resgates, ranking (ajustar, unir contas)
// e o botão "estou ao vivo" (pontos por tempo assistindo).
import { mountObsBar } from './obs-bar.js';
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { POINTS_SPEC } from '../widgets/settings.js';
import {
  requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime, createOverlay, applyDeps,
} from './live-common.js';

const GROUPS = {
  earn: ['enabled', 'name', 'perMinute', 'perMessage', 'messageCooldown', 'follow', 'sub', 'member', 'bitsPer100', 'superchatPerUnit'],
  cmds: ['cmdPontos', 'cmdTop', 'cmdLoja', 'allowUnite', 'replyYouTube'], // 0.10.1: sem o !dar
  // 0.11.1: quem não ganha pontos e fica fora do ranking
  excl: ['exBroadcaster', 'exBots', 'exAllow', 'exMods', 'exVips', 'exSubs', 'exUsers'],
};
const EXCL_DEPS = { exAllow: (o) => o.exBots };

export async function initPointsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'pt.title', 'pt.needLogin', () => initPointsPage(root));
  if (!me) return;
  const settings = await loadSettings();
  box.innerHTML = headHtml('pt.title', 'pt.lead');
  const show = noticer(box);
  mountObsBar(box, { types: ['points'], template: 'top', name: t('pt.overlayName'), show }); // 0.10.0: URL do OBS no topo
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const points = settings.points;
  let liveState = { twitch: false, manual: false, youtube: false };
  let mergeFrom = null;
  let query = '';

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        <div class="panel">
          <h2>${esc(t('pt.live'))}</h2>
          <p data-live-text></p>
          <label class="ed-check"><input type="checkbox" data-live-manual> ${esc(t('pt.liveManual'))}</label>
          <p class="auth-small">${esc(t('pt.liveHint'))}</p>
        </div>
        <div class="panel">
          <div class="lv-row lv-between"><h2>${esc(t('pt.earn'))}</h2><span class="ed-save" data-save-state></span></div>
          <div data-form="earn">${formHtml('pt.f', POINTS_SPEC, points, GROUPS.earn)}</div>
        </div>
        <div class="panel">
          <h2>${esc(t('pt.cmds'))}</h2>
          <div data-form="cmds">${formHtml('pt.f', POINTS_SPEC, points, GROUPS.cmds)}</div>
          <ul class="lv-cmds">${['pontos', 'top', 'loja', 'resgatar', 'unir'].map((c) => `<li><code>!${c}</code> ${esc(t(`pt.cmd.${c}`))}</li>`).join('')}</ul>
          <p class="auth-small">${esc(t('pt.cmdsHint'))}</p>
        </div>
        <div class="panel">
          <h2>${esc(t('pt.excl'))}</h2>
          <p class="auth-small">${esc(t('pt.exclHint'))}</p>
          <div data-form="excl">${formHtml('pt.f', POINTS_SPEC, points, GROUPS.excl)}</div>
          <p class="auth-small"><a href="#ranking">${esc(t('pt.openRanking'))}</a></p>
        </div>
        <div class="panel">
          <h2>${esc(t('pt.overlay'))}</h2>
          <button type="button" class="gb-btn small primary" data-create>${esc(t('pt.createOverlay'))}</button>
        </div>
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('pt.store'))}</h2>
            <div class="lv-row">
              <button type="button" class="gb-btn small" data-test-redeem>${esc(t('pt.testRedeem'))}</button>
              <a class="gb-btn small primary" href="#loja">${esc(t('pt.openStore'))}</a>
            </div>
          </div>
          <p class="auth-small">${esc(t('pt.storeMoved'))}</p>
          <div data-store></div>
        </div>
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('pt.ranking'))} <span class="auth-small" data-total></span></h2>
            <label class="ed-field lv-small"><span>${esc(t('pt.search'))}</span><input type="search" data-search maxlength="40"></label>
          </div>
          <p class="auth-small">${esc(t('pt.mergeHint'))}</p>
          <p class="auth-small" data-merge-hint hidden></p>
          <div class="lv-table-wrap"><table class="lv-table">
            <thead><tr><th>#</th><th>${esc(t('pt.col.name'))}</th><th>${esc(t('pt.col.pts'))}</th><th>${esc(t('pt.col.actions'))}</th></tr></thead>
            <tbody data-rows></tbody>
          </table></div>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('points', () => points, $('[data-save-state]'), show);

  // ---------------------------------------------------------------- configurações
  box.querySelectorAll('[data-form]').forEach((f) => f.addEventListener('input', (ev) => {
    if (readField(ev.target, POINTS_SPEC, points)) saver.schedule();
    applyDeps($('[data-form="excl"]'), EXCL_DEPS, points);
  }));
  applyDeps($('[data-form="excl"]'), EXCL_DEPS, points);

  // ---------------------------------------------------------------- loja (0.8.0: a criação dos itens foi para a página Loja)
  function renderStore() {
    $('[data-store]').innerHTML = points.store.length
      ? `<ul class="lv-cmds">${points.store.map((it, i) => `<li><code>${i + 1}</code> <strong>${esc(it.name)}</strong> · ${esc(Number(it.cost).toLocaleString('pt-BR'))} ${esc(points.name)}${it.enabled ? '' : ` · ${esc(t('pt.off'))}`}</li>`).join('')}</ul>`
      : `<p>${esc(t('pt.storeEmpty'))}</p>`;
  }
  $('[data-test-redeem]').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    const r = await api('/api/test-event', { method: 'POST', body: { type: 'redeem' } });
    ev.target.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else show(t('pt.testSent'), 'ok');
  });

  // ---------------------------------------------------------------- ao vivo
  function renderLive() {
    const on = liveState.twitch || liveState.manual || liveState.youtube;
    const src = [liveState.twitch && 'Twitch', liveState.youtube && 'YouTube', liveState.manual && t('pt.manual')].filter(Boolean).join(', ');
    $('[data-live-text]').innerHTML = on
      ? `<span class="tag ok">${esc(t('pt.onAir'))}</span> ${esc(src)}`
      : `<span class="tag">${esc(t('pt.offAir'))}</span>`;
    $('[data-live-manual]').checked = Boolean(liveState.manual);
  }
  $('[data-live-manual]').addEventListener('change', async (ev) => {
    const r = await api('/api/live', { method: 'POST', body: { manual: ev.target.checked } });
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      ev.target.checked = !ev.target.checked;
      return;
    }
    liveState = { ...liveState, ...(r.data.live || {}) };
    renderLive();
  });

  // ---------------------------------------------------------------- ranking
  const platIcons = (r) => {
    const list = [r.p, ...(r.links || []).map((l) => (l.k.startsWith('yt:') ? 'youtube' : 'twitch'))];
    return [...new Set(list)].map((p) => `<span class="lv-plat ${p}">${LOGO[p] || ''}</span>`).join('');
  };

  async function loadRanking() {
    const r = await api(`/api/points/top?limit=200&q=${encodeURIComponent(query)}`);
    if (!r.ok) {
      $('[data-rows]').innerHTML = `<tr><td colspan="4">${esc(errorText(r.data.error || 'offline'))}</td></tr>`;
      return;
    }
    $('[data-total]').textContent = t('pt.total', { n: r.data.total });
    $('[data-rows]').innerHTML = r.data.rows.length ? r.data.rows.map((row) => `
      <tr data-key="${esc(row.k)}" class="${mergeFrom === row.k ? 'is-merging' : ''}">
        <td>${row.rank}</td>
        <td><span class="lv-name">${platIcons(row)} ${esc(row.n)}</span>
          ${row.links.length ? `<div class="auth-small">${row.links.map((l) => `${esc(t('pt.linkedWith', { n: l.n }))} <button type="button" class="lv-link" data-unmerge="${esc(l.k)}">${esc(t('pt.unmerge'))}</button>`).join('<br>')}</div>` : ''}</td>
        <td class="lv-num">${esc(Number(row.pts).toLocaleString('pt-BR'))}</td>
        <td class="lv-actions">
          <button type="button" class="gb-btn small" data-act="add">±</button>
          <button type="button" class="gb-btn small" data-act="set">=</button>
          <button type="button" class="gb-btn small" data-act="merge">${esc(t(mergeFrom === row.k ? 'pt.cancel' : 'pt.merge'))}</button>
        </td>
      </tr>`).join('') : `<tr><td colspan="4">${esc(t('pt.empty'))}</td></tr>`;
  }

  $('[data-rows]').addEventListener('click', async (ev) => {
    const un = ev.target.closest('[data-unmerge]');
    if (un) {
      if (!window.confirm(t('pt.confirmUnmerge'))) return;
      const r = await api('/api/points/unmerge', { method: 'POST', body: { key: un.dataset.unmerge } });
      if (!r.ok) show(errorText(r.data.error || 'offline'));
      loadRanking();
      return;
    }
    const b = ev.target.closest('[data-act]');
    const tr = ev.target.closest('[data-key]');
    if (!b || !tr) return;
    const key = tr.dataset.key;
    let r = null;
    if (b.dataset.act === 'add') {
      const v = Number(window.prompt(t('pt.promptAdd')));
      if (!Number.isFinite(v) || !v) return;
      r = await api('/api/points/adjust', { method: 'POST', body: { key, delta: v } });
    } else if (b.dataset.act === 'set') {
      const raw = window.prompt(t('pt.promptSet'));
      if (raw === null || raw === '' || !Number.isFinite(Number(raw))) return;
      r = await api('/api/points/adjust', { method: 'POST', body: { key, set: Number(raw) } });
    } else if (b.dataset.act === 'merge') {
      if (!mergeFrom || mergeFrom === key) {
        mergeFrom = mergeFrom === key ? null : key;
        $('[data-merge-hint]').textContent = mergeFrom ? t('pt.mergeNext') : '';
        $('[data-merge-hint]').hidden = !mergeFrom; // 0.10.1: à vista só durante a união
        loadRanking();
        return;
      }
      if (!window.confirm(t('pt.confirmMerge'))) return;
      r = await api('/api/points/merge', { method: 'POST', body: { a: mergeFrom, b: key } });
      mergeFrom = null;
      $('[data-merge-hint]').hidden = true;
    }
    if (r && !r.ok) show(errorText(r.data.error || 'offline'));
    loadRanking();
  });

  let searchTimer = null;
  $('[data-search]').addEventListener('input', (ev) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      query = ev.target.value.trim();
      loadRanking();
    }, 300);
  });

  $('[data-create]').addEventListener('click', (ev) => {
    ev.target.disabled = true;
    createOverlay('top', t('pt.overlayName'), show).finally(() => { ev.target.disabled = false; });
  });

  // ---------------------------------------------------------------- tempo real
  let topTimer = null;
  dashRealtime(box, (m) => {
    if (m.t === 'status' && m.status && m.status.live) {
      liveState = m.status.live;
      renderLive();
    }
    if (m.t === 'top') {
      clearTimeout(topTimer);
      topTimer = setTimeout(loadRanking, 500);
    }
  });

  renderStore();
  renderLive();
  await loadRanking();
}
