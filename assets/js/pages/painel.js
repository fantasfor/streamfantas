// Painel: perfil, contas vinculadas (vincular/desvincular), recursos futuros, sair e excluir conta.
import { t, locale } from '../i18n.js';
import { loadMe, startOAuth, unlink, logout, deleteAccount } from '../session.js';
import { esc, errorText, avatarHtml, PROVIDER_LABEL } from '../util.js';
import { LOGO } from '../icons.js';
import { SECTIONS } from '../sections.js';
import { needLoginHtml, wireDevLogin } from './need-login.js';

function accountCard(provider, acc) {
  const cls = provider === 'twitch' ? 'tw' : 'yt';
  let info;
  if (acc) {
    const sub = provider === 'twitch'
      ? `twitch.tv/${acc.login}`
      : (acc.channelId ? t('dash.channel', { c: acc.login || acc.channelId }) : t('dash.noChannel'));
    info = `<strong>${esc(acc.name)}</strong><span>${esc(sub)}</span>`;
  } else {
    info = `<strong>${esc(PROVIDER_LABEL[provider])}</strong><span>${esc(t('dash.notLinked'))}</span>`;
  }
  const action = acc
    ? `<button type="button" class="gb-btn small" data-unlink="${provider}">${esc(t('dash.unlink'))}</button>`
    : `<button type="button" class="gb-btn small ${cls}" data-link="${provider}">${esc(t('dash.link'))}</button>`;
  return `
    <div class="link-card ${cls}">
      <span class="link-logo">${LOGO[provider]}</span>
      <div class="link-info">${info}</div>
      <div class="link-actions">${acc ? '<span class="tag ok">OK</span>' : ''}${action}</div>
    </div>`;
}

export async function initDashboardPage(root, params) {
  const box = root.querySelector('#dash-root');
  const { me, offline } = await loadMe({ force: true });
  if (!me) {
    box.innerHTML = needLoginHtml(t('dash.title'), 'dash.needLogin', offline);
    wireDevLogin(box, () => initDashboardPage(root, new URLSearchParams()));
    return;
  }

  // aviso que veio da página Entrar (vínculo concluído ou recusado)
  const linked = params.get('vinculado');
  const erro = params.get('erro');
  let notice = '';
  if (linked) notice = `<div class="notice ok" role="status">${esc(t('login.linked', { p: PROVIDER_LABEL[linked] || linked }))}</div>`;
  if (erro) notice = `<div class="notice error" role="alert">${esc(errorText(erro, params.get('p')))}</div>`;
  if (linked || erro) history.replaceState(null, '', '#painel');

  const created = me.createdAt ? new Date(me.createdAt).toLocaleDateString(locale()) : '';
  box.innerHTML = `
    <div class="dash-profile">
      ${avatarHtml(me)}
      <div>
        <h1>${esc(me.name)}</h1>
        <p>${created ? esc(t('dash.since', { date: created })) : ''}</p>
      </div>
    </div>
    <div class="dash-notice" aria-live="polite">${notice}</div>
    <div class="dash-grid">
      <div class="panel">
        <h2>${esc(t('dash.accounts'))}</h2>
        <p>${esc(t('dash.accountsLead'))}</p>
        <div class="dash-accounts">
          ${accountCard('twitch', me.accounts.twitch)}
          ${accountCard('youtube', me.accounts.youtube)}
        </div>
      </div>
      <div class="panel">
        <h2>${esc(t('dash.modules'))}</h2>
        <p>${esc(t('dash.modulesLead'))}</p>
        <div class="dash-modules">
          ${SECTIONS.map((s) => `<a class="dash-module" href="#${s.page}"><span>${esc(t(s.nav))}</span>${s.ready ? '<span class="tag ok">OK</span>' : `<span class="soon-badge">${esc(t('nav.soon'))}</span>`}</a>`).join('')}
        </div>
      </div>
    </div>
    <div class="dash-danger">
      <p><button type="button" class="gb-btn small" data-logout>${esc(t('dash.logout'))}</button></p>
      <details>
        <summary>${esc(t('dash.dangerTitle'))}</summary>
        <div class="notice error">${esc(t('dash.dangerText'))}</div>
        <label>${esc(t('dash.dangerType'))}<br><input type="text" autocomplete="off" spellcheck="false" data-confirm></label><br>
        <button type="button" class="gb-btn danger" data-delete disabled>${esc(t('dash.dangerBtn'))}</button>
      </details>
    </div>`;

  const noticeBox = box.querySelector('.dash-notice');
  const show = (text, kind = 'error') => {
    noticeBox.innerHTML = `<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${esc(text)}</div>`;
  };

  box.querySelectorAll('[data-link]').forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    const r = await startOAuth(btn.dataset.link, 'link');
    if (r.error) {
      show(errorText(r.error, btn.dataset.link));
      btn.disabled = false;
    }
  }));

  box.querySelectorAll('[data-unlink]').forEach((btn) => btn.addEventListener('click', async () => {
    const p = btn.dataset.unlink;
    if (!window.confirm(t('dash.unlinkConfirm', { p: PROVIDER_LABEL[p] }))) return;
    btn.disabled = true;
    const r = await unlink(p);
    if (!r.ok) {
      show(errorText(r.data.error || 'offline', p));
      btn.disabled = false;
      return;
    }
    await initDashboardPage(root, new URLSearchParams());
    root.querySelector('.dash-notice').innerHTML = `<div class="notice ok" role="status">${esc(t('dash.unlinked', { p: PROVIDER_LABEL[p] }))}</div>`;
  }));

  box.querySelector('[data-logout]').addEventListener('click', async () => {
    await logout();
    location.hash = '#home';
  });

  const confirmInput = box.querySelector('[data-confirm]');
  const del = box.querySelector('[data-delete]');
  confirmInput.addEventListener('input', () => { del.disabled = confirmInput.value.trim() !== 'EXCLUIR'; });
  del.addEventListener('click', async () => {
    del.disabled = true;
    const r = await deleteAccount();
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      del.disabled = false;
      return;
    }
    location.hash = '#home';
  });
}
