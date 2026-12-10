// Página Entrar: botões de login e a volta do servidor (#entrar?codigo=... ou #entrar?erro=...).
import { t } from '../i18n.js';
import { startOAuth, finishOAuth, loadMe } from '../session.js';
import { errorText, PROVIDER_LABEL } from '../util.js';
import { LOGO } from '../icons.js';
import { IS_LOCAL } from '../config.js';
import { devLoginHtml, wireDevLogin } from './need-login.js';

export async function initLoginPage(root, params) {
  const card = root.querySelector('#login-card');
  const status = card.querySelector('[data-status]');
  const error = card.querySelector('[data-error]');
  const buttons = [...card.querySelectorAll('[data-login]')];
  buttons.forEach((b) => b.insertAdjacentHTML('afterbegin', LOGO[b.dataset.login]));

  const code = params.get('codigo');
  const erro = params.get('erro');
  const provider = params.get('p') || '';
  // tira o código do endereço na hora (não fica no histórico nem é reenviado ao recarregar)
  if (code || erro) history.replaceState(null, '', '#entrar');

  if (erro) error.textContent = errorText(erro, provider);

  if (code) {
    buttons.forEach((b) => { b.disabled = true; });
    status.textContent = t('login.working');
    const r = await finishOAuth(code);
    status.textContent = '';
    buttons.forEach((b) => { b.disabled = false; });
    if (r.ok && r.mode === 'link') {
      location.hash = `#${r.back || 'painel'}?vinculado=${encodeURIComponent(r.provider)}`;
      return;
    }
    if (r.ok) {
      location.hash = '#painel';
      return;
    }
    error.textContent = errorText(r.error, r.provider || provider);
    // vínculo que falhou: volta ao painel mostrando o motivo
    if (r.provider && (await loadMe()).me) {
      location.hash = `#${r.back || 'painel'}?erro=${encodeURIComponent(r.error)}&p=${encodeURIComponent(r.provider)}`;
      return;
    }
  } else if (!erro && (await loadMe()).me) {
    location.hash = '#painel';
    return;
  }

  if (IS_LOCAL) {
    card.insertAdjacentHTML('beforeend', devLoginHtml());
    wireDevLogin(card, () => { location.hash = '#painel'; });
  }

  buttons.forEach((btn) => btn.addEventListener('click', async () => {
    error.textContent = '';
    buttons.forEach((b) => { b.disabled = true; });
    status.textContent = t('login.redirecting', { p: PROVIDER_LABEL[btn.dataset.login] });
    const r = await startOAuth(btn.dataset.login, 'login');
    if (r.error) {
      status.textContent = '';
      error.textContent = errorText(r.error, btn.dataset.login);
      buttons.forEach((b) => { b.disabled = false; });
    }
  }));
}
