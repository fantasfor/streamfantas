// Página Alertas: como cada tipo de alerta aparece (vale para todos os overlays), fila (pausar/pular),
// leitura em voz e a ligação dos avisos da Twitch (EventSub). Prévia ao vivo com o mesmo desenho do OBS.
import { mountObsBar } from './obs-bar.js';
import { speakText, voiceLabel } from '../tts.js';
import { playDefaultSound } from '../alert-sounds.js'; // 0.10.8
import { t, getLang } from '../i18n.js';
import { api, startOAuth } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { renderOverlay } from '../widgets/render.js';
import { newWidget, safeImageUrl } from '../widgets/schema.js';
import {
  ALERT_TYPES, ALERT_PLATFORM, ALERT_HAS_MESSAGE, ALERT_SPEC, ALERT_GROUPS, VARIATION_SPEC, ALERTS_GLOBAL_SPEC, MAX_VARIATIONS, MAX_ALERT_PROFILES,
  cleanBySpec, defaultAlert,
} from '../widgets/settings.js';
import { wireMediaButtons } from './media-picker.js';
import {
  requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime, createOverlay, applyLookDeps,
} from './live-common.js';
import { onLeavePage } from '../page-life.js';
import { setTip } from '../tips.js';
import { historyBar, replaceContents, syncSlider } from '../history-bar.js';

const TESTABLE = ['follow', 'sub', 'resub', 'gift', 'bits', 'raid', 'superchat', 'supersticker', 'member', 'milestone', 'redeem'];
const VALUE_HINT = { bits: 'bits', superchat: 'money', supersticker: 'money', gift: 'count', raid: 'count', sub: 'months', resub: 'months', milestone: 'months' };
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

