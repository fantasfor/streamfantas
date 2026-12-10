// Multichat: chat da Twitch e do YouTube juntos, em tempo real, com envio e botões de teste.
import { t, getLang, locale } from '../i18n.js';
import { loadMe, api, startOAuth } from '../session.js';
import { esc, errorText, PROVIDER_LABEL } from '../util.js';
import { connectRealtime } from '../realtime.js';
import { onLeavePage } from '../page-life.js';
import { needLoginHtml, wireDevLogin } from './need-login.js';
import { eventPhrase, safeEmote, nameColor, platformIcon, badgeLabel } from '../widgets/render.js';
import { LOGO } from '../icons.js';

const MAX_ROWS = 300;
const TESTS = ['chat', 'follow', 'sub', 'gift', 'bits', 'raid', 'superchat', 'member'];

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Uma linha do chat no painel (texto só por textContent). */
function rowNode(e) {
  const lang = getLang();
  const row = el('div', `mc-row ${e.kind === 'chat' ? '' : 'mc-event'} ${e.test ? 'mc-test' : ''}`);
  row.dataset.id = e.id;
  const time = new Date(e.at || Date.now());
  row.appendChild(el('span', 'mc-time', time.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })));
  row.appendChild(platformIcon(e.platform));
  const badges = (e.user && e.user.badges) || [];
  if (badges.length) {
    const b = el('span', 'ow-badges');
    for (const k of badges) b.appendChild(el('span', `ow-badge b-${k}`, badgeLabel(k, lang)));
    row.appendChild(b);
  }
  const name = el('span', 'mc-name', (e.user && e.user.name) || '?');
  name.style.color = nameColor(e.user);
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
        <h2>${esc(t('mc.chat'))}</h2>
        <div class="mc-list" data-list role="log" aria-live="polite">
          <p class="mc-empty" data-empty>${esc(t('mc.empty'))}</p>
        </div>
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
          <h2>${esc(t('mc.overlayTitle'))}</h2>
          <p>${esc(t('mc.overlayText'))}</p>
          <p class="mc-actions">
            <button type="button" class="gb-btn small primary" data-create-overlay>${esc(t('mc.createOverlay'))}</button>
            <a class="gb-btn small" href="#editor">${esc(t('mc.openEditor'))}</a>
          </p>
        </div>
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

  // ---------------------------------------------------------------- lista de mensagens
  const seen = new Set();
  function addEvent(e, scroll = true) {
    if (!e || !e.id) return;
    if (e.kind === 'deleted') {
      const n = list.querySelector(`[data-id="${CSS.escape(e.target || '')}"]`);
      if (n) n.classList.add('mc-deleted');
      return;
    }
    if (seen.has(e.id)) return;
    seen.add(e.id);
    empty.hidden = true;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.appendChild(rowNode(e));
    while (list.querySelectorAll('.mc-row').length > MAX_ROWS) list.querySelector('.mc-row').remove();
    if (scroll && nearBottom) list.scrollTop = list.scrollHeight;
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
    } else if (!tw.canRead || tw.revoked) {
      twHtml = `<p>${esc(tw.revoked ? t('mc.tw.revoked') : t('mc.tw.needPerm'))}</p>
        <button type="button" class="gb-btn small tw" data-perm="twitch:chat">${esc(t('mc.tw.authorize'))}</button>`;
    } else if (!tw.enabled) {
      twHtml = `<button type="button" class="gb-btn small tw" data-tw-enable>${esc(t('mc.tw.enable'))}</button>
        ${location.protocol !== 'https:' ? `<p class="auth-small">${esc(t('mc.tw.needsHttps'))}</p>` : ''}`;
    } else {
      twHtml = `<p><span class="tag ok">OK</span> ${esc(t('mc.tw.on'))}</p>`;
    }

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
        : `<button type="button" class="gb-btn small yt" data-yt="start">${esc(t('mc.yt.start'))}</button>
           ${reason && !reason.startsWith('mc.') ? `<p class="auth-small">${esc(reason)}</p>` : ''}
           <p class="auth-small">${esc(t('mc.yt.hint'))}</p>`;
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

  async function loadStatus() {
    const r = await api('/api/chat/status');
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
    if (btn.hasAttribute('data-tw-enable')) {
      btn.disabled = true;
      const r = await api('/api/chat/twitch/enable', { method: 'POST', body: {} });
      if (!r.ok) show(errorText(r.data.error || 'offline', 'twitch'));
      await loadStatus();
      return;
    }
    if (btn.dataset.yt) {
      btn.disabled = true;
      const r = await api(`/api/chat/youtube/${btn.dataset.yt}`, { method: 'POST', body: {} });
      if (!r.ok) show(errorText(r.data.error || 'offline', 'youtube'));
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
  box.querySelector('[data-create-overlay]').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    const r = await api('/api/overlays', { method: 'POST', body: { template: 'chat', name: 'Chat' } });
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
      ev.target.disabled = false;
      return;
    }
    location.hash = `#editor?id=${encodeURIComponent(r.data.overlay.id)}`;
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
      if (m.t === 'event') addEvent(m.e);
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
  onLeavePage(() => conn.close());

  await loadStatus();
}
