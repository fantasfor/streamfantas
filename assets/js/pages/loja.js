// Página Loja (0.8.0): itens da loja de pontos (imagem, preço, estoque, limites, esperas, fila e alerta),
// fila de resgates para aprovar ou recusar (recusar devolve os pontos), histórico e o link da vitrine pública.
// Os itens ficam na parte "points" das configurações (a mesma da página Pontos); estoque e fila no servidor (shop.js).
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { STORE_ITEM_SPEC, MAX_STORE, cleanBySpec, cleanCmdWord, POINTS_SPEC, VIT_LOOK_KEYS, storeCommandClash } from '../widgets/settings.js';
import { applyStoreLook } from './vitrine.js';
import { safeImageUrl } from '../widgets/schema.js';
import { wireMediaButtons } from './media-picker.js';
import { historyBar, replaceContents } from '../history-bar.js';
import { requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime, randomId, applyDeps } from './live-common.js';

// ordem dos campos no editor do item
const ITEM_KEYS = {
  main: ['enabled', 'name', 'description', 'image', 'cost'],
  limits: ['stock', 'perUser', 'cooldown', 'userCooldown'],
  // 0.10.0: comando de compra direto, voz do TTS e o minigame
  what: ['action', 'command', 'sound', 'voice', 'rate', 'effect', 'game', 'gameKeyword', 'gameMinutes', 'text', 'approval', 'needText'],
};
// 0.10.0: campos que só valem para algumas ações
const ITEM_DEPS = {
  sound: (o) => o.action === 'alert' || o.action === 'sound',
  text: (o) => o.action === 'alert' || o.action === 'message',
  voice: (o) => o.action === 'tts',
  rate: (o) => o.action === 'tts', // 0.10.4
  effect: (o) => o.action === 'tts',
  game: (o) => o.action === 'game',
  gameKeyword: (o) => o.action === 'game',
  gameMinutes: (o) => o.action === 'game',
  needText: (o) => o.action !== 'tts' && o.action !== 'game',
  // 0.10.1: TTS não tem estoque nem limite de quantidade por pessoa (só as esperas)
  stock: (o) => o.action !== 'tts',
  perUser: (o) => o.action !== 'tts',
};
const TEMPLATES = ['hydrate', 'song', 'sound', 'vip', 'tts', 'arena'];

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
          <div data-items>
            <div class="vit-grid shop-cards" data-cards></div>
            <div data-editor></div>
          </div>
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
        <div class="panel" data-look-panel>
          <h2>${esc(t('shop.look'))}</h2>
          <p class="auth-small">${esc(t('shop.lookHint'))}</p>
          <div data-look-form>${formHtml('shop.lk', POINTS_SPEC, points, VIT_LOOK_KEYS)}</div>
          <div class="shop-look-preview" data-look-prev aria-label="${esc(t('shop.lookPreview'))}"></div>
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
  wireMediaButtons($('[data-look-panel]'), show);
  // 0.10.2: desfazer / refazer / salvar (itens da loja e visual da vitrine)
  const hist = historyBar({
    get: () => points,
    set: (copy) => {
      replaceContents(points, copy);
      if (openId && !points.store.some((x) => x.id === openId)) openId = '';
      $('[data-look-panel] [data-look-form]').innerHTML = formHtml('shop.lk', POINTS_SPEC, points, VIT_LOOK_KEYS);
      renderItems();
      renderLookPreview();
    },
    saver,
  });
  $('[data-save-state]').before(hist.el);

  // 0.10.1: visual da vitrine pública, com uma prévia pequena (2 primeiros itens)
  const LOOK_DEPS = Object.fromEntries(VIT_LOOK_KEYS.filter((k) => k !== 'vitCustom').map((k) => [k, (o) => o.vitCustom]));
  LOOK_DEPS.vitBgImageOpacity = (o) => o.vitCustom && Boolean(o.vitBgImage);
