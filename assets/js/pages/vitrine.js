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
  const { channel, items, unit } = r.data;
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
}
