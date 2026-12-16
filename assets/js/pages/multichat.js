// Multichat: chat da Twitch e do YouTube juntos, em tempo real, com envio e botões de teste.
import { t, getLang, locale } from '../i18n.js';
import { loadMe, api, startOAuth } from '../session.js';
import { esc, errorText, PROVIDER_LABEL } from '../util.js';
import { connectRealtime } from '../realtime.js';
import { onLeavePage } from '../page-life.js';
import { needLoginHtml, wireDevLogin } from './need-login.js';
import {
  eventPhrase, safeEmote, nameColor, platformIcon, badgeLabel, badgesNode, renderOverlay, paintChatRow, paintChatName, paintChatBox, applyStroke,
} from '../widgets/render.js';
import { wireMediaButtons } from './media-picker.js';
import { LOGO } from '../icons.js';
import { WIDGETS } from '../widgets/schema.js';
import { fieldHtml, readField, applyLookDeps } from './live-common.js';
import { overlayUrl } from './editor.js';
import { mountObsBar } from './obs-bar.js';
import { historyBar, replaceContents } from '../history-bar.js';

// Fase 6: opções do chat em grupos na seção "Aparência no OBS"
const CHAT_GROUPS = {
  text: ['font', 'fontSize', 'textColor', 'lineHeight', 'shadow', 'strokeOn', 'strokeColor', 'strokeWidth'], // 0.11.0: borda nas letras
  names: ['nameColorMode', 'nameColor', 'nameBold', 'showPlatform', 'showBadges'],
  box: ['msgBgColor', 'msgBgOpacity', 'radius', 'padding', 'gap', 'msgBorderWidth', 'msgBorderColor', 'msgBorderOpacity', 'platformBorder', 'barMode', 'barTwitch', 'barYoutube', 'barSolid', 'barWidth', 'inline'], // 0.11.0: cor da barra
  // 0.10.1: a caixa inteira do chat (fundo, imagem de fundo e borda)
  panel: ['bgColor', 'bgOpacity', 'bgImage', 'bgImageFit', 'bgImageOpacity', 'boxRadius', 'boxPadding', 'boxBorderWidth', 'boxBorderColor', 'boxBorderImage', 'boxBorderSlice'],
  behavior: ['platforms', 'maxMessages', 'hideAfter', 'direction', 'animation', 'hideCommands', 'hideBots', 'botNames'],
};
const CHAT_SPEC = WIDGETS.chat.props;

const MAX_ROWS = 300;
const LOOK_KEY = 'sf.mcLook'; // 0.10.1: último chat aberto em "Aparência no OBS"
const TESTS = ['chat', 'follow', 'sub', 'gift', 'bits', 'raid', 'superchat', 'member'];

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Uma linha do chat no painel (texto só por textContent). p = aparência do chat do OBS (0.10.1) ou null. */
function rowNode(e, p = null) {
  const lang = getLang();
  const row = el('div', `mc-row ${e.kind === 'chat' ? '' : 'mc-event'} ${e.test ? 'mc-test' : ''}`);
  row.dataset.id = e.id;
  const time = new Date(e.at || Date.now());
  row.appendChild(el('span', 'mc-time', time.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })));
  row.appendChild(platformIcon(e.platform));
  const b = badgesNode(e, (k) => badgeLabel(k, lang)); // 0.10.5: imagens das insígnias da Twitch (do canal também)
  if (b) row.appendChild(b);
  const name = el('span', 'mc-name', (e.user && e.user.name) || '?');
  name.style.color = nameColor(e.user);
  if (p) {
    paintChatRow(row, e, p);
    paintChatName(name, e, p);
  }
  row.appendChild(name);
  const text = el('span', 'mc-text');
  if (e.kind === 'chat') {
    if (e.amount) text.appendChild(el('span', 'ow-amount', e.amount));
    for (const part of e.parts || []) {
      const src = part.t === 'emote' ? safeEmote(part.url) : '';
      if (src) {
        const img = el('img', 'ow-emote');
        img.src = src;
        img.alt = part.v || '';
        img.referrerPolicy = 'no-referrer';
        text.appendChild(img);
      } else {
        text.appendChild(document.createTextNode(part.v || ''));
      }
    }
  } else {
    text.appendChild(el('strong', 'mc-phrase', eventPhrase(e, lang)));
    if (e.text) text.appendChild(document.createTextNode(` — ${e.text}`));
  }
  row.appendChild(text);
  if (e.test) row.appendChild(el('span', 'tag', lang === 'en' ? 'test' : 'teste'));
  return row;
}

