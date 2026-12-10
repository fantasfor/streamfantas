// Caixa "entre para usar" das páginas que precisam de login, com o botão de teste local (só no PC).
import { t } from '../i18n.js';
import { esc } from '../util.js';
import { IS_LOCAL } from '../config.js';
import { devLogin } from '../session.js';

export function needLoginHtml(title, textKey, offline) {
  return `
    <div class="page-head"><h1>${esc(title)}</h1></div>
    <div class="notice ${offline ? 'error' : ''}">${esc(offline ? t('err.offline') : t(textKey))}</div>
    <p class="auth-small"><a class="gb-btn primary" href="#entrar">${esc(t('account.login'))}</a></p>
    ${IS_LOCAL ? devLoginHtml() : ''}`;
}

export function devLoginHtml() {
  return `
    <div class="dev-login">
      <button type="button" class="gb-btn small" data-dev-login>${esc(t('dev.login'))}</button>
      <p class="auth-small">${esc(t('dev.hint'))}</p>
      <p class="notice error" data-dev-error></p>
    </div>`;
}

/** Liga o botão de teste local. onDone() roda depois de entrar. */
export function wireDevLogin(root, onDone) {
  const btn = root.querySelector('[data-dev-login]');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const r = await devLogin();
    if (!r.ok) {
      const box = root.querySelector('[data-dev-error]');
      if (box) box.textContent = r.status === 404 ? 'DEV_LOGIN=1 não está no servidor/.dev.vars.' : t('err.offline');
      btn.disabled = false;
      return;
    }
    onDone();
  });
}