LOOK_DEPS.vitStrokeColor = (o) => o.vitCustom && o.vitStrokeOn; // 0.11.0
LOOK_DEPS.vitStrokeWidth = (o) => o.vitCustom && o.vitStrokeOn;
  function renderLookPreview() {
    const prev = $('[data-look-prev]');
    applyDeps($('[data-look-panel]'), LOOK_DEPS, points);
    prev.hidden = !points.vitCustom;
    if (!points.vitCustom) return;
    const sample = points.store.filter((i) => i.enabled).slice(0, 2);
    prev.innerHTML = `
      <div class="page-head"><h3>${esc(t('vit.titleOf', { c: me.name || '' }))}</h3></div>
      <div class="vit-grid">${(sample.length ? sample : [{ name: t('shop.tpl.hydrate'), cost: 100 }]).map((it) => `
        <article class="vit-card"><div class="vit-img vit-noimg" aria-hidden="true">★</div>
          <div class="vit-body"><h3>${esc(it.name)}</h3><p class="vit-price"><strong>${esc(fmt(it.cost))}</strong> ${esc(points.name)}</p></div>
        </article>`).join('')}</div>`;
    applyStoreLook(prev, Object.fromEntries(VIT_LOOK_KEYS.map((k) => [k, points[k]])));
  }
  const onLook = (ev) => {
    if (!readField(ev.target, POINTS_SPEC, points)) return;
    renderLookPreview();
    saver.schedule();
  };
  $('[data-look-form]').addEventListener('input', onLook);
  $('[data-look-form]').addEventListener('change', onLook);
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const stockOf = (id) => shop.items.find((x) => x.id === id) || { sold: 0, left: null };

  // 0.10.7: comando que não vai funcionar (aba TTS, comando pronto ou repetido)
  const clashOf = (it) => storeCommandClash(points, settings.tts)[it.id] || '';
  function badges(it) {
    const out = [];
    if (clashOf(it)) out.push(`<span class="tag gw-bad">${esc(t('shop.clashTag'))}</span>`);
    const st = stockOf(it.id);
    if (!it.enabled) out.push(`<span class="tag">${esc(t('pt.off'))}</span>`);
    if (it.stock > 0 && it.action !== 'tts') out.push(`<span class="tag ${st.left === 0 ? 'gw-bad' : ''}">${esc(st.left === 0 ? t('shop.soldOut') : t('shop.left', { n: st.left ?? it.stock }))}</span>`);
    if (it.approval) out.push(`<span class="tag">${esc(t('shop.needsApproval'))}</span>`);
    if (it.perUser > 0 && it.action !== 'tts') out.push(`<span class="tag">${esc(t('shop.perUserTag', { n: it.perUser }))}</span>`);
    return out.join(' ');
  }

  // 0.10.0: cada item é um cartão igual ao da vitrine; "Editar" abre o formulário embaixo da grade
  const buyCmd = (it, i) => `${it.command || `!resgatar ${i + 1}`}${it.needText || it.action === 'tts' ? ` ${t('vit.yourText')}` : ''}`;
  function card(it, i) {
    const img = safeImageUrl(it.image);
    const sel = it.id === openId;
    return `
      <article class="vit-card shop-card ${sel ? 'is-sel' : ''} ${it.enabled ? '' : 'is-out'} ${stockOf(it.id).left === 0 ? 'is-out' : ''}">
        ${img ? `<img class="vit-img" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="vit-img vit-noimg" aria-hidden="true">★</div>'}
        <div class="vit-body">
          <h3>${esc(it.name)}</h3>
          ${it.description ? `<p>${esc(it.description)}</p>` : ''}
          <p class="vit-price"><strong>${esc(fmt(it.cost))}</strong> ${esc(points.name)}</p>
          <p class="vit-cmd"><code>${esc(buyCmd(it, i))}</code></p>
          <p class="shop-tags"><span class="tag">${esc(t(`pt.i.action.${it.action}`))}</span> ${badges(it)}</p>
          <button type="button" class="gb-btn small ${sel ? 'primary' : ''}" data-edit="${i}" aria-expanded="${sel}">${esc(t(sel ? 'shop.editing' : 'shop.edit'))}</button>
        </div>
      </article>`;
  }

  function renderCards() {
    $('[data-count]').textContent = `(${points.store.length}/${MAX_STORE})`;
    $('[data-add]').disabled = points.store.length >= MAX_STORE;
    $('[data-cards]').innerHTML = points.store.length ? points.store.map(card).join('') : `<p>${esc(t('pt.storeEmpty'))}</p>`;
  }

  function renderEditor() {
    const i = points.store.findIndex((x) => x.id === openId);
    const ed = $('[data-editor]');
    if (i < 0) { ed.innerHTML = ''; return; }
    const it = points.store[i];
    const st = stockOf(it.id);
    ed.innerHTML = `
      <div class="lv-item shop-editor" data-item="${i}">
        <div class="lv-row lv-between">
          <h3>${esc(t('shop.editTitle', { n: it.name }))}</h3>
          <button type="button" class="gb-btn small" data-close-edit>${esc(t('md.close'))}</button>
        </div>
        <h3 class="shop-sub">${esc(t('shop.sec.main'))}</h3>
        ${formHtml('pt.i', STORE_ITEM_SPEC, it, ITEM_KEYS.main)}
        <h3 class="shop-sub">${esc(t('shop.sec.what'))}</h3>
        ${formHtml('pt.i', STORE_ITEM_SPEC, it, ITEM_KEYS.what)}
        <p class="notice error" data-clash hidden></p>
        <p class="auth-small">${esc(t('shop.cmdHint'))}</p>
        <p class="auth-small" data-hint-text>${esc(t('shop.textHint'))}</p>
        <p class="auth-small" data-hint-game>${esc(t('shop.gameHint'))}</p>
        <h3 class="shop-sub">${esc(t('shop.sec.limits'))}</h3>
        ${formHtml('pt.i', STORE_ITEM_SPEC, it, ITEM_KEYS.limits)}
        <p class="auth-small" data-sold-row><span data-sold>${esc(t('shop.sold', { n: st.sold }))}</span> <button type="button" class="lv-link" data-restock="${esc(it.id)}">${esc(t('shop.restock'))}</button></p>
        <div class="lv-row">
          <button type="button" class="gb-btn small" data-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('shop.moveLeft'))}">◀</button>
          <button type="button" class="gb-btn small" data-move="${i}" data-dir="1" ${i === points.store.length - 1 ? 'disabled' : ''} aria-label="${esc(t('shop.moveRight'))}">▶</button>
          <button type="button" class="gb-btn small danger" data-del="${i}">${esc(t('ed.remove'))}</button>
        </div>
      </div>`;
    editorDeps();
  }

  function editorDeps() {
    const ed = $('[data-editor] [data-item]');
    const it = ed && points.store[Number(ed.dataset.item)];
    if (!it) return;
    applyDeps(ed, ITEM_DEPS, it);
    ed.querySelector('[data-sold-row]').hidden = it.action === 'tts'; // 0.10.1: sem "quantidade resgatada"
    ed.querySelector('[data-hint-text]').hidden = !ITEM_DEPS.text(it);
    ed.querySelector('[data-hint-game]').hidden = it.action !== 'game';
    const clash = clashOf(it);
    const warn = ed.querySelector('[data-clash]');
    warn.hidden = !clash;
    warn.textContent = clash ? t(`shop.clash.${clash}`, { c: it.command }) : '';
  }

  function renderItems() {
    renderCards();
    renderEditor();
  }
  const refreshSummaries = renderCards;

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
    if (ev.target.dataset.k === 'command' || ev.target.dataset.k === 'gameKeyword') return; // limpa ao sair do campo (abaixo)
    if (ev.target.dataset.k === 'action') editorDeps();
    refreshSummaries();
    saver.schedule();
  });
  // comando: uma palavra, minúscula, com ! (igual ao servidor)
  $('[data-items]').addEventListener('change', (ev) => {
    const k = ev.target.dataset && ev.target.dataset.k;
    if (k !== 'command' && k !== 'gameKeyword') return;
    const row = ev.target.closest('[data-item]');
    const it = row && points.store[Number(row.dataset.item)];
    if (!it) return;
    it[k] = cleanCmdWord(ev.target.value, k === 'command' ? '' : '!entrar');
    ev.target.value = it[k];
    editorDeps();
    if (k === 'command' && clashOf(it)) show(t(`shop.clash.${clashOf(it)}`, { c: it.command })); // 0.10.7
    refreshSummaries();
    saver.schedule();
  });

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
        // 0.10.0
        tts: { name: t('shop.tpl.tts'), description: t('shop.tplDesc.tts'), cost: 300, action: 'tts', command: '!falar', needText: true, cooldown: 15 },
        arena: { name: t('shop.tpl.arena'), description: t('shop.tplDesc.arena'), cost: 1000, action: 'game', command: '!arena', game: 'arena', gameKeyword: '!entrar', gameMinutes: 1, cooldown: 300 },
      }[k];
      addItem(base);
      return;
    }
    const edit = ev.target.closest('[data-edit]');
    if (edit) {
      const it = points.store[Number(edit.dataset.edit)];
      openId = openId === it.id ? '' : it.id;
      renderItems();
      const ed = $('[data-editor] [data-item]');
      if (ed) {
        ed.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        const first = ed.querySelector('input, select');
        if (first) first.focus({ preventScroll: true });
      }
      return;
    }
    if (ev.target.closest('[data-close-edit]')) {
      const i = points.store.findIndex((x) => x.id === openId);
      openId = '';
      renderItems();
      const b = box.querySelector(`[data-edit="${i}"]`);
      if (b) b.focus();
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
  renderLookPreview();
  await loadShop();
  dashRealtime(box, (m) => {
    if (m.t !== 'shop' || !m.shop) return;
    const before = shop.queue.length;
    shop = m.shop;
    renderQueue();
    refreshSummaries();
    const row = box.querySelector('[data-editor] [data-item]');
    const it = row && points.store[Number(row.dataset.item)];
    if (it) row.querySelector('[data-sold]').textContent = t('shop.sold', { n: stockOf(it.id).sold });
    if (shop.queue.length > before) show(t('shop.newInQueue'), 'ok');
  });
}
