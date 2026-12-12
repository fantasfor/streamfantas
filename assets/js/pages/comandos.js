// Página Comandos (0.7.0): comandos personalizados, comandos prontos (ligar/desligar), comandos de pontos
// (os mesmos da página Pontos) e temporizadores. As respostas saem no chat pelo servidor (servidor/src/commands.js).
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { POINTS_SPEC, cleanBySpec } from '../widgets/settings.js';
import {
  BUILTIN, BUILTIN_KEYS, CUSTOM_SPEC, TIMER_SPEC, COMMANDS_GLOBAL_SPEC, MAX_CUSTOM, MAX_TIMERS, cleanCommands,
} from '../commands-spec.js';
import { requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, randomId, dashRealtime, inPageTabsHtml, wireInPageTabs } from './live-common.js';

const POINT_CMDS = ['cmdPontos', 'cmdTop', 'cmdLoja', 'allowUnite']; // 0.10.1: sem o !dar
const EXAMPLES = ['discord', 'redes', 'lurk', 'regras'];

export async function initCommandsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'cmd.title', 'cmd.needLogin', () => initCommandsPage(root));
  if (!me) return;
  const settings = await loadSettings();
  box.innerHTML = headHtml('cmd.title', 'cmd.lead');
  const show = noticer(box);
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const cmds = settings.commands;
  const points = settings.points;

  const plat = (p) => (p === 'both' ? ['twitch', 'youtube'] : [p]).map((x) => `<span class="lv-plat ${x}">${LOGO[x]}</span>`).join('');
  // 0.10.0: a página virou uma lista organizada: testar no topo e abas (meus, prontos, de pontos, temporizadores, geral)
  const TABS = [
    { id: 'mine', label: t('cmd.tab.mine') },
    { id: 'ready', label: t('cmd.tab.ready') },
    { id: 'points', label: t('cmd.tab.points') },
    { id: 'timers', label: t('cmd.tab.timers') },
    { id: 'general', label: t('cmd.general') },
  ];
  box.insertAdjacentHTML('beforeend', `
    <div class="panel cmd-test-bar">
      <h2>${esc(t('cmd.test'))}</h2>
      <p class="auth-small">${esc(t('cmd.testHint'))}</p>
      <div class="lv-row">
        <label class="ed-field cmd-test-text"><span class="sr-only">${esc(t('cmd.test'))}</span><input type="text" data-test-text maxlength="300" placeholder="!discord"></label>
        <label class="ed-field lv-small"><span>${esc(t('cmd.testAs'))}</span>
          <select data-test-as>${['mod', 'sub', 'all'].map((x) => `<option value="${x}">${esc(t(`cmd.c.perm.${x}`))}</option>`).join('')}</select></label>
        <label class="ed-field lv-small"><span>${esc(t('cmd.testPlat'))}</span>
          <select data-test-plat><option value="twitch">Twitch</option><option value="youtube">YouTube</option></select></label>
        <button type="button" class="gb-btn small primary" data-test-run>${esc(t('cmd.testRun'))}</button>
        <p class="cmd-test-out" data-test-out aria-live="polite"></p>
      </div>
    </div>
    <div class="cmd-tabs-row">${inPageTabsHtml('cmd.tabs', TABS, 'cmd')}<span class="ed-save" data-save-state aria-live="polite"></span></div>
    <div data-tabpanel="mine">
      <div class="panel">
        <div class="lv-row lv-between">
          <h2>${esc(t('cmd.custom'))} <span class="auth-small" data-custom-count></span></h2>
          <button type="button" class="gb-btn small primary" data-add-cmd>+ ${esc(t('cmd.addCmd'))}</button>
        </div>
        <div class="lv-row cmd-examples">${esc(t('cmd.examples'))} ${EXAMPLES.map((x) => `<button type="button" class="lv-link" data-example="${x}">!${x}</button>`).join(' ')}</div>
        <div data-custom></div>
        <details class="cmd-vars"><summary>${esc(t('cmd.varsTitle'))}</summary>
          <ul class="lv-cmds">${['usuario', 'alvo', 'n', 'todos', 'pontos', 'nomepontos', 'contador', 'uptime', 'aleatorio'].map((v) => `<li>${esc(t(`cmd.var.${v}`))}</li>`).join('')}</ul>
        </details>
      </div>
    </div>
    <div data-tabpanel="ready" hidden>
      <div class="panel">
        <h2>${esc(t('cmd.builtin'))}</h2>
        <p class="auth-small">${esc(t('cmd.builtinHint'))}</p>
        <div class="lv-table-wrap">
          <table class="lv-table cmd-table" data-builtin>
            <thead><tr><th scope="col">${esc(t('cmd.list.on'))}</th><th scope="col">${esc(t('cmd.list.name'))}</th><th scope="col">${esc(t('cmd.list.what'))}</th><th scope="col">${esc(t('cmd.list.cd'))}</th></tr></thead>
            <tbody>${BUILTIN_KEYS.map((k) => {
              const name = BUILTIN[k].names.join(' ');
              return `<tr data-b="${k}">
                <td><input type="checkbox" data-bk="enabled" ${cmds.builtin[k].enabled ? 'checked' : ''} aria-label="${esc(`${t('cmd.list.on')}: ${name}`)}"></td>
                <td><code>${esc(name)}</code> <span class="lv-plat-pair" title="${esc(t(`cmd.plat.${BUILTIN[k].platform}`))}">${plat(BUILTIN[k].platform)}</span></td>
                <td>${esc(t(`cmd.b.${k}`))}${BUILTIN[k].perm === 'mod' ? ` <strong>${esc(t('cmd.modOnly'))}</strong>` : ''}</td>
                <td><input type="number" class="cmd-cd" min="0" max="3600" data-bk="cooldown" value="${cmds.builtin[k].cooldown}" aria-label="${esc(`${t('cmd.c.cooldown')}: ${name}`)}"></td>
              </tr>`;
            }).join('')}</tbody>
          </table>
        </div>
      </div>
    </div>
    <div data-tabpanel="points" hidden>
      <div class="panel">
        <div class="lv-row lv-between"><h2>${esc(t('cmd.points'))}</h2><span class="ed-save" data-save-points></span></div>
        <p class="auth-small">${esc(t('cmd.pointsHint'))}</p>
        <div data-points>${formHtml('pt.f', POINTS_SPEC, points, POINT_CMDS)}</div>
        <a class="gb-btn small" href="#pontos">${esc(t('cmd.openPoints'))}</a>
      </div>
    </div>
    <div data-tabpanel="timers" hidden>
      <div class="panel">
        <div class="lv-row lv-between">
          <h2>${esc(t('cmd.timers'))}</h2>
          <button type="button" class="gb-btn small primary" data-add-timer>+ ${esc(t('cmd.addTimer'))}</button>
        </div>
        <p class="auth-small">${esc(t('cmd.timersHint'))}</p>
        <div data-timers></div>
      </div>
    </div>
    <div data-tabpanel="general" hidden>
      <div class="panel">
        <h2>${esc(t('cmd.general'))}</h2>
        <div data-global>${formHtml('cmd.g', COMMANDS_GLOBAL_SPEC, cmds)}</div>
        <p class="auth-small">${esc(t('cmd.ytHint'))}</p>
        <p class="auth-small">${esc(t('cmd.sendHint'))}</p>
      </div>
    </div>`);
  wireInPageTabs(box, 'cmd', 'ovl.cmdTab');

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('commands', () => cmds, $('[data-save-state]'), show);
  const pointsSaver = autoSaver('points', () => points, $('[data-save-points]'), show);

  // ---------------------------------------------------------------- geral, prontos e pontos
  $('[data-global]').addEventListener('input', (ev) => { if (readField(ev.target, COMMANDS_GLOBAL_SPEC, cmds)) saver.schedule(); });
  $('[data-points]').addEventListener('input', (ev) => { if (readField(ev.target, POINTS_SPEC, points)) pointsSaver.schedule(); });
  $('[data-builtin]').addEventListener('input', (ev) => {
    const row = ev.target.closest('[data-b]');
    const k = ev.target.dataset.bk;
    if (!row || !k) return;
    const b = cmds.builtin[row.dataset.b];
    if (k === 'enabled') b.enabled = ev.target.checked;
    else if (ev.target.value !== '') b.cooldown = Math.max(0, Math.min(3600, Math.round(Number(ev.target.value) || 0)));
    saver.schedule();
  });

  // ---------------------------------------------------------------- personalizados
  // o servidor limpa igual (cleanCommands): nome repetido ou reservado fica desligado
  function problems() {
    const c = cleanCommands(cmds);
    return Object.fromEntries(c.custom.map((x) => [x.id, x.clash ? 'clash' : (!x.response ? 'empty' : '')]));
  }
  const customSummary = (c, issue) => `<code>${esc(c.name)}</code>${c.aliases ? ` <span class="auth-small">${esc(c.aliases)}</span>` : ''}
    · ${esc(t(`cmd.c.perm.${c.perm}`))}${c.enabled ? '' : ` · ${esc(t('pt.off'))}`}${issue ? ` · <span class="gw-bad">${esc(t(`cmd.issue.${issue}`))}</span>` : ''}`;

  function renderCustom(openId = '') {
    const issues = problems();
    $('[data-custom-count]').textContent = `(${cmds.custom.length}/${MAX_CUSTOM})`;
    $('[data-add-cmd]').disabled = cmds.custom.length >= MAX_CUSTOM;
    $('[data-custom]').innerHTML = cmds.custom.length ? cmds.custom.map((c, i) => `
      <details class="lv-item" data-cmd="${i}" ${c.id === openId ? 'open' : ''}>
        <summary>${customSummary(c, issues[c.id])}</summary>
        ${formHtml('cmd.c', CUSTOM_SPEC, c)}
        <button type="button" class="gb-btn small danger" data-del-cmd="${i}">${esc(t('ed.remove'))}</button>
      </details>`).join('') : `<p>${esc(t('cmd.noCustom'))}</p>`;
  }
  function refreshSummaries() {
    const issues = problems();
    box.querySelectorAll('[data-cmd]').forEach((row) => {
      const c = cmds.custom[Number(row.dataset.cmd)];
      if (c) row.querySelector('summary').innerHTML = customSummary(c, issues[c.id]);
    });
  }
  function addCommand(base) {
    if (cmds.custom.length >= MAX_CUSTOM) return;
    const c = { id: randomId('c'), ...cleanBySpec(CUSTOM_SPEC, base) };
    cmds.custom.push(c);
    renderCustom(c.id);
    saver.schedule();
  }
  $('[data-custom]').addEventListener('input', (ev) => {
    const row = ev.target.closest('[data-cmd]');
    if (!row) return;
    const c = cmds.custom[Number(row.dataset.cmd)];
    if (!readField(ev.target, CUSTOM_SPEC, c)) return;
    refreshSummaries();
    saver.schedule();
  });
  // ao sair do campo, mostra o nome como o servidor guarda ("Discord" -> "!discord")
  $('[data-custom]').addEventListener('change', (ev) => {
    const row = ev.target.closest('[data-cmd]');
    if (!row || !['name', 'aliases'].includes(ev.target.dataset.k)) return;
    const i = Number(row.dataset.cmd);
    const clean = cleanCommands({ custom: [cmds.custom[i]] }).custom[0];
    cmds.custom[i][ev.target.dataset.k] = clean[ev.target.dataset.k];
    ev.target.value = clean[ev.target.dataset.k];
    refreshSummaries();
    saver.schedule();
  });
  box.addEventListener('click', (ev) => {
    const del = ev.target.closest('[data-del-cmd]');
    if (del) {
      cmds.custom.splice(Number(del.dataset.delCmd), 1);
      renderCustom();
      saver.schedule();
      return;
    }
    const ex = ev.target.closest('[data-example]');
    if (ex) {
      const k = ex.dataset.example;
      if (cmds.custom.some((c) => c.name === `!${k}`)) { show(t('cmd.exists', { n: `!${k}` })); return; }
      addCommand({ name: `!${k}`, response: t(`cmd.ex.${k}`), cooldown: 15 });
      return;
    }
    const delT = ev.target.closest('[data-del-timer]');
    if (delT) {
      cmds.timers.splice(Number(delT.dataset.delTimer), 1);
      renderTimers();
      saver.schedule();
    }
  });
  $('[data-add-cmd]').addEventListener('click', () => addCommand({ name: '!novo', response: '' }));

  // ---------------------------------------------------------------- temporizadores
  const timerSummary = (tm) => `<strong>${esc(tm.name)}</strong> · ${esc(t('cmd.every', { m: tm.interval }))} · ${esc(t(`cmd.t.platforms.${tm.platforms}`))}${tm.enabled ? '' : ` · ${esc(t('pt.off'))}`}${tm.message ? '' : ` · <span class="gw-bad">${esc(t('cmd.issue.empty'))}</span>`}`;
  function renderTimers(openId = '') {
    $('[data-add-timer]').disabled = cmds.timers.length >= MAX_TIMERS;
    $('[data-timers]').innerHTML = cmds.timers.length ? cmds.timers.map((tm, i) => `
      <details class="lv-item" data-timer="${i}" ${tm.id === openId ? 'open' : ''}>
        <summary>${timerSummary(tm)}</summary>
        ${formHtml('cmd.t', TIMER_SPEC, tm)}
        <button type="button" class="gb-btn small danger" data-del-timer="${i}">${esc(t('ed.remove'))}</button>
      </details>`).join('') : `<p>${esc(t('cmd.noTimers'))}</p>`;
  }
  $('[data-timers]').addEventListener('input', (ev) => {
    const row = ev.target.closest('[data-timer]');
    if (!row) return;
    const tm = cmds.timers[Number(row.dataset.timer)];
    if (!readField(ev.target, TIMER_SPEC, tm)) return;
    row.querySelector('summary').innerHTML = timerSummary(tm);
    saver.schedule();
  });
  $('[data-add-timer]').addEventListener('click', () => {
    if (cmds.timers.length >= MAX_TIMERS) return;
    const tm = { id: randomId('t'), ...cleanBySpec(TIMER_SPEC, { name: t('cmd.newTimer'), message: t('cmd.newTimerMsg') }) };
    cmds.timers.push(tm);
    renderTimers(tm.id);
    saver.schedule();
  });

  // ---------------------------------------------------------------- testar
  async function runTest() {
    const text = $('[data-test-text]').value.trim();
    const out = $('[data-test-out]');
    if (!text) return;
    await saver.flush(); // o servidor testa com o que está salvo
    await pointsSaver.flush();
    const r = await api('/api/commands/test', { method: 'POST', body: { text, as: $('[data-test-as]').value, platform: $('[data-test-plat]').value, name: me.name } });
    if (!r.ok) { out.textContent = errorText(r.data.error || 'offline'); out.className = 'cmd-test-out gw-bad'; return; }
    const d = r.data;
    out.className = `cmd-test-out ${d.found && d.reply ? 'gw-ok' : 'gw-bad'}`;
    if (!d.found) out.textContent = t('cmd.testNone');
    else if (d.denied) out.textContent = t('cmd.testDenied');
    else out.textContent = d.reply ? `${t('cmd.testReply')} ${d.reply}` : t('cmd.testEmpty');
  }
  $('[data-test-run]').addEventListener('click', runTest);
  $('[data-test-text]').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') runTest(); });

  renderCustom();
  renderTimers();
  dashRealtime(box, () => {}); // só para o selo de conexão do título
}
