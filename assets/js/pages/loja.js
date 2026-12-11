// Página Loja (0.8.0): itens da loja de pontos (imagem, preço, estoque, limites, esperas, fila e alerta),
// fila de resgates para aprovar ou recusar (recusar devolve os pontos), histórico e o link da vitrine pública.
// Os itens ficam na parte "points" das configurações (a mesma da página Pontos); estoque e fila no servidor (shop.js).
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { STORE_ITEM_SPEC, MAX_STORE, cleanBySpec } from '../widgets/settings.js';
import { safeImageUrl } from '../widgets/schema.js';
import { wireMediaButtons } from './media-picker.js';
import { requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime, randomId } from './live-common.js';

// ordem dos campos no cartão do item
const ITEM_KEYS = {
  main: ['enabled', 'name', 'description', 'image', 'cost'],
  limits: ['stock', 'perUser', 'cooldown', 'userCooldown'],
  what: ['action', 'sound', 'text', 'approval', 'needText'],
};
const TEMPLATES = ['hydrate', 'song', 'sound', 'vip'];

export async function initStorePage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'shop.title', 'shop.needLogin', () => initStorePage(root));
  if (!me) return;
  const settings = await loadSettings();
  box.innerHTML = headHtml('shop.title', 'shop.lead');
  const show = noticer(box);
  if (settings.error) { show(errorText(settings.error)); return; }
  const points = settings.points;
  let shop = { items: [], queue: [], recent: [] };
  let publicUrl = '';
  let openId = '';

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('shop.items'))} <span class="auth-small" data-count></span></h2>
            <div class="lv-row"><span class="ed-save" data-save-state></span>
              <button type="button" class="gb-btn small primary" data-add>+ ${esc(t('pt.addItem'))}</button></div>
          </div>
          <p class="auth-small">${esc(t('shop.itemsHint', { u: points.name }))}</p>
          <p class="auth-small">${esc(t('shop.templates'))} ${TEMPLATES.map((k) => `<button type="button" class="lv-link" data-tpl="${k}">${esc(t(`shop.tpl.${k}`))}</button>`).join(' · ')}</p>
          <div data-items></div>
        </div>
      </div>
      <div class="lv-col">
        <div class="panel">
          <div class="lv-row lv-between"><h2>${esc(t('shop.queue'))} <span class="tag" data-qcount>0</span></h2></div>
          <p class="auth-small">${esc(t('shop.queueHint'))}</p>
          <div data-queue></div>
        </div>
        <div class="panel">
          <h2>${esc(t('shop.public'))}</h2>
          <p class="auth-small">${esc(t('shop.publicHint'))}</p>
          <div class="lv-row">
            <label class="ed-field cmd-test-text"><span class="sr-only">${esc(t('shop.public'))}</span><input type="text" readonly data-public spellcheck="false"></label>
            <button type="button" class="gb-btn small primary" data-copy>${esc(t('ed.copyUrl'))}</button>
            <a class="gb-btn small" data-open target="_blank" rel="noopener">${esc(t('ed.open'))}</a>
          </div>
        </div>
        <div class="panel">
          <div class="lv-row lv-between"><h2>${esc(t('shop.recent'))}</h2><button type="button" class="gb-btn small" data-clear-log>${esc(t('shop.clearLog'))}</button></div>
          <div data-recent></div>
        </div>
        <div class="panel">
          <h2>${esc(t('shop.test'))}</h2>
          <p class="auth-small">${esc(t('shop.testHint'))}</p>
          <a class="gb-btn small" href="#simulador">${esc(t('nav.simulator'))}</a>
          <a class="gb-btn small" href="#alertas">${esc(t('shop.alertLook'))}</a>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('points', () => points, $('[data-save-state]'), show);
  wireMediaButtons($('[data-items]').parentElement, show); // "Enviar do computador" / "Meus arquivos" na imagem e no som
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const stockOf = (id) => shop.items.find((x) => x.id === id) || { sold: 0, left: null };

  function badges(it) {
    const out = [];
    const st = stockOf(it.id);
    if (!it.enabled) out.push(`<span class="tag">${esc(t('pt.off'))}</span>`);
    if (it.stock > 0) out.push(`<span class="tag ${st.left === 0 ? 'gw-bad' : ''}">${esc(st.left === 0 ? t('shop.soldOut') : t('shop.left', { n: st.left ?? it.stock }))}</span>`);
    if (it.approval) out.push(`<span class="tag">${esc(t('shop.needsApproval'))}</span>`);
    if (it.perUser > 0) out.push(`<span class="tag">${esc(t('shop.perUserTag', { n: it.perUser }))}</span>`);
    return out.join(' ');
  }

  function summary(it, i) {
    const img = safeImageUrl(it.image);
    return `${img ? `<img class="shop-thumb" src="${esc(img)}" alt="" referrerpolicy="no-referrer">` : '<span class="shop-thumb shop-noimg" aria-hidden="true">?</span>'}
      <span class="shop-sum"><code>${i + 1}</code> <strong>${esc(it.name)}</strong> · ${esc(fmt(it.cost))} ${esc(points.name)} ${badges(it)}</span>`;
  }

  function renderItems() {
    $('[data-count]').textContent = `(${points.store.length}/${MAX_STORE})`;
    $('[data-add]').disabled = points.store.length >= MAX_STORE;
    $('[data-items]').innerHTML = points.store.length ? points.store.map((it, i) => {
      const st = stockOf(it.id);
      return `
      <details class="lv-item shop-item" data-item="${i}" ${it.id === openId ? 'open' : ''}>
        <summary>${summary(it, i)}</summary>
        <h3 class="shop-sub">${esc(t('shop.sec.main'))}</h3>
        ${formHtml('pt.i', STORE_ITEM_SPEC, it, ITEM_KEYS.main)}
        <h3 class="shop-sub">${esc(t('shop.sec.limits'))}</h3>
        ${formHtml('pt.i', STORE_ITEM_SPEC, it, ITEM_KEYS.limits)}
        <p class="auth-small">${esc(t('shop.sold', { n: st.sold }))} <button type="button" class="lv-link" data-restock="${esc(it.id)}">${esc(t('shop.restock'))}</button></p>
        <h3 class="shop-sub">${esc(t('shop.sec.what'))}</h3>
        ${formHtml('pt.i', STORE_ITEM_SPEC, it, ITEM_KEYS.what)}
        <p class="auth-small">${esc(t('shop.textHint'))}</p>
        <div class="lv-row">
          <button type="button" class="gb-btn small" data-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>▲</button>
          <button type="button" class="gb-btn small" data-move="${i}" data-dir="1" ${i === points.store.length - 1 ? 'disabled' : ''}>▼</button>
          <button type="button" class="gb-btn small danger" data-del="${i}">${esc(t('ed.remove'))}</button>
        </div>
      </details>`;
    }).join('') : `<p>${esc(t('pt.storeEmpty'))}</p>`;
  }

  function refreshSummaries() {
    box.querySelectorAll('[data-item]').forEach((row) => {
      const i = Number(row.dataset.item);
      const it = points.store[i];
      if (it) row.querySelector('summary').innerHTML = summary(it, i);
    });
  }

  const who = (r) => `<span class="lv-plat ${r.p === 'youtube' ? 'youtube' : 'twitch'}">${LOGO[r.p === 'youtube' ? 'youtube' : 'twitch']}</span> <strong>${esc(r.n)}</strong>`;

  function renderQueue() {
    $('[data-qcount]').textContent = String(shop.queue.length);
    $('[data-queue]').innerHTML = shop.queue.length ? `<ul class="shop-queue">${shop.queue.map((r) => `
      <li data-rid="${esc(r.id)}">
        <div>${who(r)} · ${esc(r.item)} · ${esc(fmt(r.cost))} ${esc(points.name)}${r.sim ? ` <span class="tag">${esc(t('shop.simTag'))}</span>` : ''}</div>
        ${r.text ? `<div class="shop-text">“${esc(r.text)}”</div>` : ''}
        <div class="auth-small">${esc(new Date(r.at).toLocaleTimeString())}</div>
        <div class="lv-row">
          <button type="button" class="gb-btn small primary" data-decide="1">${esc(t('shop.approve'))}</button>
          <button type="button" class="gb-btn small danger" data-decide="0">${esc(t('shop.refuse'))}</button>
        </div>
      </li>`).join('')}</ul>` : `<p>${esc(t('shop.queueEmpty'))}</p>`;
    $('[data-recent]').innerHTML = shop.recent.length ? `<ul class="lv-cmds">${shop.recent.map((r) => `
      <li>${who(r)} · ${esc(r.item)}${r.text ? ` · “${esc(r.text)}”` : ''} · <span class="${r.status === 'refused' ? 'gw-bad' : 'gw-ok'}">${esc(t(`shop.st.${r.status}`))}</span>
        <span class="auth-small">${esc(new Date(r.at).toLocaleString())}</span></li>`).join('')}</ul>` : `<p>${esc(t('shop.recentEmpty'))}</p>`;
  }

  // ---------------------------------------------------------------- editar itens
  $('[data-items]').addEventListener('input', (ev) => {
    const row = ev.target.closest('[data-item]');
    if (!row) return;
    const it = points.store[Number(row.dataset.item)];
    if (!readField(ev.target, STORE_ITEM_SPEC, it)) return;
    refreshSummaries();
    saver.schedule();
  });
  $('[data-items]').addEventListener('toggle', (ev) => {
    const row = ev.target.closest && ev.target.closest('[data-item]');
    if (row && row.open) openId = points.store[Number(row.dataset.item)].id;
  }, true);

  function addItem(base) {
    if (points.store.length >= MAX_STORE) return;
    const it = { id: randomId('i'), ...cleanBySpec(STORE_ITEM_SPEC, base) };
    points.store.push(it);
    openId = it.id;
    renderItems();
    saver.schedule();
  }
  $('[data-add]').addEventListener('click', () => addItem({ name: t('pt.newItem') }));

  box.addEventListener('click', async (ev) => {
    const tpl = ev.target.closest('[data-tpl]');
    if (tpl) {
      const k = tpl.dataset.tpl;
      const base = {
        hydrate: { name: t('shop.tpl.hydrate'), description: t('shop.tplDesc.hydrate'), cost: 200, action: 'alert', cooldown: 300 },
        song: { name: t('shop.tpl.song'), description: t('shop.tplDesc.song'), cost: 500, action: 'alert', approval: true, needText: true, userCooldown: 600 },
        sound: { name: t('shop.tpl.sound'), description: t('shop.tplDesc.sound'), cost: 100, action: 'sound', cooldown: 30 },
        vip: { name: t('shop.tpl.vip'), description: t('shop.tplDesc.vip'), cost: 20000, action: 'alert', approval: true, stock: 3, perUser: 1 },
      }[k];
      addItem(base);
      return;
    }
    const del = ev.target.closest('[data-del]');
    if (del) {
      if (!window.confirm(t('shop.confirmDel', { n: points.store[Number(del.dataset.del)].name }))) return;
      points.store.splice(Number(del.dataset.del), 1);
      renderItems();
      saver.schedule();
      return;
    }
    const mv = ev.target.closest('[data-move]');
    if (mv) {
      const i = Number(mv.dataset.move);
      const j = i + Number(mv.dataset.dir);
      if (j < 0 || j >= points.store.length) return;
      [points.store[i], points.store[j]] = [points.store[j], points.store[i]];
      openId = points.store[j].id;
      renderItems();
      saver.schedule();
      return;
    }
    const rs = ev.target.closest('[data-restock]');
    if (rs) {
      if (!window.confirm(t('shop.confirmRestock'))) return;
      const r = await api('/api/shop/action', { method: 'POST', body: { action: 'restock', itemId: rs.dataset.restock } });
      if (!r.ok) show(errorText(r.data.error || 'offline'));
      return;
    }
    const dc = ev.target.closest('[data-decide]');
    if (dc) {
      const id = dc.closest('[data-rid]').dataset.rid;
      dc.disabled = true;
      const r = await api('/api/shop/action', { method: 'POST', body: { action: 'decide', id, approve: dc.dataset.decide === '1' } });
      if (!r.ok) { dc.disabled = false; show(errorText(r.data.error || 'offline')); }
      return;
    }
    if (ev.target.closest('[data-clear-log]')) {
      const r = await api('/api/shop/action', { method: 'POST', body: { action: 'clear-log' } });
      if (!r.ok) show(errorText(r.data.error || 'offline'));
    }
  });

  // ---------------------------------------------------------------- vitrine pública
  $('[data-copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      show(t('ed.copied'), 'ok');
    } catch (e) {
      $('[data-public]').select();
      show(t('ed.copyFail'));
    }
  });

  async function loadShop() {
    const r = await api('/api/shop');
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return; }
    shop = r.data.shop || shop;
    publicUrl = `${location.origin}${location.pathname}#vitrine${r.data.publicUrl || ''}`;
    $('[data-public]').value = publicUrl;
    $('[data-open]').href = publicUrl;
    renderQueue();
    refreshSummaries();
  }

  renderItems();
  await loadShop();
  dashRealtime(box, (m) => {
    if (m.t !== 'shop' || !m.shop) return;
    const before = shop.queue.length;
    shop = m.shop;
    renderQueue();
    refreshSummaries();
    box.querySelectorAll('[data-item]').forEach((row) => {
      const it = points.store[Number(row.dataset.item)];
      const sold = row.querySelector('[data-restock]');
      if (it && sold) sold.parentElement.firstChild.textContent = `${t('shop.sold', { n: stockOf(it.id).sold })} `;
    });
    if (shop.queue.length > before) show(t('shop.newInQueue'), 'ok');
  });
}
