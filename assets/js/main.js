// StreamFantas: roteador por # (igual às wikis), barra lateral, idioma, conta e notas de atualização.
// As páginas ficam em pages/*.html e o código de cada uma em assets/js/pages/*.js (baixado só ao abrir).
import { t, getLang, setLang, applyI18n } from './i18n.js';
import { loadMe, logout, getChannel, setChannel } from './session.js';
import { esc, avatarHtml } from './util.js';
import { SOON, modCanOpen } from './sections.js';
import { SECTION } from './icons.js';
import { setupTips } from './tips.js';
import { runPageCleanup } from './page-life.js';
import { withVersion } from './site-version.js';
import { loadVoiceInfo } from './tts.js';
import { setupPiperUi } from './piper-ui.js';
import { initSidebarCollapse } from './sidebar-collapse.js';
import { trackPageView } from './analytics.js';

setupPiperUi(); // 0.10.6: progresso e avisos das vozes locais (Piper)

// 0.10.5: pergunta cedo se as vozes com nome (Azure) estão ligadas, para as listas de voz já saírem certas
loadVoiceInfo();

const lazy = (file, fn) => (root, params, page) => import(withVersion(`./pages/${file}.js`)).then((m) => m[fn](root, params, page));
const PAGE_INIT = {
  home: lazy('home', 'initHomePage'),
  entrar: lazy('entrar', 'initLoginPage'),
  painel: lazy('painel', 'initDashboardPage'),
  multichat: lazy('multichat', 'initMultichatPage'),
  editor: lazy('editor', 'initEditorPage'),
  alertas: lazy('alertas', 'initAlertsPage'),
  metas: lazy('metas', 'initGoalsPage'),
  pontos: lazy('pontos', 'initPointsPage'),
  tts: lazy('tts', 'initTtsPage'), // 0.10.0
  comandos: lazy('comandos', 'initCommandsPage'),
  // 0.8.0
  simulador: lazy('simulador', 'initSimulatorPage'),
  enquete: lazy('enquete', 'initPollPage'),
  loja: lazy('loja', 'initStorePage'),
  ranking: lazy('ranking', 'initRankingPage'), // 0.11.1
  vitrine: lazy('vitrine', 'initStorefrontPage'),
  moderacao: lazy('moderacao', 'initModerationPage'),
  moderadores: lazy('moderadores', 'initModsPage'), // 0.11.2
  apoie: lazy('apoie', 'initSupportPage'), // 0.5.1
  reportar: lazy('reportar', 'initReportPage'), // 0.5.3: no lugar do Google Form
  // 0.10.0: "Sorteio" e "Sorteio com minigame" viraram uma aba só, com duas abas internas (#sorteio?aba=jogos)
  sorteio: (root, params, page) => (params.get('aba') === 'jogos'
    ? lazy('minigames', 'initMinigamesPage')(root, params, page)
    : lazy('sorteio', 'initGiveawayPage')(root, params, page)),
};
/** Endereços antigos que agora abrem outra página. */
const MOVED = { minigames: '#sorteio?aba=jogos' };
const initSoonPage = lazy('em-breve', 'initSoonPage');

async function fetchHTML(path) {
  // 0.10.3: com a versão do site no endereço (o menu e as páginas novas chegam junto com a versão nova)
  const r = await fetch(withVersion(path), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`fetch ${path} ${r.status}`);
  return r.text();
}

function currentPageName() {
  return (location.hash || '#home').replace('#', '').split('?')[0] || 'home';
}

function hashParams() {
  return new URLSearchParams(location.hash.split('?')[1] || '');
}

// ------------------------------------------------------------------ barra lateral
function decorateSidebar() {
  document.querySelectorAll('#site-sidebar a.nav-link[data-page]').forEach((a) => {
    if (SOON[a.dataset.page]) a.classList.add('is-soon');
    // 0.10.0: ícone de cada aba (decorativo; o nome continua escrito ao lado)
    const icon = SECTION[a.dataset.page];
    if (icon && !a.querySelector('.nav-icon')) a.insertAdjacentHTML('afterbegin', icon.replace('class="home-nav-icon"', 'class="nav-icon"'));
  });
}

/**
 * 0.11.2: no canal de outra pessoa (como moderador) o menu mostra só as páginas das permissões dadas.
 * É só aparência: o servidor recusa (403) qualquer coisa fora das permissões.
 */
