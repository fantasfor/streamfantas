// Página Minigames (Fase 4): os três modos com bots (10, 50, 100 ou 200), comando do chat simulado e prévia
// com o mesmo desenho do OBS. O sorteio de verdade com minigame se faz na página Sorteio.
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { newWidget } from '../widgets/schema.js';
import { keepChannel, replayChannel } from '../widgets/render.js';
import { requireLogin, headHtml, noticer, dashRealtime, createOverlay } from './live-common.js';
import { previewStage } from './sorteio.js';

const MODES = ['arena', 'shooter', 'race'];

export async function initMinigamesPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'mg.title', 'mg.needLogin', () => initMinigamesPage(root));
  if (!me) return;
  box.innerHTML = headHtml('mg.title', 'mg.lead');
  const show = noticer(box);
  let bots = 10;

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        ${MODES.map((m) => `
          <div class="panel">
            <h2>${esc(t(`gw.mode.${m}`))}</h2>
            <p>${esc(t(`mg.about.${m}`))}</p>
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
          <div class="lv-preview-wrap"><div class="lv-preview" data-preview></div></div>
          <p class="auth-small">${esc(t('mg.fair'))}</p>
          <button type="button" class="gb-btn" data-create>${esc(t('gw.create'))}</button>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const channel = {};
  const view = previewStage($('[data-preview]'), [{ ...newWidget('minigame', 'mg1'), x: 0, y: 0 }]);

  $('[data-bots]').addEventListener('change', (ev) => { bots = Number(ev.target.value); });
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
    if (b.dataset.run) await act({ action: 'test-game', mode: b.dataset.run, bots });
    else if (b.hasAttribute('data-input')) await act({ action: 'test-input' });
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
