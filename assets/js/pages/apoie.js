// 0.5.1: Apoie o site (mesmo padrão da Soulmask Fantasfor Wiki).
//  - Doação pelo Mercado Pago: o servidor da loja (GDMbot) cria o pagamento em /api/createDonation e devolve o link.
//  - Mural de apoiadores: coleção pública "supporters" do Firestore do GDMbot, lida pela API REST
//    (o StreamFantas não carrega o SDK do Firebase). Quem está marcado como hidden não aparece.
import { t } from '../i18n.js';
import { esc } from '../util.js';

const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/gdmbot-141e7/databases/(default)/documents:runQuery';
const FIRESTORE_KEY = 'AIzaSyDaUlPpU9DZxLqxIINrvsUeWNdv8J-FmkU'; // chave pública do app web (a mesma das wikis)

/** Apoiadores mais recentes: [{ name, message }]. */
export async function loadSupporters(limit = 60) {
  const r = await fetch(`${FIRESTORE}?key=${FIRESTORE_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'supporters' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit,
    } }),
  });
  if (!r.ok) throw new Error(`mural ${r.status}`);
  const rows = await r.json();
  return (Array.isArray(rows) ? rows : [])
    .map((x) => (x.document && x.document.fields) || null)
    .filter((f) => f && !(f.hidden && f.hidden.booleanValue === true))
    .map((f) => ({ name: (f.name && f.name.stringValue) || '', message: (f.message && f.message.stringValue) || '' }));
}

export async function initSupportPage(root, params) {
  let config = {};
  try { config = JSON.parse(root.querySelector('#supportConfig').textContent); } catch (e) { /* usa o padrão */ }
  const amounts = Array.isArray(config.amounts) && config.amounts.length ? config.amounts : [5, 10, 20, 50];
  const form = root.querySelector('#support-form');
  const amountsEl = root.querySelector('#support-amounts');
  const custom = root.querySelector('#support-custom');
  const nameEl = root.querySelector('#support-name');
  const msgEl = root.querySelector('#support-msg');
  const showEl = root.querySelector('#support-show');
  const submit = root.querySelector('#support-submit');
  const message = root.querySelector('#support-message');
  const list = root.querySelector('#support-list');
  let amount = amounts[1] || amounts[0];

  const say = (text, kind = 'info') => {
    message.hidden = !text;
    message.textContent = text || '';
    message.className = `notice ${kind}`;
    message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  };
  const status = params && params.get('apoio');
  if (status === 'aprovado') say(t('support.thanks'), 'ok');
  if (status === 'pendente') say(t('support.pending'), 'info');
  if (status === 'recusado') say(t('support.refused'), 'error');

  function renderAmounts() {
    amountsEl.innerHTML = amounts.map((v) => `
      <button type="button" class="gb-btn small support-amount" role="radio" data-amount="${esc(v)}" aria-checked="${!custom.value && v === amount}">R$ ${esc(v)}</button>`).join('');
  }
  amountsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-amount]');
    if (!b) return;
    amount = Number(b.dataset.amount);
    custom.value = '';
    renderAmounts();
  });
  custom.addEventListener('input', renderAmounts);
  renderAmounts();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = custom.value ? Number(custom.value) : amount;
    if (!(value >= 2 && value <= 1000)) { say(t('support.range'), 'error'); return; }
    submit.disabled = true;
    submit.textContent = t('support.opening');
    try {
      const r = await fetch(`${String(config.apiBase).replace(/\/$/, '')}/createDonation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: value, name: nameEl.value, message: msgEl.value, show: showEl.checked, site: 'streamfantas' }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.url || !/^https:\/\//.test(data.url)) throw new Error(t('support.error'));
      window.location.href = data.url;
    } catch (err) {
      say(t('support.error'), 'error');
      submit.disabled = false;
      submit.textContent = t('support.button');
    }
  });

  try {
    const rows = await loadSupporters();
    list.innerHTML = rows.length ? rows.map((s) => `
      <li><strong>${esc(s.name || t('support.anon'))}</strong>${s.message ? `<span>“${esc(s.message)}”</span>` : ''}</li>`).join('')
      : `<li>${esc(t('support.first'))}</li>`;
  } catch (e) {
    list.innerHTML = `<li>${esc(t('support.first'))}</li>`;
  }
}
