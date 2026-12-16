// Vitrine pública da loja (0.8.0): #vitrine?c=<código>. Não precisa de login: o streamer copia o link na página Loja
// e manda para os espectadores. Mostra só o que está ligado (nome, imagem, preço, estoque e como resgatar).
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { safeImageUrl } from '../widgets/schema.js';

export async function initStorefrontPage(root, params) {
  const box = root.querySelector('#lv-root');
  const code = params.get('c') || '';
  if (!code) {
    box.innerHTML = `<div class="page-head"><h1>${esc(t('vit.title'))}</h1><p>${esc(t('vit.noCode'))}</p></div>`;
    return;
  }
  const r = await api(`/api/store/public?${new URLSearchParams({ c: code })}`);
  if (!r.ok) {
    box.innerHTML = `<div class="page-head"><h1>${esc(t('vit.title'))}</h1></div><div class="notice error" role="alert">${esc(r.status === 404 ? t('vit.notFound') : errorText(r.data.error || 'offline'))}</div>`;
    return;
  }
  const { channel, items, unit, look } = r.data;
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const secs = (s) => (s >= 3600 ? t('vit.hours', { n: Math.round(s / 360) / 10 }) : s >= 120 ? t('vit.minutes', { n: Math.round(s / 60) }) : t('vit.seconds', { n: s }));
  document.title = `${t('vit.title')} — ${channel}`;
  box.innerHTML = `
    <div class="page-head">
      <h1>${esc(t('vit.titleOf', { c: channel }))}</h1>
      <p>${esc(t('vit.lead', { u: unit }))}</p>
    </div>
    <div class="panel">
      <p>${esc(t('vit.how'))} <code>!resgatar 1</code> · <code>!pontos</code> · <code>!loja</code></p>
    </div>
    ${items.length ? `<div class="vit-grid">${items.map((it) => {
      const img = safeImageUrl(it.image);
      const notes = [];
      if (it.left !== null) notes.push(it.left === 0 ? t('vit.soldOut') : t('vit.left', { n: it.left }));
      if (it.perUser > 0) notes.push(t('vit.perUser', { n: it.perUser }));
      if (it.cooldown > 0) notes.push(t('vit.cooldown', { t: secs(it.cooldown) }));
      if (it.approval) notes.push(t('vit.approval'));
      return `
        <article class="vit-card ${it.left === 0 ? 'is-out' : ''}">
          ${img ? `<img class="vit-img" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="vit-img vit-noimg" aria-hidden="true">★</div>'}
          <div class="vit-body">
            <h2>${esc(it.name)}</h2>
            ${it.description ? `<p>${esc(it.description)}</p>` : ''}
            <p class="vit-price"><strong>${esc(fmt(it.cost))}</strong> ${esc(unit)}</p>
            <p class="vit-cmd"><code>${esc(it.command || `!resgatar ${it.n}`)}${it.needText || it.action === 'tts' ? ` ${esc(t('vit.yourText'))}` : ''}</code></p>
            ${it.action === 'game' || it.action === 'tts' ? `<p class="auth-small">${esc(t(`vit.act.${it.action}`))}</p>` : ''}
            ${notes.length ? `<p class="auth-small">${notes.map(esc).join(' · ')}</p>` : ''}
          </div>
        </article>`;
    }).join('')}</div>` : `<div class="panel"><p>${esc(t('vit.empty'))}</p></div>`}`;
  applyStoreLook(box, look);
}

const hexRgba = (hex, pct) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${Math.max(0, Math.min(100, Number(pct) || 0)) / 100})` : '';
};

/**
 * 0.10.1: visual da vitrine escolhido na página Loja (cores, fonte e imagem de fundo).
 * Também usado pela prévia da página Loja. look = null volta às cores do site.
 */
export function applyStoreLook(box, look) {
  box.classList.toggle('vit-custom', Boolean(look));
  const vars = ['--vit-bg', '--vit-card', '--vit-text', '--vit-accent', '--vit-font', '--vit-img', '--vit-img-op'];
  if (!look) { vars.forEach((v) => box.style.removeProperty(v)); box.style.webkitTextStroke = ''; box.style.paintOrder = ''; return; }
  const img = safeImageUrl(look.vitBgImage || '');
  box.style.setProperty('--vit-bg', look.vitBgColor || '#120e1a');
  box.style.setProperty('--vit-card', hexRgba(look.vitCardColor, look.vitCardOpacity ?? 90) || '#1d1728');
  box.style.setProperty('--vit-text', look.vitTextColor || '#f3eefc');
  box.style.setProperty('--vit-accent', look.vitAccentColor || '#a970ff');
  box.style.setProperty('--vit-font', `'${look.vitFont || 'Inter'}', sans-serif`);
  box.style.setProperty('--vit-img', img ? `url("${img}")` : 'none');
  box.style.setProperty('--vit-img-op', String((look.vitBgImageOpacity ?? 35) / 100));
  // 0.11.0: borda nas letras
  box.style.webkitTextStroke = look.vitStrokeOn ? `${(Number(look.vitStrokeWidth) || 1) * 2}px ${look.vitStrokeColor || '#000000'}` : '';
  box.style.paintOrder = look.vitStrokeOn ? 'stroke fill' : '';
}
