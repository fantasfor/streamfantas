// Página Alertas: como cada tipo de alerta aparece (vale para todos os overlays), fila (pausar/pular),
// leitura em voz e a ligação dos avisos da Twitch (EventSub). Prévia ao vivo com o mesmo desenho do OBS.
import { t, getLang } from '../i18n.js';
import { api, startOAuth } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { renderOverlay } from '../widgets/render.js';
import { newWidget } from '../widgets/schema.js';
import {
  ALERT_TYPES, ALERT_PLATFORM, ALERT_HAS_MESSAGE, ALERT_SPEC, VARIATION_SPEC, ALERTS_GLOBAL_SPEC, MAX_VARIATIONS, cleanBySpec, defaultAlert,
} from '../widgets/settings.js';
import {
  requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime, createOverlay,
} from './live-common.js';
import { onLeavePage } from '../page-life.js';

const TESTABLE = ['follow', 'sub', 'gift', 'bits', 'raid', 'superchat', 'supersticker', 'member', 'milestone', 'redeem'];
const VALUE_HINT = { bits: 'bits', superchat: 'money', supersticker: 'money', gift: 'count', raid: 'count', sub: 'months', milestone: 'months' };
const STYLE_KEYS = ['text', 'showMessage', 'image', 'sound', 'volume', 'duration', 'animIn', 'animOut', 'font', 'fontSize', 'textColor', 'accentColor'];