export async function initMultichatPage(root, params) {
  const box = root.querySelector('#mc-root');
  const { me, offline } = await loadMe({ force: true });
  if (!me) {
    box.innerHTML = needLoginHtml(t('mc.title'), 'mc.needLogin', offline);
    wireDevLogin(box, () => initMultichatPage(root, new URLSearchParams()));
    return;
  }

  let notice = '';
  if (params.get('vinculado')) notice = `<div class="notice ok" role="status">${esc(t('login.linked', { p: PROVIDER_LABEL[params.get('vinculado')] || '' }))}</div>`;
  if (params.get('erro')) notice = `<div class="notice error" role="alert">${esc(errorText(params.get('erro'), params.get('p')))}</div>`;
  if (params.get('vinculado') || params.get('erro')) history.replaceState(null, '', '#multichat');

  box.innerHTML = `
    <div class="page-head mc-head">
      <h1>${esc(t('mc.title'))} <span class="rt-pill" data-rt>${esc(t('rt.connecting'))}</span></h1>
      <p>${esc(t('mc.lead'))}</p>
    </div>
    <div class="mc-notice" aria-live="polite">${notice}</div>
    <div class="mc-grid">
      <div class="panel mc-chat">
        <h2>${esc(t('mc.chat'))} <span class="tag" data-list-look hidden></span></h2>
        <p class="auth-small">${esc(t('mc.listLookHint'))}</p>
        <div class="mc-list-wrap" data-list-wrap><div class="mc-list" data-list role="log" aria-live="polite">
          <p class="mc-empty" data-empty>${esc(t('mc.empty'))}</p>
        </div></div>
        <form class="mc-send" data-send autocomplete="off">
          <label class="sr-only" for="mc-platform">${esc(t('mc.sendTo'))}</label>
          <select id="mc-platform" data-platform></select>
          <input type="text" maxlength="500" data-text placeholder="${esc(t('mc.sendPh'))}" aria-label="${esc(t('mc.sendPh'))}">
          <button type="submit" class="gb-btn small primary">${esc(t('mc.send'))}</button>
        </form>
        <p class="auth-small" data-send-hint></p>
      </div>
      <div class="mc-side">
        <div class="panel">
          <h2>${esc(t('mc.sources'))}</h2>
          <div data-sources><p class="page-loading">${esc(t('site.loading'))}</p></div>
        </div>
        <div class="panel">
          <h2>${esc(t('mc.test'))}</h2>
          <div class="mc-tests">${TESTS.map((k) => `<button type="button" class="gb-btn small" data-test="${k}">${esc(t(`test.${k}`))}</button>`).join('')}</div>
          <p class="auth-small">${esc(t('mc.testHint'))}</p>
        </div>
        <div class="panel">
          <h2>${esc(t('mc.looksTitle'))}</h2>
          <p class="auth-small">${esc(t('mc.looksText'))}</p>
          <div class="mc-versions" data-versions><p class="auth-small">${esc(t('site.loading'))}</p></div>
          <div class="lv-row mc-new-version">
            <label class="ed-field ed-grow"><span>${esc(t('mc.versionName'))}</span><input type="text" maxlength="60" data-version-name placeholder="${esc(t('mc.versionPh'))}"></label>
            <button type="button" class="gb-btn small primary" data-create-overlay>+ ${esc(t('mc.versionCreate'))}</button>
          </div>
        </div>
      </div>
    </div>
    <div class="panel mc-look" data-look hidden>
      <div class="lv-row lv-between">
        <h2 data-look-title></h2>
        <span class="ed-save" data-look-save></span>
      </div>
      <div class="mc-look-body">
        <div class="mc-look-side">
          <div class="mc-look-preview" data-look-wrap><div data-look-stage></div></div>
          <div class="lv-row">
            <button type="button" class="gb-btn small primary" data-look-copy>${esc(t('ed.copyUrl'))}</button>
            <a class="gb-btn small" data-look-editor>${esc(t('mc.openEditor'))}</a>
            <button type="button" class="gb-btn small" data-look-close>${esc(t('md.close'))}</button>
          </div>
        </div>
        <div class="mc-look-form" data-look-form></div>
      </div>
    </div>`;

  const list = box.querySelector('[data-list]');
  const empty = box.querySelector('[data-empty]');
  const pill = box.querySelector('[data-rt]');
  const noticeBox = box.querySelector('.mc-notice');
  const sources = box.querySelector('[data-sources]');
  const show = (text, kind = 'error') => {
    noticeBox.innerHTML = `<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${esc(text)}</div>`;
  };
  const obsBar = mountObsBar(box, { types: ['chat'], template: 'chat', name: 'Chat', show }); // 0.10.0: URL do OBS no topo

  // ---------------------------------------------------------------- lista de mensagens
  const seen = new Set();
  const rows = []; // eventos mostrados (para redesenhar quando a aparência muda)
  let listLook = null; // 0.10.1: aparência do chat do OBS aplicada na lista daqui
  const listWrap = box.querySelector('[data-list-wrap]');
  function addEvent(e, scroll = true) {
    if (!e || !e.id) return;
    if (e.kind === 'deleted') {
      const n = list.querySelector(`[data-id="${CSS.escape(e.target || '')}"]`);
      if (n) n.classList.add('mc-deleted');
      const r = rows.find((x) => x.id === e.target);
      if (r) r.deleted = true;
      return;
    }
    if (seen.has(e.id)) return;
    seen.add(e.id);
    rows.push(e);
    if (rows.length > MAX_ROWS) rows.shift();
    empty.hidden = true;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.appendChild(rowNode(e, listLook));
    while (list.querySelectorAll('.mc-row').length > MAX_ROWS) list.querySelector('.mc-row').remove();
    if (scroll && nearBottom) list.scrollTop = list.scrollHeight;
  }

  /** 0.10.1: a lista do chat usa a mesma aparência do chat do OBS (fonte, cores, fundos, bordas). */
  function applyListLook(p, name) {
    listLook = p ? { ...p } : null;
    list.classList.toggle('mc-looked', Boolean(p));
    if (p) {
      list.style.fontFamily = `'${p.font}', sans-serif`;
      list.style.fontSize = `${Math.min(22, Math.max(12, p.fontSize))}px`;
      list.style.color = p.textColor;
      list.style.lineHeight = String((p.lineHeight || 130) / 100);
      list.style.gap = `${Math.min(p.gap, 16)}px`;
      list.style.textShadow = p.shadow ? '0 1px 2px rgba(0,0,0,.85)' : 'none';
      applyStroke(list, p.strokeOn, p.strokeColor, Math.min(3, p.strokeWidth)); // 0.11.0
      paintChatBox(listWrap, p);
    } else {
      ['fontFamily', 'fontSize', 'color', 'lineHeight', 'gap', 'textShadow'].forEach((k) => { list.style[k] = ''; });
      applyStroke(list, false);
      paintChatBox(listWrap, { bgOpacity: 0 });
    }
    const note = box.querySelector('[data-list-look]');
    note.hidden = !p;
    note.textContent = p ? t('mc.listLookTag', { name }) : '';
    const keepBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.querySelectorAll('.mc-row').forEach((n) => n.remove());
    for (const e of rows) {
      const n = rowNode(e, listLook);
      if (e.deleted) n.classList.add('mc-deleted');
      list.appendChild(n);
    }
    if (keepBottom) list.scrollTop = list.scrollHeight;
  }

  // ---------------------------------------------------------------- fontes (Twitch / YouTube)
  let chat = null;

  function renderSources() {
    if (!chat) return;
    const tw = chat.twitch;
    const yt = chat.youtube;
    let twHtml;
    if (!tw.linked) {
      twHtml = `<p>${esc(t('mc.tw.notLinked'))}</p><a class="gb-btn small tw" href="#painel">${esc(t('dash.link'))}</a>`;
    } else if (!tw.canRead || tw.auto === 'need_permission') {
      // 0.10.7: só aqui aparece botão: falta a permissão da Twitch
      twHtml = `<div class="notice error"><p>${esc(t('mc.tw.needPerm2'))}</p>
        <button type="button" class="gb-btn small tw" data-perm="twitch:alerts">${esc(t('mc.tw.authorize'))}</button></div>`;
    } else if (tw.enabled) {
      twHtml = `<p><span class="tag ok">OK</span> ${esc(t('mc.tw.onAuto'))}</p>`;
    } else if (tw.auto === 'needs_https') {
      twHtml = `<p class="auth-small">${esc(t('mc.tw.needsHttps'))}</p>`;
    } else if (tw.auto === 'error') {
      twHtml = `<p>${esc(t('mc.tw.autoError'))}</p><button type="button" class="gb-btn small tw" data-tw-retry>${esc(t('mc.tw.retry'))}</button>`;
    } else {
      twHtml = `<p>${esc(t('mc.tw.connecting'))}</p>`;
    }
    twHtml += `<p class="auth-small">${esc(t('mc.tw.autoHint'))}</p>`;

    let ytHtml;
    if (!yt.linked) {
      ytHtml = `<p>${esc(t('mc.yt.notLinked'))}</p><a class="gb-btn small yt" href="#painel">${esc(t('dash.link'))}</a>`;
    } else if (!yt.hasChannel) {
      ytHtml = `<p>${esc(t('mc.yt.noChannel'))}</p>`;
    } else {
      const reason = yt.reason ? t(`mc.reason.${yt.reason}`) : '';
      ytHtml = yt.running
        ? `<p><span class="tag ok">OK</span> ${esc(t('mc.yt.reading', { title: yt.title || '' }))}</p>
           <button type="button" class="gb-btn small" data-yt="stop">${esc(t('mc.yt.stop'))}</button>`
        : yt.auto !== false
          // 0.10.7: procura a live sozinho; o botão só adianta a procura
          ? `<p>${esc(t('mc.yt.searching'))}</p>
             ${reason && !reason.startsWith('mc.') && yt.reason !== 'no_live' ? `<p class="auth-small">${esc(reason)}</p>` : ''}
             <button type="button" class="gb-btn small yt" data-yt="start">${esc(t('mc.yt.searchNow'))}</button>`
          : `<p>${esc(t('mc.yt.autoOff'))}</p>
             <button type="button" class="gb-btn small yt" data-yt="start">${esc(t('mc.yt.autoOn'))}</button>`;
      ytHtml += `<p class="auth-small">${esc(t('mc.yt.autoHint'))}</p>`;
      if (yt.budget) ytHtml += `<p class="auth-small">${esc(t('mc.yt.quota', { u: yt.units || 0, b: yt.budget }))}</p>`;
      if (!yt.canSend) {
        ytHtml += `<details class="mc-more"><summary>${esc(t('mc.yt.sendPerm'))}</summary>
          <p class="auth-small">${esc(t('mc.yt.sendPermHint'))}</p>
          <button type="button" class="gb-btn small" data-perm="youtube:send">${esc(t('mc.yt.sendPerm'))}</button></details>`;
      }
    }

    sources.innerHTML = `
      <div class="mc-source tw"><h3><span class="link-logo">${LOGO.twitch}</span> Twitch</h3>${twHtml}</div>
      <div class="mc-source yt"><h3><span class="link-logo">${LOGO.youtube}</span> YouTube</h3>${ytHtml}</div>`;
    renderSendBox();
  }

  function renderSendBox() {
    const sel = box.querySelector('[data-platform]');
    const hint = box.querySelector('[data-send-hint]');
    const form = box.querySelector('[data-send]');
    const options = [];
    if (chat.twitch.canSend && !chat.twitch.revoked) options.push('twitch');
    if (chat.youtube.canSend) options.push('youtube');
    const prev = sel.value;
    sel.innerHTML = options.map((p) => `<option value="${p}">${PROVIDER_LABEL[p]}</option>`).join('');
    if (options.includes(prev)) sel.value = prev;
    form.querySelectorAll('select, input, button').forEach((n) => { n.disabled = !options.length; });
    hint.textContent = options.length ? '' : t('mc.sendNoPerm');
  }

  async function loadStatus(retry) {
    const r = await api(retry ? '/api/chat/status?retry=1' : '/api/chat/status');
    if (!r.ok) {
      sources.innerHTML = `<div class="notice error">${esc(errorText(r.data.error || 'offline'))}</div>`;
      return;
    }
    chat = r.data.chat;
    renderSources();
  }

  sources.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    if (btn.dataset.perm) {
      const [provider, perm] = btn.dataset.perm.split(':');
      btn.disabled = true;
      const r = await startOAuth(provider, 'link', { perm, back: 'multichat' });
      if (r.error) {
        show(errorText(r.error, provider));
        btn.disabled = false;
      }
      return;
    }
    if (btn.hasAttribute('data-tw-retry')) {
      btn.disabled = true;
      await loadStatus(true); // 0.10.7: confere a Twitch agora
      return;
    }
    if (btn.dataset.yt) {
      btn.disabled = true;
      const r = await api(`/api/chat/youtube/${btn.dataset.yt}`, { method: 'POST', body: {} });
      // sem live agora não é erro: continua procurando sozinho
      if (!r.ok) show(r.data.error === 'no_live' ? t('mc.yt.noLiveYet') : errorText(r.data.error || 'offline', 'youtube'), r.data.error === 'no_live' ? 'ok' : undefined);
      await loadStatus();
    }
  });

  // ---------------------------------------------------------------- enviar
  box.querySelector('[data-send]').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const input = box.querySelector('[data-text]');
    const platform = box.querySelector('[data-platform]').value;
    const text = input.value.trim();
    if (!text || !platform) return;
    input.disabled = true;
    const r = await api('/api/chat/send', { method: 'POST', body: { platform, text } });
    input.disabled = false;
    if (!r.ok) {
      show(errorText(r.data.error || 'offline', platform));
      return;
    }
    input.value = '';
    input.focus();
    show(t('mc.sent'), 'ok');
  });

  // ---------------------------------------------------------------- testar
  box.querySelectorAll('[data-test]').forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    const r = await api('/api/test-event', { method: 'POST', body: { type: btn.dataset.test } });
    btn.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else if (r.data.event) addEvent(r.data.event); // aparece mesmo se o WebSocket ainda estiver conectando
  }));

  // ---------------------------------------------------------------- criar overlay de chat
  // ---------------------------------------------------------------- aparência no OBS (versões do chat com nome)
  let versions = [];
  let look = null; // { overlay, widget, view, timer }
  const lookBox = box.querySelector('[data-look]');

  async function loadVersions() {
    const r = await api('/api/overlays');
    const el2 = box.querySelector('[data-versions]');
    if (!r.ok) { el2.innerHTML = `<p class="auth-small">${esc(errorText(r.data.error || 'offline'))}</p>`; return; }
    versions = r.data.overlays.filter((o) => (o.types || []).includes('chat'));
    el2.innerHTML = versions.length ? versions.map((o) => `
      <div class="mc-version${look && look.overlay.id === o.id ? ' is-active' : ''}">
        <strong title="${esc(o.name)}">${esc(o.name)}</strong>
        <button type="button" class="gb-btn small" data-look-open="${esc(o.id)}">${esc(t('mc.versionEdit'))}</button>
      </div>`).join('') : `<p class="auth-small">${esc(t('mc.versionNone'))}</p>`;
  }

  async function saveLook() {
    if (!look) return;
    const state = box.querySelector('[data-look-save]');
    const r = await api(`/api/overlays/${encodeURIComponent(look.overlay.id)}/save`, { method: 'POST', body: { name: look.overlay.name, widgets: look.overlay.widgets } });
    state.textContent = r.ok ? t('ed.saved') : t('ed.saveError');
    if (!r.ok) show(errorText(r.data.error || 'offline'));
  }

  function fitLook() {
    if (!look) return;
    const wrap = box.querySelector('[data-look-wrap]');
    const stage = box.querySelector('[data-look-stage]');
    const k = Math.min(1, wrap.clientWidth / look.widget.w);
    stage.style.transform = `scale(${k})`;
    wrap.style.height = `${Math.round(look.widget.h * k)}px`;
  }
  const lookRo = new ResizeObserver(fitLook);

  async function openLook(id, scroll = true) {
    const r = await api(`/api/overlays/${encodeURIComponent(id)}`);
    if (!r.ok) { show(errorText(r.data.error || 'offline')); return; }
    const overlay = r.data.overlay;
    const widget = overlay.widgets.find((w) => w.type === 'chat');
    if (!widget) return;
    if (look && look.view) look.view.destroy();
    const stage = box.querySelector('[data-look-stage]');
    stage.textContent = '';
    stage.className = '';
    const view = renderOverlay(stage, { widgets: [{ ...widget, x: 0, y: 0 }] }, { preview: true, lang: getLang() });
    look = { overlay, widget, view, timer: null };
    lookBox.hidden = false;
    box.querySelector('[data-look-title]').textContent = t('mc.lookOf', { name: overlay.name });
    box.querySelector('[data-look-editor]').href = `#editor?id=${encodeURIComponent(overlay.id)}`;
    box.querySelector('[data-look-save]').textContent = '';
    renderLookForm();
    lookHist.reset();
    lookRo.observe(box.querySelector('[data-look-wrap]'));
    fitLook();
    loadVersions();
    applyListLook(widget.props, overlay.name);
    try { localStorage.setItem(LOOK_KEY, overlay.id); } catch (e) { /* ignora */ }
    if (scroll) lookBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // 0.10.0: campos que só valem com outra opção ligada ficam escondidos (menos poluição)
  const LOOK_DEPS = {
    nameColor: (p) => p.nameColorMode === 'custom',
    // 0.10.2: "Cor de fundo" fica sempre à vista. Ela fica acima da barra de opacidade; aparecer no meio do arraste
    // empurrava a barra e o clique caía no seletor de cor.
    botNames: (p) => p.hideBots,
    msgBorderColor: (p) => p.msgBorderWidth > 0,
    msgBorderOpacity: (p) => p.msgBorderWidth > 0,
    bgImageFit: (p) => Boolean(p.bgImage),
    bgImageOpacity: (p) => Boolean(p.bgImage),
    boxBorderColor: (p) => p.boxBorderWidth > 0 && !p.boxBorderImage,
    boxBorderImage: (p) => p.boxBorderWidth > 0,
    boxBorderSlice: (p) => p.boxBorderWidth > 0 && Boolean(p.boxBorderImage),
  };
  function lookDeps() {
    if (!look) return;
    for (const [k, ok] of Object.entries(LOOK_DEPS)) {
      const input = box.querySelector(`[data-look-form] [data-k="${k}"]`);
      if (input) input.closest('label').hidden = !ok(look.widget.props);
    }
    applyLookDeps(box.querySelector('[data-look-form]'), look.widget.props); // 0.11.0
  }

  function renderLookForm() {
    box.querySelector('[data-look-form]').innerHTML = Object.entries(CHAT_GROUPS).map(([g, keys]) => `
      <fieldset class="al-group"><legend>${esc(t(`mc.group.${g}`))}</legend>
        <div class="ed-props-grid">${keys.map((k) => fieldHtml('p', k, CHAT_SPEC[k], look.widget.props[k])).join('')}</div>
      </fieldset>`).join('');
    lookDeps();
  }

  // 0.10.2: o salvamento da aparência no formato do autoSaver, para a barra Desfazer / Refazer / Salvar
  const lookSaver = {
    schedule() {
      if (!look) return;
      box.querySelector('[data-look-save]').textContent = t('ed.saving');
      clearTimeout(look.timer);
      look.timer = setTimeout(saveLook, 700);
    },
    flush() {
      if (!look) return Promise.resolve();
      clearTimeout(look.timer);
      return saveLook();
    },
  };
  const lookHist = historyBar({
    get: () => (look ? look.widget.props : {}),
    set: (copy) => {
      if (!look) return;
      replaceContents(look.widget.props, copy);
      renderLookForm();
      look.view.update({ widgets: [{ ...look.widget, x: 0, y: 0 }] });
      applyListLook(look.widget.props, look.overlay.name);
    },
    saver: lookSaver,
  });
  box.querySelector('[data-look-save]').before(lookHist.el);

  function lookChanged(ev) {
    if (!look || !readField(ev.target, CHAT_SPEC, look.widget.props)) return;
    lookDeps();
    look.view.update({ widgets: [{ ...look.widget, x: 0, y: 0 }] });
    applyListLook(look.widget.props, look.overlay.name);
    lookSaver.schedule();
  }
  box.querySelector('[data-look-form]').addEventListener('input', lookChanged);
  box.querySelector('[data-look-form]').addEventListener('change', lookChanged);
  box.querySelector('[data-versions]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-look-open]');
    if (b) openLook(b.dataset.lookOpen);
  });
  box.querySelector('[data-look-close]').addEventListener('click', () => {
    lookBox.hidden = true;
    if (look) { clearTimeout(look.timer); saveLook(); look.view.destroy(); }
    look = null; // a lista continua com a aparência (só fecha o formulário)
    loadVersions();
  });
  box.querySelector('[data-look-copy]').addEventListener('click', async () => {
    if (!look) return;
    try {
      await navigator.clipboard.writeText(overlayUrl(look.overlay));
      show(t('ed.copied'), 'ok');
    } catch (e) {
      window.prompt(t('ed.urlLabel'), overlayUrl(look.overlay));
    }
  });

  box.querySelector('[data-create-overlay]').addEventListener('click', async (ev) => {
    const name = box.querySelector('[data-version-name]').value.trim() || `Chat ${versions.length + 1}`;
    ev.target.disabled = true;
    const r = await api('/api/overlays', { method: 'POST', body: { template: 'chat', name } });
    ev.target.disabled = false;
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      return;
    }
    box.querySelector('[data-version-name]').value = '';
    show(t('mc.versionCreated', { name }), 'ok');
    obsBar.reload(r.data.overlay.id);
    await openLook(r.data.overlay.id);
  });
  // 0.10.1: ao abrir a página, a aparência do último chat usado (ou do primeiro) já aparece na prévia e na lista
  wireMediaButtons(box, show);
  loadVersions().then(() => {
    if (look || !versions.length) return;
    let last = '';
    try { last = localStorage.getItem(LOOK_KEY) || ''; } catch (e) { /* ignora */ }
    const v = versions.find((o) => o.id === last) || versions[0];
    openLook(v.id, false);
  });

  // ---------------------------------------------------------------- tempo real
  const conn = connectRealtime({
    async getTicket() {
      const r = await api('/api/realtime/ticket', { method: 'POST', body: {} });
      if (r.ok && !r.data.realtime) return { error: 'realtime_not_configured', fatal: true };
      if (r.status === 401) return { error: 'unauthorized', fatal: true };
      return r.ok ? r.data : { error: r.data.error || 'offline' };
    },
    onMessage(m) {
      if (m.t === 'history') (m.events || []).forEach((e) => addEvent(e, false));
      if (m.t === 'history') list.scrollTop = list.scrollHeight;
      if (m.t === 'event') {
        addEvent(m.e);
        if (look) look.view.event(m.e);
      }
      if (m.t === 'status' && chat && m.status && m.status.youtube) {
        Object.assign(chat.youtube, m.status.youtube);
        renderSources();
      }
    },
    onState(state) {
      pill.textContent = t(`rt.${state === 'revoked' ? 'unavailable' : state}`);
      pill.dataset.state = state;
    },
  });
  onLeavePage(() => {
    conn.close();
    lookRo.disconnect();
    if (look) { clearTimeout(look.timer); saveLook(); look.view.destroy(); }
  });

  await loadStatus();
}
