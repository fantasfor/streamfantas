// Página Enquete (0.8.0): criar a pergunta, acompanhar os votos ao vivo (!votar N no chat das duas plataformas)
// e o resultado. O widget "Enquete" do editor mostra as barras no OBS.
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { requireLogin, headHtml, noticer, dashRealtime, createOverlay } from './live-common.js';
import { mountObsBar } from './obs-bar.js';
import { onLeavePage } from '../page-life.js';

const MAX_OPTIONS = 6;
const DURATIONS = [0, 30, 60, 120, 180, 300, 600, 900];
const DRAFT = 'poll_draft';

export async function initPollPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'poll.title', 'poll.needLogin', () => initPollPage(root));
  if (!me) return;
  box.innerHTML = headHtml('poll.title', 'poll.lead');
  const show = noticer(box);
  mountObsBar(box, { types: ['poll'], template: 'poll', name: t('poll.overlayName'), show }); // 0.10.0: URL do OBS no topo
  let draft = { question: '', options: ['', ''], duration: 120, platforms: 'both', announce: true };
  try { draft = { ...draft, ...JSON.parse(localStorage.getItem(DRAFT) || '{}') }; } catch (e) { /* ignora */ }
  let poll = null;
  let history = [];
  let tick = null;

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        <div class="panel">
          <h2>${esc(t('poll.new'))}</h2>
          <label class="ed-field ed-wide"><span>${esc(t('poll.question'))}</span><input type="text" data-q maxlength="120" placeholder="${esc(t('poll.questionPh'))}"></label>
          <div data-opts></div>
          <button type="button" class="gb-btn small" data-add-opt>+ ${esc(t('poll.addOption'))}</button>
          <div class="ed-props-grid">
            <label class="ed-field"><span>${esc(t('poll.duration'))}</span><select data-dur>
              ${DURATIONS.map((s) => `<option value="${s}">${esc(s ? (s >= 60 ? t('poll.min', { n: s / 60 }) : t('poll.sec', { n: s })) : t('poll.noLimit'))}</option>`).join('')}</select></label>
            <label class="ed-field"><span>${esc(t('poll.platforms'))}</span><select data-plat>
              ${['both', 'twitch', 'youtube'].map((p) => `<option value="${p}">${esc(t(`p.platforms.${p}`))}</option>`).join('')}</select></label>
          </div>
          <label class="ed-check"><input type="checkbox" data-announce> ${esc(t('poll.announce'))}</label>
          <p class="auth-small">${esc(t('poll.announceHint'))}</p>
          <div class="lv-row">
            <button type="button" class="gb-btn primary" data-start>${esc(t('poll.start'))}</button>
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('poll.overlay'))}</h2>
          <p class="auth-small">${esc(t('poll.overlayHint'))}</p>
          <button type="button" class="gb-btn small primary" data-create>${esc(t('poll.createOverlay'))}</button>
        </div>
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('poll.current'))} <span class="auth-small" data-poll-state></span></h2>
            <div class="lv-row">
              <button type="button" class="gb-btn small primary" data-end>${esc(t('poll.end'))}</button>
              <button type="button" class="gb-btn small" data-clear>${esc(t('poll.clear'))}</button>
            </div>
          </div>
          <div data-live></div>
          <p class="auth-small">${esc(t('poll.voteHint'))}</p>
        </div>
        <div class="panel">
          <h2>${esc(t('poll.history'))}</h2>
          <div data-history></div>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  $('[data-q]').value = draft.question;
  $('[data-dur]').value = String(DURATIONS.includes(Number(draft.duration)) ? draft.duration : 120);
  $('[data-plat]').value = draft.platforms;
  $('[data-announce]').checked = draft.announce !== false;

  function saveDraft() {
    draft.question = $('[data-q]').value;
    draft.duration = Number($('[data-dur]').value);
    draft.platforms = $('[data-plat]').value;
    draft.announce = $('[data-announce]').checked;
    try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch (e) { /* ignora */ }
  }

  function renderOptions() {
    $('[data-opts]').innerHTML = draft.options.map((o, i) => `
      <div class="lv-row poll-opt">
        <label class="ed-field cmd-test-text"><span>${esc(t('poll.option', { n: i + 1 }))}</span><input type="text" maxlength="60" data-opt="${i}" value="${esc(o)}"></label>
        ${draft.options.length > 2 ? `<button type="button" class="gb-btn small" data-del-opt="${i}" aria-label="${esc(t('ed.remove'))}">✕</button>` : ''}
      </div>`).join('');
    $('[data-add-opt]').disabled = draft.options.length >= MAX_OPTIONS;
  }

  box.addEventListener('input', (ev) => {
    if (ev.target.matches('[data-opt]')) draft.options[Number(ev.target.dataset.opt)] = ev.target.value;
    saveDraft();
  });
  box.addEventListener('change', saveDraft);
  box.addEventListener('click', (ev) => {
    const del = ev.target.closest('[data-del-opt]');
    if (del) {
      draft.options.splice(Number(del.dataset.delOpt), 1);
      renderOptions();
      saveDraft();
    }
  });
  $('[data-add-opt]').addEventListener('click', () => {
    if (draft.options.length >= MAX_OPTIONS) return;
    draft.options.push('');
    renderOptions();
    saveDraft();
    box.querySelector(`[data-opt="${draft.options.length - 1}"]`).focus();
  });

  const left = (p) => {
    const s = Math.max(0, Math.ceil((p.endsAt - Date.now()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function renderLive() {
    const open = poll && poll.status === 'open';
    $('[data-start]').disabled = Boolean(open);
    $('[data-end]').disabled = !open;
    $('[data-clear]').disabled = !poll;
    $('[data-poll-state]').textContent = !poll ? t('poll.none') : (open ? (poll.endsAt ? t('poll.openLeft', { t: left(poll) }) : t('poll.open')) : t('poll.closed'));
    if (!poll) {
      $('[data-live]').innerHTML = `<p>${esc(t('poll.noneHint'))}</p>`;
      return;
    }
    $('[data-live]').innerHTML = `
      <p class="poll-q"><strong>${esc(poll.question)}</strong> · ${esc(t('poll.votes', { n: poll.total }))}</p>
      ${poll.options.map((o, i) => `
        <div class="poll-row ${o.win ? 'win' : ''}">
          <div class="lv-row lv-between"><span><code>!votar ${i + 1}</code> ${esc(o.t)}</span><span>${esc(Number(o.pct).toLocaleString('pt-BR'))}% (${o.v})</span></div>
          <div class="poll-track"><div class="poll-fill" data-pct="${Math.max(0, Math.min(100, Number(o.pct) || 0))}"></div></div>
        </div>`).join('')}`;
    // largura aplicada por JS (a CSP do site não aceita style="" dentro do HTML)
    $('[data-live]').querySelectorAll('[data-pct]').forEach((el) => { el.style.width = `${el.dataset.pct}%`; });
  }

  function renderHistory() {
    $('[data-history]').innerHTML = history.length ? `<ul class="lv-cmds">${history.map((h) => {
      const max = Math.max(0, ...h.options.map((o) => o.v));
      return `<li><strong>${esc(h.question)}</strong> · ${esc(new Date(h.at).toLocaleString())}<br>${h.options.map((o) => `${o.v === max && h.total ? '<strong>' : ''}${esc(o.t)} (${o.v})${o.v === max && h.total ? '</strong>' : ''}`).join(' · ')}</li>`;
    }).join('')}</ul>` : `<p>${esc(t('poll.noHistory'))}</p>`;
  }

  async function refresh() {
    const r = await api('/api/poll');
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return; }
    poll = r.data.poll;
    history = r.data.history || [];
    renderLive();
    renderHistory();
  }

  async function action(name, extra = {}) {
    const r = await api('/api/poll/action', { method: 'POST', body: { action: name, ...extra } });
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return false; }
    await refresh();
    return true;
  }

  $('[data-start]').addEventListener('click', async (ev) => {
    saveDraft();
    const options = draft.options.map((o) => o.trim()).filter(Boolean);
    if (!draft.question.trim()) { show(t('err.poll_question')); return; }
    if (options.length < 2) { show(t('err.poll_options')); return; }
    ev.target.disabled = true;
    const ok = await action('start', { poll: { question: draft.question, options, duration: draft.duration, platforms: draft.platforms, announce: draft.announce } });
    if (ok) show(t('poll.started'), 'ok');
    renderLive();
  });
  $('[data-end]').addEventListener('click', () => action('end'));
  $('[data-clear]').addEventListener('click', () => {
    if (poll && poll.status === 'open' && !window.confirm(t('poll.confirmClear'))) return;
    action('clear');
  });
  $('[data-create]').addEventListener('click', (ev) => {
    ev.target.disabled = true;
    createOverlay('poll', t('poll.overlayName'), show).finally(() => { ev.target.disabled = false; });
  });

  renderOptions();
  await refresh();
  tick = setInterval(() => { if (poll && poll.status === 'open' && poll.endsAt) renderLive(); }, 1000);
  dashRealtime(box, (m) => {
    if (m.t === 'poll') {
      const wasOpen = poll && poll.status === 'open';
      poll = m.poll;
      renderLive();
      if (wasOpen && poll && poll.status === 'closed') refresh();
    }
  });
  onLeavePage(() => clearInterval(tick));
}
