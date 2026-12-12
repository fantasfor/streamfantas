// Página Minigames (Fase 4): os três modos com bots (10, 50, 100 ou 200), comando do chat simulado e prévia
// com o mesmo desenho do OBS. O sorteio de verdade com minigame se faz na página Sorteio.
// 0.7.0: arena de tiro com "último sobrevivente" ou "mais abates" (tempo), e som na prévia com volume.
import { t, getLang } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { newWidget } from '../widgets/schema.js';
import { renderOverlay, keepChannel, replayChannel } from '../widgets/render.js';
import { requireLogin, headHtml, noticer, dashRealtime, createOverlay, pageTabsHtml, GIVEAWAY_TABS } from './live-common.js';
import { mountObsBar } from './obs-bar.js';
import { onLeavePage } from '../page-life.js';
import { SHOOTER_WIN, SHOOTER_TIME } from '../games/logic.js';

const MODES = ['arena', 'shooter', 'race'];
const SOUND_KEY = 'ovl.mgSound';
const TIMES = [60, 90, 120, 180, 300];

function loadSound() {
  try {
    const o = JSON.parse(localStorage.getItem(SOUND_KEY) || '{}');
    return { sound: o.sound !== false, volume: Number.isFinite(o.volume) ? Math.max(0, Math.min(100, o.volume)) : 50 };
  } catch (e) { return { sound: true, volume: 50 }; }
}
function saveSound(o) {
  try { localStorage.setItem(SOUND_KEY, JSON.stringify(o)); } catch (e) { /* sem armazenamento */ }
}

export async function initMinigamesPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'mg.title', 'mg.needLogin', () => initMinigamesPage(root));
  if (!me) return;
  box.innerHTML = headHtml('gw.title', 'mg.lead') + pageTabsHtml('gw.tabs', GIVEAWAY_TABS, '#sorteio?aba=jogos');
  const show = noticer(box);
  mountObsBar(box, { types: ['giveaway', 'minigame'], template: 'giveaway', name: t('gw.overlayName'), show }); // 0.10.0: URL do OBS no topo
  let bots = 10;
  const snd = loadSound();

  const shooterOpts = `
    <div class="lv-row">
      <label class="ed-field"><span>${esc(t('gw.f.shooterWin'))}</span>
        <select data-win>${SHOOTER_WIN.map((w) => `<option value="${w}">${esc(t(`gw.f.shooterWin.${w}`))}</option>`).join('')}</select></label>
      <label class="ed-field" data-time-box hidden><span>${esc(t('mg.time'))}</span>
        <select data-time>${TIMES.map((s) => `<option value="${s}"${s === SHOOTER_TIME.def ? ' selected' : ''}>${esc(t('mg.timeOpt', { m: s / 60 }))}</option>`).join('')}</select></label>
    </div>`;

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        ${MODES.map((m) => `
          <div class="panel">
            <h2>${esc(t(`gw.mode.${m}`))}</h2>
            <p>${esc(t(`mg.about.${m}`))}</p>
            ${m === 'shooter' ? shooterOpts : ''}
            <button type="button" class="gb-btn primary small" data-run="${m}">${esc(t('mg.run'))}</button>
          </div>`).join('')}
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <div class="lv-row lv-between">
            <h2>${esc(t('gw.preview'))}</h2>
            <div class="lv-row">
              <label class="ed-field"><span>${esc(t('mg.bots'))}</span>
                <select data-bots>${[10, 50, 100, 200].map((n) => `<option value="${n}">${n}</option>`).join('')}</select></label>
              <button type="button" class="gb-btn small" data-input>${esc(t('gw.testInput'))}</button>
              <button type="button" class="gb-btn small danger" data-cancel>${esc(t('mg.stop'))}</button>
            </div>
          </div>
          <div class="lv-row">
            <label class="ed-check"><input type="checkbox" data-sound${snd.sound ? ' checked' : ''}> ${esc(t('mg.previewSound'))}</label>
            <label class="ed-field"><span>${esc(t('p.volume'))}</span>
              <input type="range" min="0" max="100" step="5" value="${snd.volume}" data-volume aria-label="${esc(t('p.volume'))}"></label>
          </div>
          <div class="lv-preview-wrap"><div class="lv-preview" data-preview></div></div>
          <p class="auth-small">${esc(t('mg.fair'))}</p>
          <p class="auth-small">${esc(t('mg.soundHint'))}</p>
          <button type="button" class="gb-btn" data-create>${esc(t('gw.create'))}</button>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const channel = {};
  // prévia 1920x1080 reduzida, com o mesmo desenho do OBS e com som (só aqui)
  const stage = $('[data-preview]');
  const widget = () => ({ ...newWidget('minigame', 'mg1'), x: 0, y: 0 });
  const withSound = () => { const w = widget(); w.props = { ...w.props, sound: snd.sound, volume: snd.volume }; return w; };
  const view = renderOverlay(stage, { widgets: [withSound()] }, { preview: true, lang: getLang(), previewSound: true });
  const fit = () => {
    const w = stage.parentElement.clientWidth;
    stage.style.transform = `scale(${w / 1920})`;
    stage.parentElement.style.height = `${Math.round((w / 1920) * 1080)}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(stage.parentElement);
  onLeavePage(() => { ro.disconnect(); view.destroy(); });
  const applySound = () => { saveSound(snd); view.update({ widgets: [withSound()] }); };

  $('[data-bots]').addEventListener('change', (ev) => { bots = Number(ev.target.value); });
  $('[data-win]').addEventListener('change', (ev) => { $('[data-time-box]').hidden = ev.target.value !== 'kills'; });
  $('[data-sound]').addEventListener('change', (ev) => { snd.sound = ev.target.checked; applySound(); });
  $('[data-volume]').addEventListener('input', (ev) => { snd.volume = Number(ev.target.value); applySound(); });
  async function act(body) {
    show('');
    const r = await api('/api/giveaway/action', { method: 'POST', body });
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    return r.ok;
  }
  box.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    b.disabled = true;
    if (b.dataset.run) {
      const body = { action: 'test-game', mode: b.dataset.run, bots };
      if (b.dataset.run === 'shooter') { body.win = $('[data-win]').value; body.time = Number($('[data-time]').value); }
      await act(body);
    } else if (b.hasAttribute('data-input')) await act({ action: 'test-input' });
    else if (b.hasAttribute('data-cancel')) await act({ action: 'cancel', onlyGame: true });
    else if (b.hasAttribute('data-create')) await createOverlay('giveaway', t('gw.overlayName'), show);
    b.disabled = false;
  });

  dashRealtime(box, (m) => {
    if (['game', 'gameInput', 'gameEnd', 'config'].includes(m.t)) {
      keepChannel(channel, m);
      view.channel(m);
    }
    if (m.t === 'hello') for (const x of replayChannel(channel)) view.channel(x);
  });
}
