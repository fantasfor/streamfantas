// 0.11.2: página Moderadores.
//  - O dono adiciona e remove pessoas de confiança (pelo login da Twitch ou @ do YouTube) e escolhe, por pessoa,
//    o que cada uma pode fazer. Nada disso dá acesso ao que é só do dono (contas, URLs do OBS, arquivos,
//    configurações de alertas/TTS/pontos, moderadores, excluir dados).
//  - Quem é moderador de outros canais vê a lista deles e escolhe em qual quer agir.
// Quem confere as permissões é o servidor (403); esta página só mostra e edita a lista.
import { t } from '../i18n.js';
import { api, getChannel, setChannel } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { requireLogin, headHtml, noticer } from './live-common.js';
import { MOD_PAGE_PERM, modCanOpen } from '../sections.js';

const PERMS = ['chat', 'alerts', 'points', 'shop', 'giveaway', 'poll', 'goals', 'commands', 'moderation'];

/** Primeira página que este moderador pode abrir. */
function firstPage(perms) {
  return Object.keys(MOD_PAGE_PERM).find((p) => MOD_PAGE_PERM[p] !== 'any' && modCanOpen(p, perms))
    || (modCanOpen('multichat', perms) ? 'multichat' : 'moderadores');
}

export async function initModsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'mod.title', 'mod.needLogin', () => initModsPage(root));
  if (!me) return;
  box.innerHTML = headHtml('mod.title', 'mod.lead');
  const show = noticer(box);
  const acting = getChannel();
  const $ = (s) => box.querySelector(s);

  const permBoxes = (perms, attr) => `<div class="mods-perms">${PERMS.map((k) => `
    <label class="lv-check"><input type="checkbox" ${attr}="${k}" ${perms && perms[k] ? 'checked' : ''}> <span>${esc(t(`mod.perm.${k}`))}</span></label>`).join('')}</div>`;

  box.insertAdjacentHTML('beforeend', `
    <div class="panel" data-where>
      <h2>${esc(t('mod.whereTitle'))}</h2>
      <p class="auth-small">${esc(t('mod.whereHint'))}</p>
      <div data-channels><p class="auth-small" data-state>${esc(t('site.loading'))}</p></div>
    </div>
    ${acting ? `<div class="panel"><p>${esc(t('mod.ownerOnly'))}</p></div>` : `
    <div class="panel" data-owner>
      <h2>${esc(t('mod.addTitle'))}</h2>
      <p class="auth-small">${esc(t('mod.addHint'))}</p>
      <form class="mods-add" data-add>
        <div class="lv-row">
          <label class="ed-field"><span>${esc(t('mod.platform'))}</span><select data-a="provider">
            <option value="twitch">Twitch</option><option value="youtube">YouTube</option></select></label>
          <label class="ed-field"><span>${esc(t('mod.login'))}</span><input type="text" data-a="login" maxlength="120" autocomplete="off" placeholder="${esc(t('mod.loginPh.twitch'))}"></label>
        </div>
        <p class="auth-small"><strong>${esc(t('mod.permsTitle'))}</strong></p>
        ${permBoxes({}, 'data-ap')}
        <p><button type="submit" class="gb-btn">${esc(t('mod.add'))}</button></p>
      </form>
    </div>
    <div class="panel" data-owner>
      <h2>${esc(t('mod.listTitle'))}</h2>
      <div data-list><p class="auth-small" data-state>${esc(t('site.loading'))}</p></div>
      <p class="auth-small" data-keep>${esc(t('mod.never'))}</p>
    </div>`}`);

  // ---------------------------------------------------------------- onde sou moderador
  async function loadChannels() {
    const r = await api('/api/mods/channels');
    const el = $('[data-channels]');
    if (!r.ok) { el.innerHTML = `<p class="auth-small" data-state>${esc(errorText(r.data.error || 'offline'))}</p>`; return; }
    const list = r.data.channels || [];
    const cur = getChannel();
    // as permissões podem ter mudado: atualiza a cópia da aba (só aparência; o servidor confere sempre)
    if (cur) {
      const fresh = list.find((c) => c.owner === cur.owner);
      if (!fresh) setChannel(null);
      else if (JSON.stringify(fresh.perms) !== JSON.stringify(cur.perms)) setChannel(fresh);
    }
    el.innerHTML = (cur ? `<p class="lv-row"><strong>${esc(t('mod.actingAs', { name: cur.name }))}</strong>
        <button type="button" class="gb-btn small" data-leave-mod>${esc(t('mod.leave'))}</button></p>` : '')
      + (list.length ? `<ul class="mods-channels">${list.map((c) => `
        <li class="lv-row"><span>${esc(c.name)}</span>
          <span class="auth-small">${esc(PERMS.filter((k) => c.perms[k]).map((k) => t(`mod.perm.${k}`)).join(' · ') || t('mod.nothing'))}</span>
          ${cur && cur.owner === c.owner ? `<em>${esc(t('mod.here'))}</em>` : `<button type="button" class="gb-btn small" data-open="${esc(c.owner)}">${esc(t('mod.open'))}</button>`}
        </li>`).join('')}</ul>` : `<p class="auth-small" data-state>${esc(t('mod.noChannels'))}</p>`);
    el.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
      const c = list.find((x) => x.owner === b.dataset.open);
      if (!c) return;
      setChannel(c);
      location.hash = `#${firstPage(c.perms)}`;
    }));
  }

  // ---------------------------------------------------------------- meus moderadores (só o dono)
  let mods = [];
  async function loadMods() {
    const r = await api('/api/mods');
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return; }
    mods = r.data.mods || [];
    renderMods();
  }

  function renderMods() {
    const el = $('[data-list]');
    if (!el) return;
    el.innerHTML = mods.length ? mods.map((m) => `
      <div class="mods-item" data-id="${esc(m.id)}">
        <div class="lv-row">
          <span class="lv-plat ${esc(m.provider)}">${LOGO[m.provider] || ''}</span>
          <strong>${esc(m.name)}</strong> <span class="auth-small">${esc(m.login)}</span>
          <span class="auth-small">${esc(t(m.linked ? 'mod.linked' : 'mod.notLinked'))}</span>
          <button type="button" class="gb-btn small danger" data-remove>${esc(t('mod.remove'))}</button>
        </div>
        ${permBoxes(m.perms, 'data-p')}
      </div>`).join('') : `<p class="auth-small" data-state>${esc(t('mod.empty'))}</p>`;
  }

  if (!acting) {
    const form = $('[data-add]');
    const prov = form.querySelector('[data-a="provider"]');
    prov.addEventListener('change', () => { form.querySelector('[data-a="login"]').placeholder = t(`mod.loginPh.${prov.value}`); });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const perms = Object.fromEntries([...form.querySelectorAll('[data-ap]')].map((i) => [i.dataset.ap, i.checked]));
      const login = form.querySelector('[data-a="login"]').value.trim();
      if (!login) { show(t('mod.err.bad_login')); return; }
      const r = await api('/api/mods/add', { method: 'POST', body: { provider: prov.value, login, perms } });
      if (!r.ok) { show(modErr(r.data.error)); return; }
      form.querySelector('[data-a="login"]').value = '';
      form.querySelectorAll('[data-ap]').forEach((i) => { i.checked = false; });
      show(t('mod.added', { name: r.data.mod.name }), 'ok');
      loadMods();
    });
    const list = $('[data-list]');
    list.addEventListener('change', async (ev) => {
      const item = ev.target.closest('[data-id]');
      if (!item || !ev.target.dataset.p) return;
      const perms = Object.fromEntries([...item.querySelectorAll('[data-p]')].map((i) => [i.dataset.p, i.checked]));
      const r = await api('/api/mods/update', { method: 'POST', body: { id: item.dataset.id, perms } });
      if (!r.ok) { show(modErr(r.data.error)); loadMods(); return; }
      show(t('mod.saved'), 'ok');
    });
    list.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-remove]');
      if (!b) return;
      const item = b.closest('[data-id]');
      const m = mods.find((x) => x.id === item.dataset.id);
      if (!m || !window.confirm(t('mod.confirmRemove', { name: m.name }))) return;
      const r = await api('/api/mods/remove', { method: 'POST', body: { id: m.id } });
      if (!r.ok) { show(modErr(r.data.error)); return; }
      show(t('mod.removed', { name: m.name }), 'ok');
      loadMods();
    });
    loadMods();
  }
  loadChannels();
}

function modErr(code) {
  const k = `mod.err.${code}`;
  const s = t(k);
  return s === k ? errorText(code || 'offline') : s;
}
