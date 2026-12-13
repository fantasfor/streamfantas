// Página Simulador (0.8.0): todos os testes num lugar só. Os eventos passam pelo mesmo caminho dos de verdade
// (alertas, metas, labels, pontos, comandos, sorteio e enquete) e aparecem no OBS. As respostas do bot não vão para
// o chat: aparecem aqui. Desmarcando "Contar de verdade", vira o teste antigo (só aparece na tela).
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { requireLogin, headHtml, noticer, dashRealtime } from './live-common.js';

const GROUPS = {
  twitch: ['follow', 'sub', 'resub', 'gift', 'bits', 'raid'],
  youtube: ['member', 'milestone', 'ytgift', 'superchat', 'supersticker'],
  chat: ['chat', 'entry', 'vote', 'emotes', 'redeem', 'points', 'viewers'],
};
// tipos com valor: o campo "Valor" vale para eles
const VALUE_HINT = { sub: 'months', resub: 'months', gift: 'count', ytgift: 'count', bits: 'bits', raid: 'count', superchat: 'money', supersticker: 'money', milestone: 'months', vote: 'option', points: 'points' };
const STORAGE = 'sim_opts';

export async function initSimulatorPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'sim.title', 'sim.needLogin', () => initSimulatorPage(root));
  if (!me) return;
  box.innerHTML = headHtml('sim.title', 'sim.lead');
  const show = noticer(box);
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE) || '{}'); } catch (e) { /* ignora */ }

  const btn = (type, cls = '') => `<button type="button" class="gb-btn small ${cls}" data-sim="${type}" title="${esc(t(`sim.hint.${type}`))}">${esc(t(`sim.t.${type}`))}</button>`;
  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        <div class="panel">
          <h2>${esc(t('sim.who'))}</h2>
          <div class="ed-props-grid">
            <label class="ed-field"><span>${esc(t('sim.name'))}</span><input type="text" data-name maxlength="25" value="${esc(saved.name || t('sim.defaultName'))}"></label>
            <label class="ed-field"><span>${esc(t('sim.platform'))}</span><select data-platform>
              ${['twitch', 'youtube'].map((p) => `<option value="${p}" ${saved.platform === p ? 'selected' : ''}>${p === 'twitch' ? 'Twitch' : 'YouTube'}</option>`).join('')}</select></label>
            <label class="ed-field"><span>${esc(t('sim.badge'))}</span><select data-badge>
              ${['', 'sub', 'mod'].map((b) => `<option value="${b}" ${(saved.badge || '') === b ? 'selected' : ''}>${esc(t(`sim.badge.${b || 'none'}`))}</option>`).join('')}</select></label>
            <label class="ed-field"><span>${esc(t('sim.value'))}</span><input type="number" min="1" max="100000000" step="1" data-value placeholder="${esc(t('sim.valueAuto'))}"></label>
          </div>
          <label class="ed-check"><input type="checkbox" data-real ${saved.real === false ? '' : 'checked'}> ${esc(t('sim.real'))}</label>
          <p class="auth-small">${esc(t('sim.realHint'))}</p>
        </div>
        <div class="panel">
          <h2><span class="lv-plat twitch">${LOGO.twitch}</span> Twitch</h2>
          <div class="sim-btns">${GROUPS.twitch.map((k) => btn(k)).join('')}</div>
          <h2><span class="lv-plat youtube">${LOGO.youtube}</span> YouTube</h2>
          <div class="sim-btns">${GROUPS.youtube.map((k) => btn(k)).join('')}</div>
        </div>
        <div class="panel">
          <h2>${esc(t('sim.chatTitle'))}</h2>
          <div class="lv-row">
            <label class="ed-field cmd-test-text"><span>${esc(t('sim.message'))}</span><input type="text" data-text maxlength="300" placeholder="${esc(t('sim.messagePh'))}"></label>
          </div>
          <div class="sim-btns">${GROUPS.chat.map((k) => btn(k, k === 'chat' ? 'primary' : '')).join('')}</div>
          <p class="auth-small">${esc(t('sim.chatHint'))}</p>
        </div>
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between"><h2>${esc(t('sim.log'))}</h2><button type="button" class="gb-btn small" data-clear-log>${esc(t('sim.clearLog'))}</button></div>
          <ol class="sim-log" data-log aria-live="polite"></ol>
        </div>
        <div class="panel">
          <h2>${esc(t('sim.reset'))}</h2>
          <p class="auth-small">${esc(t('sim.resetHint'))}</p>
          <div class="sim-btns">
            <button type="button" class="gb-btn small" data-reset="session">${esc(t('sim.resetSession'))}</button>
            <button type="button" class="gb-btn small" data-reset="last">${esc(t('sim.resetLast'))}</button>
            <button type="button" class="gb-btn small" data-reset="top">${esc(t('sim.resetTop'))}</button>
            <button type="button" class="gb-btn small danger" data-sim="clear">${esc(t('sim.t.clear'))}</button>
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('sim.where'))}</h2>
          <ul class="lv-cmds">
            <li><a href="#alertas">${esc(t('nav.alerts'))}</a>: ${esc(t('sim.where.alerts'))}</li>
            <li><a href="#metas">${esc(t('nav.goals'))}</a>: ${esc(t('sim.where.goals'))}</li>
            <li><a href="#editor">${esc(t('nav.editor'))}</a>: ${esc(t('sim.where.editor'))}</li>
            <li><a href="#sorteio?aba=jogos">${esc(t('nav.minigames'))}</a>: ${esc(t('sim.where.games'))}</li>
          </ul>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const log = $('[data-log]');

  function remember() {
    try {
      localStorage.setItem(STORAGE, JSON.stringify({ name: $('[data-name]').value.trim(), platform: $('[data-platform]').value, badge: $('[data-badge]').value, real: $('[data-real]').checked }));
    } catch (e) { /* ignora */ }
  }
  box.addEventListener('change', (ev) => { if (ev.target.matches('[data-name],[data-platform],[data-badge],[data-real]')) remember(); });

  function addLog(html, kind = '') {
    const li = document.createElement('li');
    li.className = kind;
    const time = new Date().toLocaleTimeString();
    li.innerHTML = `<span class="sim-time">${esc(time)}</span> ${html}`;
    log.prepend(li);
    while (log.children.length > 40) log.lastChild.remove();
  }

  function describe(e) {
    if (!e) return '';
    const who = `<strong>${esc(e.user && e.user.name)}</strong>`;
    if (e.kind === 'chat') return `${who}: ${esc((e.parts || []).map((p) => p.v).join(''))}`;
    return `${who} · ${esc(t(`sim.t.${e.kind === 'sub' && e.resub ? 'resub' : e.kind}`))}${e.amount ? ` · ${esc(e.amount)}` : (e.value > 1 ? ` · ${esc(String(e.value))}` : '')}`;
  }

  box.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-sim]');
    const r0 = ev.target.closest('[data-reset]');
    if (ev.target.closest('[data-clear-log]')) { log.textContent = ''; return; }
    if (r0) {
      if (!window.confirm(t(`sim.confirm.${r0.dataset.reset}`))) return;
      const r = await api('/api/stats/reset', { method: 'POST', body: { what: r0.dataset.reset } });
      if (!r.ok) show(errorText(r.data.error || 'offline'));
      else addLog(esc(t('sim.resetDone')), 'ok');
      return;
    }
    if (!b) return;
    const type = b.dataset.sim;
    if (type === 'clear' && !window.confirm(t('sim.confirm.clear'))) return;
    const value = Number($('[data-value]').value);
    const body = {
      type,
      name: $('[data-name]').value.trim(),
      platform: $('[data-platform]').value,
      badge: $('[data-badge]').value,
      text: $('[data-text]').value.trim(),
      real: $('[data-real]').checked,
      value: value > 0 ? value : undefined,
    };
    if (type === 'chat' && !body.text) { $('[data-text]').focus(); show(t('sim.needText')); return; }
    b.disabled = true;
    const r = await api('/api/simulate', { method: 'POST', body });
    b.disabled = false;
    if (!r.ok) {
      addLog(esc(errorText(r.data.error || 'offline')), 'gw-bad');
      return;
    }
    const d = r.data;
    if (type === 'points') addLog(esc(t('sim.pointsDone', { n: d.name, p: Number(d.pts).toLocaleString('pt-BR') })), 'ok');
    else if (type === 'viewers') addLog(esc(t('sim.viewersDone')), 'ok');
    else if (type === 'clear') addLog(esc(t('sim.clearDone', { n: d.removed })), 'ok');
    else {
      addLog(`${describe(d.event)}${d.event && d.event.test ? ` <span class="tag">${esc(t('sim.onlyScreen'))}</span>` : ''}`);
      for (const reply of d.replies || []) addLog(`<span class="sim-bot">${esc(t('sim.botWould'))}</span> ${esc(reply)}`, 'sim-reply');
    }
    if (type === 'chat') $('[data-text]').select();
  });
  $('[data-text]').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') box.querySelector('[data-sim="chat"]').click();
  });

  // valor: dica do que ele significa para cada botão
  box.querySelectorAll('[data-sim]').forEach((b) => {
    const hint = VALUE_HINT[b.dataset.sim];
    if (hint) b.addEventListener('mouseenter', () => { $('[data-value]').placeholder = t(`sim.value.${hint}`); });
  });

  const seenQueue = new Set(); // cada pedido novo na fila aparece uma vez só no registro
  dashRealtime(box, (m) => {
    if (m.t !== 'shop' || !m.shop || !Array.isArray(m.shop.queue)) return;
    for (const r of m.shop.queue) {
      if (seenQueue.has(r.id)) continue;
      seenQueue.add(r.id);
      if (r.sim && Date.now() - r.at < 3000) addLog(esc(t('sim.queued', { i: r.item })), 'ok');
    }
  });
}