function applyModNav() {
  const ch = getChannel();
  document.body.classList.toggle('as-mod', Boolean(ch));
  document.querySelectorAll('#site-sidebar a.nav-link[data-page]').forEach((a) => {
    const li = a.closest('li');
    if (li) li.hidden = Boolean(ch) && !modCanOpen(a.dataset.page, ch.perms);
  });
  document.querySelectorAll('#site-sidebar .nav-list').forEach((ul) => {
    const any = [...ul.children].some((li) => !li.hidden);
    ul.hidden = !any;
    const head = ul.previousElementSibling;
    if (head && head.classList.contains('nav-section')) head.hidden = !any;
  });
}

function modBlockedHtml(ch) {
  return `<section class="live-page"><div class="page-head"><h1>${esc(t('mod.blockedTitle'))}</h1>
    <p data-state>${esc(t('mod.blocked', { name: ch.name }))}</p></div>
    <p class="lv-row"><a class="gb-btn" href="#moderadores">${esc(t('mod.backToList'))}</a>
    <button type="button" class="gb-btn" data-leave-mod>${esc(t('mod.leave'))}</button></p></section>`;
}

function renderFooter() {
  const skip = document.querySelector('.skip-link');
  if (skip) {
    skip.textContent = t('site.skip');
    // 0.9.0: o link não pode trocar o endereço (#main-content viraria uma "página" e voltaria para o início)
    if (!skip.dataset.wired) {
      skip.dataset.wired = '1';
      skip.addEventListener('click', (ev) => {
        ev.preventDefault();
        const h = document.querySelector('#page-content h1');
        const target = h || document.querySelector('#main-content');
        if (h) h.setAttribute('tabindex', '-1');
        target.focus();
        target.scrollIntoView({ block: 'start' });
      });
    }
  }
  const f = document.querySelector('#site-footer');
  if (!f) return;
  f.innerHTML = `
    <p class="site-footer-main">${esc(t('footer.copyright', { year: new Date().getFullYear() }))}</p>
    <p>${esc(t('footer.rights'))} <a href="#privacidade">${esc(t('nav.privacy'))}</a></p>`;
}

function setupLangSwitch() {
  const update = () => document.querySelectorAll('.lang-switch-btn').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()));
  });
  document.querySelectorAll('.lang-switch-btn').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));
  update();
  window.addEventListener('langchange', () => {
    update();
    applyI18n(document.querySelector('#site-sidebar'));
    renderFooter();
    renderAccount();
    updateDocumentTitle();
    loadPageFromHash({ keepScroll: true });
  });
}

function setupMobileMenu() {
  const btn = document.querySelector('.sidebar-menu-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const open = document.body.classList.toggle('sidebar-open');
    btn.setAttribute('aria-expanded', String(open));
  });
  // Esc fecha o menu no celular
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('sidebar-open')) {
      document.body.classList.remove('sidebar-open');
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  });
}

// caixa da conta na barra lateral
let accountToken = 0;
async function renderAccount() {
  const box = document.querySelector('#account-box');
  if (!box) return;
  const token = ++accountToken;
  const { me, offline } = await loadMe();
  if (token !== accountToken) return;
  if (me) {
    box.innerHTML = `
      <div class="account-user">
        ${avatarHtml(me)}
        <a class="account-text" href="#painel">
          <strong>${esc(me.name)}</strong>
          <span class="account-status">${esc(t('account.open'))}</span>
        </a>
        <button type="button" class="account-logout">${esc(t('account.logout'))}</button>
      </div>${getChannel() ? `
      <div class="account-mod" role="status">
        <span>${esc(t('mod.actingAs', { name: getChannel().name }))}</span>
        <button type="button" class="gb-btn small" data-leave-mod>${esc(t('mod.leave'))}</button>
      </div>` : ''}`;
    box.querySelector('.account-logout').addEventListener('click', async () => {
      await logout();
      if (currentPageName() === 'painel') location.hash = '#home';
    });
  } else {
    box.innerHTML = `<a class="account-login" href="#entrar">${esc(t('account.login'))}${offline ? ` <span class="account-status">(${esc(t('account.offline'))})</span>` : ''}</a>`;
  }
}

