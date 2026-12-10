// Página inicial: caixa "Comece agora", atalhos para as seções e notas de atualização.
import { t } from '../i18n.js';
import { loadMe, startOAuth } from '../session.js';
import { esc, errorText } from '../util.js';
import { SECTIONS } from '../sections.js';
import { SECTION, LOGO } from '../icons.js';
import { renderUpdates } from '../updates.js';

export async function initHomePage(root) {
  // atalhos (quadrados girados, como nas wikis)
  const nav = root.querySelector('#home-quick-nav');
  const items = [{ page: 'painel', nav: 'nav.dashboard' }, ...SECTIONS];
  nav.innerHTML = items.map((s) => `
    <a class="home-nav-square" href="#${s.page}">
      <span class="home-nav-box">${SECTION[s.page] || ''}</span>
      <span class="home-nav-text">${esc(t(s.nav))}</span>
      ${s.phase && !s.ready ? `<span class="soon-badge">${esc(t('nav.soon'))}</span>` : ''}
    </a>`).join('');

  renderUpdates(root.querySelector('#home-updates-list'));

  // caixa "Comece agora"
  const box = root.querySelector('#home-start');
  const actions = box.querySelector('[data-actions]');
  const error = box.querySelector('[data-error]');
  const { me } = await loadMe();
  if (me) {
    box.querySelector('h2').textContent = t('home.hello', { name: me.name });
    actions.innerHTML = `<a class="gb-btn primary block" href="#painel">${esc(t('home.openDash'))}</a>`;
    return;
  }
  actions.innerHTML = `
    <div class="auth-card">
      <button type="button" class="gb-btn tw block" data-login="twitch">${LOGO.twitch}<span>${esc(t('home.loginTwitch'))}</span></button>
      <button type="button" class="gb-btn yt block" data-login="youtube">${LOGO.youtube}<span>${esc(t('home.loginYoutube'))}</span></button>
    </div>`;
  actions.querySelectorAll('[data-login]').forEach((btn) => btn.addEventListener('click', async () => {
    error.textContent = '';
    btn.disabled = true;
    const r = await startOAuth(btn.dataset.login, 'login');
    if (r.error) {
      error.textContent = errorText(r.error, btn.dataset.login);
      btn.disabled = false;
    }
  }));
}
