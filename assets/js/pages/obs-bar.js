// 0.10.0: barra "URL para o OBS" no topo das páginas que têm algo para pôr no OBS.
// Mostra os overlays da conta que têm o widget da página; a chave secreta fica escondida até clicar em "Mostrar".
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';

const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13"/><path d="M8 21h8M12 17v4"/></svg>';

function overlayUrl(o) {
  const base = location.pathname.replace(/[^/]*$/, '');
  return `${location.origin}${base}overlay.html#${o.id}.${o.key}`;
}
const masked = (url) => url.replace(/(#[^.]+\.).+$/, (m, a) => `${a}${'•'.repeat(16)}`);

/**
 * Coloca a barra logo depois do cabeçalho (e das abas) da página.
 * types: tipos de widget que contam; template/name: overlay criado pelo botão "Criar overlay".
 */
export function mountObsBar(box, { types, template, name, show }) {
  const bar = document.createElement('div');
  bar.className = 'obs-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', t('obs.url'));
  const after = box.querySelector('.page-tabs') || box.querySelector('.page-head');
  if (after) after.after(bar); else box.prepend(bar);

  let list = [];
  let current = null; // overlay com a chave
  let reveal = false;

  function paint() {
    const label = `<span class="obs-bar-label">${ICON}${esc(t('obs.url'))}</span>`;
    if (!list.length) {
      bar.innerHTML = `${label}<span class="obs-bar-empty">${esc(t('obs.none'))}</span>
        <button type="button" class="gb-btn small primary" data-obs-create>+ ${esc(t('obs.create'))}</button>`;
      return;
    }
    const url = current ? overlayUrl(current) : '';
    bar.innerHTML = `${label}
      ${list.length > 1 ? `<label class="sr-only" for="obs-pick">${esc(t('obs.pick'))}</label>
        <select id="obs-pick" data-obs-pick>${list.map((o) => `<option value="${esc(o.id)}"${current && o.id === current.id ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`
        : `<strong>${esc(list[0].name)}</strong>`}
      <input type="text" class="obs-bar-url" readonly spellcheck="false" data-obs-url aria-label="${esc(t('ed.urlLabel'))}" value="${esc(reveal ? url : masked(url))}">
      <button type="button" class="gb-btn small" data-obs-reveal aria-pressed="${reveal}">${esc(reveal ? t('ed.hide') : t('ed.show'))}</button>
      <button type="button" class="gb-btn small primary" data-obs-copy>${esc(t('obs.copy'))}</button>
      <a class="gb-btn small" data-obs-open href="#editor?id=${esc(current ? current.id : '')}">${esc(t('obs.open'))}</a>
      <span class="tip"><button type="button" class="tip-btn" aria-label="${esc(t('tip.open', { t: t('obs.url') }))}" aria-expanded="false" aria-controls="tip-obs">?</button><span class="tip-pop" id="tip-obs" role="note" hidden><p>${esc(t('obs.urlHint'))}</p></span></span>`;
  }

  async function pick(id) {
    const r = await api(`/api/overlays/${encodeURIComponent(id)}`);
    if (r.ok) current = r.data.overlay;
    paint();
  }

  async function load(preferId) {
    const r = await api('/api/overlays');
    if (!r.ok) { bar.innerHTML = `<span class="obs-bar-empty">${esc(errorText(r.data.error || 'offline'))}</span>`; return; }
    list = r.data.overlays.filter((o) => (o.types || []).some((x) => types.includes(x)));
    current = null;
    if (!list.length) { paint(); return; }
    await pick(preferId && list.some((o) => o.id === preferId) ? preferId : list[0].id);
  }

  bar.addEventListener('change', (ev) => { if (ev.target.matches('[data-obs-pick]')) pick(ev.target.value); });
  bar.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-obs-reveal')) { reveal = !reveal; paint(); bar.querySelector('[data-obs-reveal]').focus(); }
    if (b.hasAttribute('data-obs-copy') && current) {
      try { await navigator.clipboard.writeText(overlayUrl(current)); b.textContent = t('obs.copied'); show(t('ed.copied'), 'ok'); }
      catch (e) { window.prompt(t('ed.urlLabel'), overlayUrl(current)); }
      setTimeout(() => { if (b.isConnected) b.textContent = t('obs.copy'); }, 2000);
    }
    if (b.hasAttribute('data-obs-create')) {
      b.disabled = true;
      const r = await api('/api/overlays', { method: 'POST', body: { template, name } });
      b.disabled = false;
      if (!r.ok) { show(errorText(r.data.error || 'offline')); return; }
      await load(r.data.overlay.id);
    }
  });
  load();
  return { reload: load };
}
