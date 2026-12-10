// Página "em breve" das seções futuras: título, descrição e o que vai ter (textos em i18n.js, soon.*).
import { t } from '../i18n.js';
import { esc } from '../util.js';
import { SOON } from '../sections.js';
import { SECTION } from '../icons.js';

export function initSoonPage(root, params, page) {
  root.querySelector('[data-icon]').innerHTML = SECTION[page] || '';
  root.querySelector('[data-title]').textContent = t(`soon.${page}.title`);
  root.querySelector('[data-lead]').textContent = t(`soon.${page}.lead`);
  const bullets = [1, 2, 3, 4].map((n) => `soon.${page}.b${n}`).filter((k) => t(k) !== k);
  root.querySelector('[data-list]').innerHTML = bullets.map((k) => `<li>${esc(t(k))}</li>`).join('');
  root.querySelector('[data-phase]').textContent = t('soon.phase', { n: SOON[page] });
}
