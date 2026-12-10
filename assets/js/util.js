import { t } from './i18n.js';

/** Escapa texto para colocar em HTML (nunca use innerHTML com texto de usuário sem isto). */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export const PROVIDER_LABEL = { twitch: 'Twitch', youtube: 'YouTube' };

/** Mensagem de erro amigável a partir do código que o servidor devolve. */
export function errorText(code, provider) {
  const key = `err.${code}`;
  const text = t(key, { p: PROVIDER_LABEL[provider] || 'plataforma' });
  return text === key ? t('err.unknown', { code: String(code || '?') }) : text;
}

/** Foto só de endereços https (fotos de perfil da Twitch/Google). */
export function safeImg(url) {
  return /^https:\/\//.test(String(url || '')) ? url : '';
}

/** Avatar: foto ou a inicial do nome. */
export function avatarHtml(me, cls = '') {
  const src = safeImg(me && me.avatar);
  if (src) return `<img class="${cls}" src="${esc(src)}" alt="" referrerpolicy="no-referrer">`;
  const letter = ((me && me.name) || '?').trim().charAt(0).toUpperCase() || '?';
  return `<span class="account-avatar ${cls}" aria-hidden="true">${esc(letter)}</span>`;
}
