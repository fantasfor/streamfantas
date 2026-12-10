// Página Moderação: palavras proibidas (viram *** nos alertas, na leitura em voz e, se quiser, no chat)
// e espectadores bloqueados (sem alerta, sem pontos e, se quiser, fora do chat do overlay).
import { t } from '../i18n.js';
import { esc, errorText } from '../util.js';
import { MOD_SPEC, DEFAULT_BANNED, censor } from '../widgets/settings.js';
import { requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, dashRealtime } from './live-common.js';

export async function initModerationPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'md.title', 'md.needLogin', () => initModerationPage(root));
  if (!me) return;
  const settings = await loadSettings();
  box.innerHTML = headHtml('md.title', 'md.lead');
  const show = noticer(box);
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const mod = settings.moderation;

  box.insertAdjacentHTML('beforeend', `
    <div class="panel">
      <div class="lv-row lv-between"><h2>${esc(t('md.lists'))}</h2><span class="ed-save" data-save-state></span></div>
      <div data-form>${formHtml('md.f', MOD_SPEC, mod)}</div>
      <p class="auth-small">${esc(t('md.listHint'))}</p>
      <button type="button" class="gb-btn small" data-defaults>${esc(t('md.defaults'))}</button>
    </div>
    <div class="panel">
      <h2>${esc(t('md.try'))}</h2>
      <label class="ed-field ed-wide"><span>${esc(t('md.tryLabel'))}</span><input type="text" data-try maxlength="200"></label>
      <p data-try-out class="lv-try"></p>
    </div>`);

  const $ = (s) => box.querySelector(s);
  const saver = autoSaver('moderation', () => mod, $('[data-save-state]'), show);
  const tryOut = () => {
    const v = $('[data-try]').value;
    $('[data-try-out]').textContent = v ? censor(v, mod.bannedWords) : '';
  };

  $('[data-form]').addEventListener('input', (ev) => {
    if (!readField(ev.target, MOD_SPEC, mod)) return;
    tryOut();
    saver.schedule();
  });
  $('[data-try]').addEventListener('input', tryOut);
  $('[data-defaults]').addEventListener('click', () => {
    if (!window.confirm(t('md.confirmDefaults'))) return;
    mod.bannedWords = [...new Set([...mod.bannedWords, ...DEFAULT_BANNED])];
    $('[data-form] [data-k="bannedWords"]').value = mod.bannedWords.join('\n');
    tryOut();
    saver.schedule();
  });

  dashRealtime(box, () => {});
}