export async function initAlertsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'al.title', 'al.needLogin', () => initAlertsPage(root));
  if (!me) return;

  const settings = await loadSettings();
  box.innerHTML = headHtml('al.title', 'al.lead');
  const show = noticer(box);
  mountObsBar(box, { types: ['alert'], template: 'alerts', name: t('al.overlayName'), show }); // 0.10.0: URL do OBS no topo
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const alerts = settings.alerts;
  if (!Array.isArray(alerts.profiles)) alerts.profiles = [];
  let prof = ''; // perfil em edição ('' = o principal)
  let type = 'follow';
  const cur = () => {
    const pr = prof && alerts.profiles.find((x) => x.id === prof);
    return pr ? pr.types : alerts.types;
  };
  let chat = null;
  let paused = false;

  // 0.10.2: sem as caixas "De onde vêm os alertas" e "Mostrar no OBS". O que pede ação da Twitch (autorizar,
  // ativar) aparece como aviso no topo só quando falta algo.
  box.insertAdjacentHTML('beforeend', `
    <div data-sources hidden></div>
    <div class="lv-grid">
      <div class="lv-col">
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
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('al.types'))}</h2>
            <div class="lv-row" data-hist><span class="ed-save" data-save-state></span></div>
          </div>
          <div class="al-split">
          <div class="al-side">
          <div class="al-profiles">
            <label class="ed-field"><span>${esc(t('al.profile'))}</span><select data-prof></select></label>
            <label class="ed-field"><span>${esc(t('al.profileName'))}</span><input type="text" maxlength="40" data-prof-name></label>
            <div class="lv-row">
              <button type="button" class="gb-btn small" data-prof-new>+ ${esc(t('al.profileNew'))}</button>
              <button type="button" class="gb-btn small" data-prof-dup>${esc(t('al.profileDup'))}</button>
              <button type="button" class="gb-btn small danger" data-prof-del>${esc(t('al.profileDel'))}</button>
            </div>
            <p class="auth-small">${esc(t('al.profileHint'))}</p>
          </div>
          <label class="ed-field al-type-pick"><span>${esc(t('ed.alertType'))}</span><select data-tabs></select></label>
          <div class="lv-row al-apply-all">
            <button type="button" class="gb-btn small" data-apply-all>${esc(t('al.applyAll'))}</button>
            <label class="ed-check"><input type="checkbox" data-apply-media> ${esc(t('al.applyAllMedia'))}</label>
          </div>
          <div class="lv-preview-wrap"><div class="lv-preview" data-preview></div></div>
          <div class="lv-row lv-test">
            <button type="button" class="gb-btn small primary" data-test>${esc(t('al.test'))}</button>
            <label class="ed-field lv-small"><span data-value-label></span><input type="number" min="1" step="1" data-test-value></label>
            <button type="button" class="gb-btn small" data-play>${esc(t('al.playSound'))}</button>
            <label class="ed-check"><input type="checkbox" data-preview-sound> ${esc(t('mg.previewSound'))}</label>
          </div>
          </div>
          <div class="al-form">
          <div data-type-form></div>
          <h3>${esc(t('al.variations'))}</h3>
          <p class="auth-small" data-var-hint hidden></p>
          <div data-variations></div>
          <button type="button" class="gb-btn small" data-add-var>+ ${esc(t('al.addVar'))}</button>
          </div>
          </div>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('alerts', () => alerts, $('[data-save-state]'), show);
  wireMediaButtons(box, show);
  // 0.10.2: desfazer / refazer / salvar
  const hist = historyBar({
    get: () => alerts,
    set: (copy) => {
      replaceContents(alerts, copy);
      if (prof && !alerts.profiles.some((x) => x.id === prof)) prof = '';
      box.querySelectorAll('[data-global] [data-k]').forEach((i) => {
        const v = alerts.global[i.dataset.k];
        if (i.type === 'checkbox') i.checked = Boolean(v); else i.value = v;
        syncSlider(i);
      });
      pushConfig();
      switchProfile(prof);
    },
    saver,
  });
  $('[data-hist]').prepend(hist.el);

  // ---------------------------------------------------------------- prévia (o mesmo desenho do OBS)
  const stage = $('[data-preview]');
  const widget = { ...newWidget('alert', 'prev1'), x: 0, y: 0, w: 1920, h: 1080 };
  // 0.10.1: "Som na prévia": o teste toca o som, o som do vídeo e a leitura em voz aqui na página
  const SOUND_KEY = 'sf.alertPreviewSound';
  let previewSound = true;
  try { previewSound = localStorage.getItem(SOUND_KEY) !== '0'; } catch (e) { /* sem localStorage */ }
  const view = renderOverlay(stage, { widgets: [widget] }, { preview: true, lang: getLang(), previewSound });
  const soundBox = $('[data-preview-sound]');
  soundBox.checked = previewSound;
  soundBox.addEventListener('change', () => {
    view.setPreviewSound(soundBox.checked);
    try { localStorage.setItem(SOUND_KEY, soundBox.checked ? '1' : '0'); } catch (e) { /* ignora */ }
  });
  const pushConfig = () => view.channel({ t: 'config', config: { alerts } });
  const showProfileInPreview = () => {
    widget.props.profile = prof;
    view.update({ widgets: [widget] });
  };
  pushConfig();
  const fit = () => {
    const w = stage.parentElement.clientWidth;
    stage.style.transform = `scale(${w / 1920})`;
    stage.parentElement.style.height = `${Math.round((w / 1920) * 1080)}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(stage.parentElement);

  // ---------------------------------------------------------------- tipos
  // 0.10.2: lista suspensa no lugar dos botões (plataforma e "desligado" no nome da opção)
  const PLATFORM_NAME = { twitch: 'Twitch', youtube: 'YouTube', both: 'Twitch + YouTube' };
  function renderTabs() {
    const sel = $('[data-tabs]');
    sel.innerHTML = ALERT_TYPES.map((k) => {
      const off = cur()[k].enabled ? '' : ` (${t('al.typeOff')})`;
      return `<option value="${k}">${esc(t(`al.type.${k}`))} · ${PLATFORM_NAME[ALERT_PLATFORM[k]]}${esc(off)}</option>`;
    }).join('');
    sel.value = type;
  }

  // ---------------------------------------------------------------- perfis (conjuntos de alertas com nome)
  function renderProfiles() {
    const sel = $('[data-prof]');
    sel.innerHTML = [`<option value="">${esc(alerts.mainName || t('al.profileMain'))}</option>`]
      .concat(alerts.profiles.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`)).join('');
    sel.value = prof;
    const pr = alerts.profiles.find((x) => x.id === prof);
    $('[data-prof-name]').value = pr ? pr.name : (alerts.mainName || t('al.profileMain'));
    $('[data-prof-del]').disabled = !pr;
    $('[data-prof-new]').disabled = alerts.profiles.length >= MAX_ALERT_PROFILES;
    $('[data-prof-dup]').disabled = alerts.profiles.length >= MAX_ALERT_PROFILES;
  }

  function switchProfile(id) {
    prof = id;
    renderProfiles();
    renderTabs();
    renderType();
    showProfileInPreview();
  }

  $('[data-prof]').addEventListener('change', (ev) => switchProfile(ev.target.value));
  $('[data-prof-name]').addEventListener('input', (ev) => {
    const name = ev.target.value.slice(0, 40);
    const pr = alerts.profiles.find((x) => x.id === prof);
    if (pr) pr.name = name || pr.name;
    else alerts.mainName = name || t('al.profileMain');
    const opt = $('[data-prof]').selectedOptions[0];
    if (opt && name) opt.textContent = name;
    saver.schedule();
  });
  function addProfile(copy) {
    if (alerts.profiles.length >= MAX_ALERT_PROFILES) return;
    const id = randomId();
    const types = copy ? structuredClone(cur()) : Object.fromEntries(ALERT_TYPES.map((k) => [k, defaultAlert(k)]));
    const base = copy ? $('[data-prof-name]').value : t('al.profileNewName');
    alerts.profiles.push({ id, name: `${base} ${alerts.profiles.length + 2}`.slice(0, 40), types });
    saver.schedule();
    switchProfile(id);
    show(t('al.profileCreated'), 'ok');
  }
  $('[data-prof-new]').addEventListener('click', () => addProfile(false));
  $('[data-prof-dup]').addEventListener('click', () => addProfile(true));
  $('[data-prof-del]').addEventListener('click', () => {
    const pr = alerts.profiles.find((x) => x.id === prof);
    if (!pr || !window.confirm(t('al.profileDelConfirm', { name: pr.name }))) return;
    alerts.profiles = alerts.profiles.filter((x) => x.id !== prof);
    saver.schedule();
    switchProfile('');
  });

  /** 0.10.5: explica qual voz o "Padrão" usa (a escolhida em "Geral e leitura em voz"). */
  function defaultVoiceText() {
    const g = alerts.global;
    const v = g.ttsVoice && g.ttsVoice !== 'auto' ? voiceLabel(g.ttsVoice, getLang()) : voiceLabel(`sys:${g.ttsLang}`, getLang());
    return t('al.voiceDefaultIs', { v });
  }

  function renderType() {
    const cfg = cur()[type];
    const hasMsg = ALERT_HAS_MESSAGE.includes(type);
    const groups = Object.entries(ALERT_GROUPS)
      .map(([g, keys]) => [g, keys.filter((k) => hasMsg || (k !== 'showMessage' && k !== 'tts'))])
      .filter(([, keys]) => keys.length);
    // 0.10.5: a frase falada e a voz dela ficam num quadro próprio, bem à vista
    const VOICE_KEYS = ['ttsText', 'ttsVoice', 'ttsRate', 'ttsEffect'];
    const voiceBox = () => `
      <div class="al-voicebox">
        <h4>${esc(t('al.voiceBox'))}</h4>
        <p class="auth-small">${esc(t('al.ttsTextHint'))}</p>
        ${formHtml('al.f', ALERT_SPEC, cfg, VOICE_KEYS)}
        <p class="auth-small" data-voice-default>${esc(defaultVoiceText())}</p>
        <button type="button" class="gb-btn small primary" data-phrase-test>▶ ${esc(t('al.ttsPhraseTest'))}</button>
      </div>`;
    $('[data-type-form]').innerHTML = `
      <p class="auth-small">${esc(t(`al.desc.${type}`))}</p>
      ${formHtml('al.f', ALERT_SPEC, cfg, ['enabled'])}
      ${groups.map(([g, keys]) => `
        <fieldset class="al-group">
          <legend>${esc(t(`al.group.${g}`))}</legend>
          ${g === 'text' ? `${formHtml('al.f', ALERT_SPEC, cfg, keys.slice(0, keys.indexOf('ttsText')))}
            <p class="auth-small">${esc(t('al.vars'))}</p>
            ${voiceBox()}
            ${formHtml('al.f', ALERT_SPEC, cfg, keys.filter((k, i) => i > keys.indexOf('ttsText') && !VOICE_KEYS.includes(k)))}`
            : formHtml('al.f', ALERT_SPEC, cfg, keys)}
          ${g === 'media' ? `<p class="auth-small">${esc(t('al.mediaHint'))}</p>
            <div class="al-defsound"><p data-def-sound></p><button type="button" class="gb-btn small" data-hear-def>▶ ${esc(t('al.defSoundHear'))}</button></div>` : ''}
        </fieldset>`).join('')}`;
    const hint = VALUE_HINT[type];
    $('[data-var-hint]').textContent = hint ? t(`al.varHint.${hint}`) : t('al.varNone');
    // 0.10.1: a explicação das variações fica no "?" do título "Variações"
    setTip($('[data-var-hint]').previousElementSibling, 'var', $('[data-var-hint]').textContent);
    $('[data-add-var]').hidden = !hint;
    $('[data-value-label]').textContent = hint ? t(`al.value.${hint}`) : '';
    $('[data-test-value]').closest('label').hidden = !hint;
    $('[data-test]').hidden = !TESTABLE.includes(type);
    renderVariations();
    renderDefSound();
    applyLookDeps($('[data-type-form]'), cfg); // 0.11.0
  }

  // 0.10.8: qual som este alerta toca (o escolhido, o padrão do tipo ou nenhum)
  function renderDefSound() {
    const cfg = cur()[type];
    const p = $('[data-def-sound]');
    if (!p) return;
    p.textContent = cfg.sound ? t('al.defSoundOwn') : cfg.noSound ? t('al.defSoundOff') : t('al.defSound', { n: t(`al.type.${type}`) });
  }

  function renderVariations() {
    const cfg = cur()[type];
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

  // 0.11.0: "Aplicar em todos": copia visual e comportamento deste tipo para os outros tipos do perfil.
  // Não copia ligado/desligado nem os textos de cada tipo; imagem e som só com a caixa marcada. Pode desfazer.
  const APPLY_SKIP = ['enabled', 'text', 'ttsText'];
  $('[data-apply-all]').addEventListener('click', () => {
    const media = $('[data-apply-media]').checked;
    const name = t(`al.type.${type}`);
    if (!window.confirm(t(media ? 'al.applyAllConfirmMedia' : 'al.applyAllConfirm', { n: name }))) return;
    hist.mark();
    const types = cur();
    const src = types[type];
    let n = 0;
    for (const [k2, cfg] of Object.entries(types)) {
      if (k2 === type || !cfg) continue;
      for (const k of Object.keys(ALERT_SPEC)) {
        if (APPLY_SKIP.includes(k) || (!media && ALERT_GROUPS.media.includes(k))) continue;
        cfg[k] = src[k];
      }
      n += 1;
    }
    changed();
    hist.mark();
    const note = box.querySelector('.lv-notice');
    note.innerHTML = `<div class="notice ok" role="status">${esc(t('al.applyAllDone', { n, name }))} <button type="button" class="gb-btn small" data-apply-undo>${esc(t('al.applyAllUndo'))}</button></div>`;
    note.querySelector('[data-apply-undo]').addEventListener('click', () => {
      hist.back();
      note.innerHTML = '';
      show(t('al.applyAllUndone'), 'ok');
    });
  });

  $('[data-tabs]').addEventListener('change', (ev) => {
    type = ev.target.value;
    renderType();
  });

  $('[data-type-form]').addEventListener('input', (ev) => {
    if (!readField(ev.target, ALERT_SPEC, cur()[type])) return;
    if (ev.target.dataset.k === 'enabled') renderTabs();
    if (ev.target.dataset.k === 'sound' || ev.target.dataset.k === 'noSound') renderDefSound();
    applyLookDeps($('[data-type-form]'), cur()[type]); // 0.11.0
    changed();
  });
  $('[data-type-form]').addEventListener('change', (ev) => {
    // texto vazio volta ao padrão quando sai do campo
    if (ev.target.dataset.k === 'text' && !cur()[type].text.trim()) {
      cur()[type].text = defaultAlert(type).text;
      ev.target.value = cur()[type].text;
      changed();
    }
  });

  $('[data-variations]').addEventListener('input', (ev) => {
    const row = ev.target.closest('[data-var]');
    if (!row) return;
    const v = cur()[type].variations[Number(row.dataset.var)];
    if (!readField(ev.target, VARIATION_SPEC, v)) return;
    changed();
  });
  $('[data-variations]').addEventListener('change', (ev) => {
    if (ev.target.dataset.k === 'min') {
      cur()[type].variations.sort((a, b) => a.min - b.min);
      renderVariations();
    }
  });
  $('[data-variations]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-del-var]');
    if (!b) return;
    cur()[type].variations.splice(Number(b.dataset.delVar), 1);
    renderVariations();
    changed();
  });
  $('[data-add-var]').addEventListener('click', () => {
    const list = cur()[type].variations;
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
    const cfg = cur()[type];
    if (!safeImageUrl(cfg.sound)) {
      show(t('al.noSound'), 'ok');
      return;
    }
    const a = new Audio(cfg.sound);
    a.volume = cfg.volume / 100;
    a.play().catch(() => show(t('al.soundFail')));
  });
  // 0.10.1: para o teste anterior antes de tocar de novo (antes, trocar a voz e clicar de novo às vezes
  // ficava mudo: a fala anterior travava a fila do navegador) e avisa se a voz online não respondeu
  let ttsPlaying = null;
  $('[data-tts-test]').addEventListener('click', async () => {
    const g = alerts.global;
    const voice = g.ttsVoice && g.ttsVoice !== 'auto' ? g.ttsVoice : `sys:${g.ttsLang}`;
    if (voice.startsWith('sys:') && !('speechSynthesis' in window)) {
      show(t('al.ttsNo'));
      return;
    }
    if (ttsPlaying) ttsPlaying.stop();
    const h = speakText(t('al.ttsSample'), voice, g.ttsVolume / 100, g.ttsRate, g.ttsEffect);
    ttsPlaying = h;
    await h.done;
    if (h.failed && ttsPlaying === h) show(t('al.ttsFail'));
  });
  // 0.10.4: ouvir a frase falada do alerta, na voz e velocidade dela (variáveis com valores de exemplo)
  $('[data-type-form]').addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-hear-def]')) { playDefaultSound(type, cur()[type].volume ?? 70); return; } // 0.10.8
    if (!ev.target.closest('[data-phrase-test]')) return;
    const g = alerts.global;
    const cfg = cur()[type];
    const sample = { nome: 'Ana_Plays', name: 'Ana_Plays' };
    const text = String(cfg.ttsText || '').replace(/\{(\w+)\}/g, (m, k) => sample[k] || '5').trim();
    if (!text) { show(t('al.ttsPhraseEmpty')); return; }
    const own = cfg.ttsVoice && cfg.ttsVoice !== 'default' ? cfg.ttsVoice : '';
    const voice = own || (g.ttsVoice && g.ttsVoice !== 'auto' ? g.ttsVoice : `sys:${g.ttsLang}`);
    if (ttsPlaying) ttsPlaying.stop();
    const fx = cfg.ttsEffect && cfg.ttsEffect !== 'default' ? cfg.ttsEffect : g.ttsEffect; // 0.10.4
    const h = speakText(text, voice, g.ttsVolume / 100, cfg.ttsRate, fx);
    ttsPlaying = h;
    await h.done;
    if (h.failed && ttsPlaying === h) show(t('al.ttsFail'));
  });
  onLeavePage(() => { if (ttsPlaying) ttsPlaying.stop(); });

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

  // ---------------------------------------------------------------- Twitch: aviso só quando falta algo (0.10.2)
  function renderSources() {
    const tw = chat.twitch;
    const el = $('[data-sources]');
    let html = '';
    if (tw.linked && !tw.canAlerts) {
      html = `<span>${LOGO.twitch} ${esc(t('al.tw.needPerm'))}</span>
        <button type="button" class="gb-btn small tw" data-perm>${esc(t('al.tw.authorize'))}</button>`;
    } else if (tw.linked && !tw.alertsEnabled && tw.auto === 'error') { // 0.10.7: liga sozinho; botão só se a Twitch falhou
      html = `<span>${LOGO.twitch} ${esc(t('al.tw.offShort'))}</span>
        <button type="button" class="gb-btn small tw" data-enable>${esc(t('al.tw.enable'))}</button>`;
    } else if (tw.linked && tw.alertsFailed && tw.alertsFailed.length) {
      html = `<span>${LOGO.twitch} ${esc(t('al.tw.failed', { list: tw.alertsFailed.join(', ') }))}</span>`;
    }
    el.className = html ? 'notice al-tw-action' : '';
    el.innerHTML = html;
    el.hidden = !html;
  }

  async function loadStatus() {
    const r = await api('/api/chat/status');
    if (!r.ok) {
      show(errorText(r.data.error || 'offline'));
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

  renderProfiles();
  renderTabs();
  renderType();
  await loadStatus();
}
