// Notas de atualização do site: assets/data/updates.json (pt/en), mais nova primeiro.
// Mesmo formato das wikis: { version, date, pt: { added: [], changed: [], fixed: [] }, en: {...} }
import { t, getLang, locale } from './i18n.js';
import { esc } from './util.js';
import { withVersion } from './site-version.js';

export async function renderUpdates(list) {
  if (!list) return;
  try {
    const r = await fetch(withVersion('assets/data/updates.json'), { cache: 'no-cache' }); // 0.10.3: com a versão
    // versões ainda sem nenhuma novidade (a próxima, recém-aberta) não aparecem
    const updates = (await r.json()).filter((u) => {
      const n = u.pt || u.en || {};
      return Object.values(n).some((l) => Array.isArray(l) && l.length);
    });
    if (!updates.length) {
      list.innerHTML = `<article class="panel home-update-card"><h3>${esc(t('home.notesNone'))}</h3></article>`;
      return;
    }
    // estilo de changelog: "[0.1.0] - 09/12/26" e seções Adicionado / Modificado / Corrigido
    const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: '2-digit' });
    const version = (u) => {
      const notes = u[getLang()] || u.pt || {};
      return `
        <div class="home-update-version">
          <strong class="home-update-head">[${esc(u.version)}]${u.date ? ` - ${esc(shortDate(u.date))}` : ''}</strong>
          ${['added', 'changed', 'fixed'].filter((k) => (notes[k] || []).length).map((k) => `
            <h4 class="home-update-kind">${esc(t(`home.notes.${k}`))}</h4>
            <ul>${notes[k].map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`).join('')}
        </div>`;
    };
    // só a versão mais nova à vista; as anteriores ficam em "Mostrar mais"
    const older = updates.slice(1);
    list.innerHTML = `
      <article class="panel home-update-card">
        <h3>${esc(t('home.notesTitle'))}</h3>
        ${version(updates[0])}
        ${older.length ? `<details class="home-update-more">
          <summary><span class="more-on">${esc(t('home.notesMore'))}</span><span class="more-off">${esc(t('home.notesLess'))}</span></summary>
          <div>${older.map(version).join('')}</div>
        </details>` : ''}
      </article>`;
  } catch (e) {
    console.warn('notas', e);
    list.innerHTML = `<article class="panel home-update-card"><h3>${esc(t('home.notesError'))}</h3></article>`;
  }
}