export async function initAlertsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'al.title', 'al.needLogin', () => initAlertsPage(root));
  if (!me) return;

  const settings = await loadSettings();
  box.innerHTML = headHtml('al.title', 'al.lead');
  const show = noticer(box);
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const alerts = settings.alerts;
  let type = 'follow';
  let chat = null;
  let paused = false;

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        <div class="panel">
          <h2>${esc(t('al.sources'))}</h2>
          <div data-sources><p class="auth-small">${esc(t('site.loading'))}</p></div>
        </div>
        <div class="panel">
          <h2>${esc(t('al.queue'))}</h2>
          <p class="auth-small">${esc(t('al.queueHint'))}</p>
          <div class="lv-row">
            <button type="button" class="gb-btn small" data-ctl="pause">${esc(t('al.pause'))}</button>
            <button type="button" class="gb-btn small" data-ctl="skip">${esc(t('al.skip'))}</button>
            <span class="tag" data-paused hidden>${esc(t('al.paused'))}</span>
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('al.global'))}</h2>
          <div data-global>${formHtml('al.g', ALERTS_GLOBAL_SPEC, alerts.global)}</div>
          <p class="auth-small">${esc(t('al.ttsHint'))}</p>
          <button type="button" class="gb-btn small" data-tts-test>${esc(t('al.ttsTest'))}</button>
        </div>
        <div class="panel">
          <h2>${esc(t('al.overlay'))}</h2>
          <p class="auth-small">${esc(t('al.overlayHint'))}</p>
          <button type="button" class="gb-btn small primary" data-create>${esc(t('al.createOverlay'))}</button>
        </div>
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('al.types'))}</h2>
            <span class="ed-save" data-save-state></span>
          </div>
          <div class="lv-tabs" role="tablist" data-tabs></div>
          <div class="lv-preview-wrap"><div class="lv-preview" data-preview></div></div>
          <div class="lv-row lv-test">
            <button type="button" class="gb-btn small primary" data-test>${esc(t('al.test'))}</button>
            <label class="ed-field lv-small"><span data-value-label></span><input type="number" min="1" step="1" data-test-value></label>
            <button type="button" class="gb-btn small" data-play>${esc(t('al.playSound'))}</button>
          </div>
          <div data-type-form></div>
          <h3>${esc(t('al.variations'))}</h3>
          <p class="auth-small" data-var-hint></p>
          <div data-variations></div>
          <button type="button" class="gb-btn small" data-add-var>+ ${esc(t('al.addVar'))}</button>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('alerts', () => alerts, $('[data-save-state]'), show);

  // ---------------------------------------------------------------- prévia (o mesmo desenho do OBS)
  const stage = $('[data-preview]');
  const widget = { ...newWidget('alert', 'prev1'), x: 0, y: 0, w: 1920, h: 1080 };
  const view = renderOverlay(stage, { widgets: [widget] }, { preview: true, lang: getLang() });
  const pushConfig = () => view.channel({ t: 'config', config: { alerts } });
  pushConfig();
  const fit = () => {
    const w = stage.parentElement.clientWidth;
    stage.style.transform = `scale(${w / 1920})`;
    stage.parentElement.style.height = `${Math.round((w / 1920) * 1080)}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(stage.parentElement);

  // ---------------------------------------------------------------- tipos
  function renderTabs() {
    $('[data-tabs]').innerHTML = ALERT_TYPES.map((k) => {
      const p = ALERT_PLATFORM[k];
      const icons = p === 'both' ? `${LOGO.twitch}${LOGO.youtube}` : LOGO[p];
      const off = alerts.types[k].enabled ? '' : ' is-off';
      return `<button type="button" role="tab" class="lv-tab${k === type ? ' active' : ''}${off}" aria-selected="${k === type}" data-type="${k}"><span class="lv-tab-ico ${p}">${icons}</span>${esc(t(`al.type.${k}`))}</button>`;
    }).join('');
  }

  function renderType() {
    const cfg = alerts.types[type];
    const keys = ['enabled', ...STYLE_KEYS];
    if (ALERT_HAS_MESSAGE.includes(type)) keys.push('tts');
    if (!ALERT_HAS_MESSAGE.includes(type)) keys.splice(keys.indexOf('showMessage'), 1);
    $('[data-type-form]').innerHTML = `
      <p class="auth-small">${esc(t(`al.desc.${type}`))}</p>
      ${formHtml('al.f', ALERT_SPEC, cfg, keys)}
      <p class="auth-small">${esc(t('al.vars'))}</p>`;
    const hint = VALUE_HINT[type];
    $('[data-var-hint]').textContent = hint ? t(`al.varHint.${hint}`) : t('al.varNone');
    $('[data-add-var]').hidden = !hint;
    $('[data-value-label]').textContent = hint ? t(`al.value.${hint}`) : '';
    $('[data-test-value]').closest('label').hidden = !hint;
    $('[data-test]').hidden = !TESTABLE.includes(type);
    renderVariations();
  }

  function renderVariations() {
    const cfg = alerts.types[type];
    $('[data-variations]').innerHTML = cfg.variations.map((v, i) => `
      <div class="lv-var" data-var="${i}">
        <div class="lv-row lv-between"><strong>${esc(t('al.varFrom', { n: v.min }))}</strong>
          <button type="button" class="gb-btn small danger" data-del-var="${i}">${esc(t('ed.remove'))}</button></div>
        ${formHtml('al.v', VARIATION_SPEC, v)}
      </div>`).join('');
    $('[data-add-var]').disabled = cfg.variations.length >= MAX_VARIATIONS;
  }

  function changed() {
    pushConfig();
    saver.schedule();
  }

  $('[data-tabs]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-type]');
    if (!b) return;
    type = b.dataset.type;
    renderTabs();
    renderType();
  });

  $('[data-type-form]').addEventListener('input', (ev) => {
    if (!readField(ev.target, ALERT_SPEC, alerts.types[type])) return;
    if (ev.target.dataset.k === 'enabled') renderTabs();
    changed();
  });
  $('[data-type-form]').addEventListener('change', (ev) => {
    // texto vazio volta ao padrão quando sai do campo
    if (ev.target.dataset.k === 'text' && !alerts.types[type].text.trim()) {
      alerts.types[type].text = defaultAlert(type).text;
      ev.target.value = alerts.types[type].text;
      changed();
    }
  });

  $('[data-variations]').addEventListener('input', (ev) => {
    const row = ev.target.closest('[data-var]');
    if (!row) return;
    const v = alerts.types[type].variations[Number(row.dataset.var)];
    if (!readField(ev.target, VARIATION_SPEC, v)) return;
    changed();
  });
  $('[data-variations]').addEventListener('change', (ev) => {
    if (ev.target.dataset.k === 'min') {
      alerts.types[type].variations.sort((a, b) => a.min - b.min);
      renderVariations();
    }
  });
  $('[data-variations]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-del-var]');
    if (!b) return;
    alerts.types[type].variations.splice(Number(b.dataset.delVar), 1);
    renderVariations();
    changed();
  });
  $('[data-add-var]').addEventListener('click', () => {
    const list = alerts.types[type].variations;
    const last = list.length ? list[list.length - 1].min : 0;
    const base = { bits: 1000, money: 50, count: 10, months: 12 }[VALUE_HINT[type]] || 10;
    list.push(cleanBySpec(VARIATION_SPEC, { min: Math.max(base, last * 2) }));
    renderVariations();
    changed();
  });

  $('[data-global]').addEventListener('input', (ev) => {
    if (readField(ev.target, ALERTS_GLOBAL_SPEC, alerts.global)) changed();
  });

  // ---------------------------------------------------------------- testar
  $('[data-test]').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    const value = Number($('[data-test-value]').value) || undefined;
    const r = await api('/api/test-event', { method: 'POST', body: { type, value } });
    ev.target.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else if (r.data.event) view.event(r.data.event);
  });
  $('[data-play]').addEventListener('click', () => {
    const cfg = alerts.types[type];
    if (!/^https:\/\//.test(cfg.sound)) {
      show(t('al.noSound'), 'ok');
      return;
    }
    const a = new Audio(cfg.sound);
    a.volume = cfg.volume / 100;
    a.play().catch(() => show(t('al.soundFail')));
  });
  $('[data-tts-test]').addEventListener('click', () => {
    if (!('speechSynthesis' in window)) {
      show(t('al.ttsNo'));
      return;
    }
    const u = new SpeechSynthesisUtterance(t('al.ttsSample'));
    u.lang = alerts.global.ttsLang;
    u.volume = alerts.global.ttsVolume / 100;
    speechSynthesis.speak(u);
  });

  // ---------------------------------------------------------------- fila
  function renderPaused() {
    $('[data-paused]').hidden = !paused;
    const b = box.querySelector('[data-ctl="pause"], [data-ctl="resume"]');
    b.dataset.ctl = paused ? 'resume' : 'pause';
    b.textContent = t(paused ? 'al.resume' : 'al.pause');
  }
  box.querySelectorAll('[data-ctl]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const r = await api('/api/alerts/control', { method: 'POST', body: { action: b.dataset.ctl } });
    b.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else if (b.dataset.ctl === 'skip') show(t('al.skipped'), 'ok');
  }));

  $('[data-create]').addEventListener('click', (ev) => {
    ev.target.disabled = true;
    saver.flush();
    createOverlay('alerts', t('al.overlayName'), show).finally(() => { ev.target.disabled = false; });
  });

  // ---------------------------------------------------------------- fontes (Twitch / YouTube)
  function renderSources() {
    const tw = chat.twitch;
    const yt = chat.youtube;
    let twHtml;
    if (!tw.linked) twHtml = `<p>${esc(t('mc.tw.notLinked'))}</p><a class="gb-btn small tw" href="#painel">${esc(t('dash.link'))}</a>`;
    else if (!tw.canAlerts) {
      twHtml = `<p>${esc(t('al.tw.needPerm'))}</p>
        <button type="button" class="gb-btn small tw" data-perm>${esc(t('al.tw.authorize'))}</button>
        <details class="mc-more"><summary>${esc(t('al.tw.whyTitle'))}</summary><p class="auth-small">${esc(t('al.tw.why'))}</p></details>`;
    } else if (!tw.alertsEnabled) {
      twHtml = `<button type="button" class="gb-btn small tw" data-enable>${esc(t('al.tw.enable'))}</button>
        ${location.protocol !== 'https:' ? `<p class="auth-small">${esc(t('mc.tw.needsHttps'))}</p>` : ''}`;
    } else {
      twHtml = `<p><span class="tag ok">OK</span> ${esc(t('al.tw.on'))}</p>`;
      if (tw.alertsFailed && tw.alertsFailed.length) twHtml += `<p class="auth-small">${esc(t('al.tw.failed', { list: tw.alertsFailed.join(', ') }))}</p>`;
    }
    const ytHtml = !yt.linked
      ? `<p>${esc(t('mc.yt.notLinked'))}</p>`
      : `<p>${yt.running ? `<span class="tag ok">OK</span> ` : ''}${esc(t(yt.running ? 'al.yt.on' : 'al.yt.off'))}</p>
         ${yt.running ? '' : `<a class="gb-btn small yt" href="#multichat">${esc(t('al.yt.go'))}</a>`}`;
    $('[data-sources]').innerHTML = `
      <div class="mc-source tw"><h3><span class="link-logo">${LOGO.twitch}</span> Twitch</h3>${twHtml}</div>
      <div class="mc-source yt"><h3><span class="link-logo">${LOGO.youtube}</span> YouTube</h3>${ytHtml}</div>`;
  }

  async function loadStatus() {
    const r = await api('/api/chat/status');
    if (!r.ok) {
      $('[data-sources]').innerHTML = `<div class="notice error">${esc(errorText(r.data.error || 'offline'))}</div>`;
      return;
    }
    chat = r.data.chat;
    paused = Boolean(chat.alertsPaused);
    renderPaused();
    renderSources();
  }

  $('[data-sources]').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    b.disabled = true;
    if (b.hasAttribute('data-perm')) {
      const r = await startOAuth('twitch', 'link', { perm: 'alerts', back: 'alertas' });
      if (r.error) { show(errorText(r.error, 'twitch')); b.disabled = false; }
      return;
    }
    if (b.hasAttribute('data-enable')) {
      const r = await api('/api/alerts/twitch/enable', { method: 'POST', body: {} });
      if (!r.ok) show(errorText(r.data.error || 'offline', 'twitch'));
      else if (r.data.failed && r.data.failed.length) show(t('al.tw.failed', { list: r.data.failed.join(', ') }));
      await loadStatus();
    }
  });

  // ---------------------------------------------------------------- tempo real
  dashRealtime(box, (m) => {
    if (m.t === 'event') view.event(m.e);
    else if (m.t === 'alertctl') {
      paused = Boolean(m.paused);
      renderPaused();
      view.channel(m);
    } else if (m.t === 'status' && chat && m.status) {
      if (m.status.youtube) Object.assign(chat.youtube, m.status.youtube);
      renderSources();
    }
  });

  onLeavePage(() => {
    ro.disconnect();
    view.destroy();
  });

  renderTabs();
  renderType();
  await loadStatus();
}