// ------------------------------------------------------------------ troca de página
function updateDocumentTitle() {
  const page = currentPageName();
  const link = document.querySelector(`a.nav-link[data-page="${page}"] .nav-label`);
  document.title = page !== 'home' && link ? `${link.textContent.trim()} — StreamFantas` : 'StreamFantas';
  trackPageView(page, document.title);
}

async function swapContent(html) {
  const container = document.querySelector('#page-content');
  const oldView = container.querySelector('.view');
  if (oldView) {
    oldView.classList.add('view-exit');
    requestAnimationFrame(() => oldView.classList.add('view-exit-active'));
    await new Promise((res) => {
      const timeout = setTimeout(res, 220);
      oldView.addEventListener('transitionend', () => { clearTimeout(timeout); res(); }, { once: true });
    });
  }
  container.innerHTML = `<div class="view view-enter">${html}</div>`;
  const view = container.querySelector('.view');
  applyI18n(view);
  requestAnimationFrame(() => view.classList.add('view-enter-active'));
  setTimeout(() => view.classList.remove('view-enter', 'view-enter-active'), 260);
  return view;
}

let loadToken = 0;
async function loadPageFromHash(opts = {}) {
  const token = ++loadToken;
  runPageCleanup();
  if (MOVED[currentPageName()]) history.replaceState(null, '', MOVED[currentPageName()]);
  let page = currentPageName();
  const file = SOON[page] ? 'em-breve' : page;
  let view;
  const ch = getChannel(); // 0.11.2: moderador fora das permissões vê um aviso no lugar da página
  if (ch && !modCanOpen(page, ch.perms)) {
    view = await swapContent(modBlockedHtml(ch));
    if (token !== loadToken) return;
    document.querySelectorAll('a.nav-link').forEach((n) => { n.classList.remove('active'); n.removeAttribute('aria-current'); });
    updateDocumentTitle();
    return;
  }
  try {
    view = await swapContent(await fetchHTML(`pages/${file}.html`));
  } catch (e) {
    console.warn('página não encontrada, abrindo a inicial', e);
    page = 'home';
    history.replaceState(null, '', '#home');
    view = await swapContent(await fetchHTML('pages/home.html'));
  }
  if (token !== loadToken) return;
  document.querySelectorAll('a.nav-link').forEach((n) => {
    n.classList.toggle('active', n.dataset.page === page);
    if (n.dataset.page === page) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
  });
  updateDocumentTitle();
  const init = SOON[page] ? initSoonPage : PAGE_INIT[page];
  if (init) {
    try {
      await init(view.firstElementChild || view, hashParams(), page);
    } catch (e) {
      console.error('init', page, e);
    }
  }
  if (!opts.keepScroll) window.scrollTo({ top: 0 });
  // leitor de tela e teclado: ao trocar de página, o foco vai para o título novo (não no primeiro carregamento)
  if (opts.focus) {
    const h = view.querySelector('h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
}

window.addEventListener('hashchange', () => {
  document.body.classList.remove('sidebar-open');
  const toggle = document.querySelector('.sidebar-menu-toggle');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
  loadPageFromHash({ focus: true });
});

// ------------------------------------------------------------------ início
async function init() {
  // 0.5.2: botão de recolher a barra lateral (os ícones do menu já vêm de icons.js)
  initSidebarCollapse({ key: 'sf-sidebar-collapsed', t, useBg: false });
  const sidebar = document.querySelector('#site-sidebar');
  try {
    sidebar.innerHTML = await fetchHTML('components/sidebar.html');
    applyI18n(sidebar);
  } catch (e) {
    console.error('barra lateral', e);
  }
  decorateSidebar();
  setupTips(document.querySelector('#page-content'));
  renderFooter();
  setupLangSwitch();
  setupMobileMenu();
  window.addEventListener('session-change', renderAccount);
  // 0.11.2: entrou/saiu do canal de outra pessoa: ajusta o menu e reabre a página (com o canal certo)
  let lastCh = JSON.stringify(getChannel());
  window.addEventListener('session-change', () => {
    applyModNav();
    const now = JSON.stringify(getChannel());
    if (now !== lastCh) { lastCh = now; loadPageFromHash({ keepScroll: true }); }
  });
  document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-leave-mod]')) setChannel(null);
  });
  applyModNav();
  renderAccount();
  await loadPageFromHash();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
