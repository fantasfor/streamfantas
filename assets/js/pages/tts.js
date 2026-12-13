// 0.10.0: página TTS. Espectadores pagam com pontos para o OBS falar uma mensagem (!tts texto),
// a voz padrão de tudo que fala e um teste de voz (aqui no navegador e no OBS).
import { mountObsBar } from './obs-bar.js';
import { t, getLang } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { TTS_SPEC, cleanCmdWord } from '../widgets/settings.js';
import { TTS_VOICES, voiceLabel, speakText, loadVoiceInfo } from '../tts.js';
import { onPiper, piperCached, piperState } from '../piper.js';
import { TTS_EFFECTS, EFFECT_WORDS } from '../voice-fx.js';
import { onLeavePage } from '../page-life.js';
import {
  requireLogin, headHtml, noticer, loadSettings, autoSaver, formHtml, readField, applyDeps, dashRealtime,
} from './live-common.js';

const GROUPS = {
  chat: ['enabled', 'command', 'cost', 'who', 'viewerVoice', 'viewerEffect'],
  voice: ['voice', 'effect', 'volume', 'rate', 'maxChars', 'showText'],
  wait: ['cooldown', 'userCooldown'],
};
const DEPS = { viewerEffect: (o) => o.enabled, viewerVoice: (o) => o.enabled, cost: (o) => o.enabled, who: (o) => o.enabled, command: (o) => o.enabled };

export async function initTtsPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'tts.title', 'tts.needLogin', () => initTtsPage(root));
  if (!me) return;
  const settings = await loadSettings();
  box.innerHTML = headHtml('tts.title', 'tts.lead');
  const show = noticer(box);
  mountObsBar(box, { types: ['alert'], template: 'alerts', name: t('al.overlayName'), show });
  if (settings.error) {
    show(errorText(settings.error));
    return;
  }
  const tts = settings.tts;
  const unit = (settings.points && settings.points.name) || 'pontos';
  const lang = getLang();
  const vi = await loadVoiceInfo(); // 0.10.5: vozes com nome (Azure) só com a chave no servidor
  const online = TTS_VOICES.filter((v) => v.id.startsWith('g:') || (v.az && vi.azure));
  const local = TTS_VOICES.filter((v) => v.pp); // 0.10.6: vozes Piper

  box.insertAdjacentHTML('beforeend', `
    <div class="lv-grid">
      <div class="lv-col">
        <div class="panel">
          <div class="lv-row lv-between"><h2>${esc(t('tts.chat'))}</h2><span class="ed-save" data-save-state></span></div>
          <p class="auth-small">${esc(t('tts.chatHint', { unit }))}</p>
          <div data-form>${formHtml('tts.f', TTS_SPEC, tts, GROUPS.chat)}</div>
          <p class="auth-small" data-points-off hidden>${esc(t('tts.pointsOff'))}</p>
          <p class="notice error" data-clash hidden></p>
        </div>
        <div class="panel">
          <h2>${esc(t('tts.voice'))}</h2>
          <div data-form>${formHtml('tts.f', TTS_SPEC, tts, GROUPS.voice)}</div>
          <p class="auth-small">${esc(t('tts.voiceHint'))}</p>
        </div>
        <div class="panel">
          <h2>${esc(t('tts.wait'))}</h2>
          <div data-form>${formHtml('tts.f', TTS_SPEC, tts, GROUPS.wait)}</div>
        </div>
      </div>
      <div class="lv-col lv-wide">
        <div class="panel">
          <h2>${esc(t('tts.test'))}</h2>
          <label class="ed-field ed-wide"><span>${esc(t('tts.testText'))}</span>
            <input type="text" data-test-text maxlength="300" value="${esc(t('tts.sample'))}"></label>
          <div class="lv-row">
            <button type="button" class="gb-btn small" data-test-here>${esc(t('tts.testHere'))}</button>
            <button type="button" class="gb-btn small primary" data-test-obs>${esc(t('tts.testObs'))}</button>
          </div>
          <p class="auth-small">${esc(t('tts.testHint'))}</p>
        </div>
        <div class="panel">
          <h2>${esc(t('tts.ppTitle'))}</h2>
          <p class="auth-small">${esc(t('tts.ppHint'))}</p>
          <div class="tts-voices">
            ${local.map((v) => `n              <div class="tts-voice" data-pp="${esc(v.id)}">
                <span><strong>${esc(voiceLabel(v.id, lang))}</strong><br><code>${esc(tts.command)} ${esc(v.word)} ...</code><br>
                  <span class="pp-meta">${esc(t('tts.ppSize', { m: v.mb }))} · ${esc(t('tts.ppLic', { l: v.lic }))} <span data-pp-saved hidden>· ${esc(t('tts.ppSaved'))}</span></span>
                  <span class="pp-prog" hidden><span></span></span></span>
                <button type="button" class="gb-btn small" data-hear="${esc(v.id)}" aria-label="${esc(t('tts.hear', { n: voiceLabel(v.id, lang) }))}">▶</button>
              </div>`).join('')}
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('tts.voices'))}</h2>
          <p class="auth-small">${esc(t('tts.voicesHint', { cmd: tts.command }))}</p>
          <div class="tts-voices">
            ${online.map((v) => `
              <div class="tts-voice">
                <span><strong>${esc(voiceLabel(v.id, lang))}</strong><br><code>${esc(tts.command)} ${esc(v.word)} ...</code></span>
                <button type="button" class="gb-btn small" data-hear="${esc(v.id)}" aria-label="${esc(t('tts.hear', { n: voiceLabel(v.id, lang) }))}">▶</button>
              </div>`).join('')}
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('tts.fx'))}</h2>
          <p class="auth-small">${esc(t('tts.fxHint', { cmd: tts.command }))}</p>
          <div class="tts-voices">
            ${TTS_EFFECTS.filter((x) => x !== 'none').map((x) => `
              <div class="tts-voice">
                <span><strong>${esc(t(`tts.f.effect.${x}`))}</strong><br><code>${esc(tts.command)} ${esc(Object.keys(EFFECT_WORDS).find((w) => EFFECT_WORDS[w] === x))} ...</code></span>
                <button type="button" class="gb-btn small" data-hear-fx="${esc(x)}" aria-label="${esc(t('tts.hear', { n: t(`tts.f.effect.${x}`) }))}">▶</button>
              </div>`).join('')}
          </div>
        </div>
        <div class="panel">
          <h2>${esc(t('tts.where'))}</h2>
          <ul class="lv-cmds">
            <li>${esc(t('tts.where1'))}</li>
            <li>${esc(t('tts.where2'))}</li>
            <li>${esc(t('tts.where3'))}</li>
          </ul>
          <p class="auth-small">${esc(t('tts.privacy'))}</p>
        </div>
      </div>
    </div>`);

  const $ = (s) => box.querySelector(s);
  dashRealtime(box, () => {}); // só o aviso "conectado" do topo
  const saver = autoSaver('tts', () => tts, $('[data-save-state]'), show);
  const deps = () => {
    applyDeps(box, DEPS, tts);
    $('[data-points-off]').hidden = !(tts.enabled && tts.cost > 0 && settings.points && !settings.points.enabled);
    // 0.10.7: item da loja com o mesmo comando do TTS
    const clash = settings.points && tts.enabled ? (settings.points.store || []).find((i) => i.enabled && i.command === cleanCmdWord(tts.command, '!tts')) : null;
    $('[data-clash]').hidden = !clash;
    $('[data-clash]').textContent = clash ? t('tts.clash', { n: clash.name, c: clash.command }) : '';
  };
  deps();
  box.querySelectorAll('[data-form]').forEach((f) => f.addEventListener('input', (ev) => {
    if (readField(ev.target, TTS_SPEC, tts)) {
      if (ev.target.dataset.k === 'command') { deps(); return; } // o servidor limpa (minúsculas, com !) ao gravar
      deps();
      saver.schedule();
    }
  }));
  box.querySelectorAll('[data-form] [data-k="command"]').forEach((i) => i.addEventListener('change', () => {
    let v = String(i.value || '').trim().toLowerCase().split(/\s+/)[0] || '!tts';
    if (!v.startsWith('!')) v = `!${v}`;
    i.value = v;
    tts.command = v;
    saver.schedule();
  }));

  let playing = null;
  const hear = async (text, voice, fx) => {
    if (playing) playing.stop();
    const h = speakText(text, voice, tts.volume / 100, tts.rate, fx ?? tts.effect); // 0.10.4: com a velocidade escolhida
    playing = h;
    await h.done;
    if (h.failed && playing === h) show(t('tts.fail')); // 0.10.1: antes ficava mudo sem dizer nada
  };
  // 0.10.6: progresso e "guardada" em cada voz local
  const ppCard = (id) => box.querySelector(`[data-pp="${CSS.escape(id)}"]`);
  const markSaved = (id) => { const c = ppCard(id); if (c) c.querySelector('[data-pp-saved]').hidden = false; };
  for (const v of local) {
    if ((piperState.get(v.id) || {}).state === 'ready') markSaved(v.id);
    else piperCached(v).then((yes) => { if (yes) markSaved(v.id); });
  }
  const offPiper = onPiper((s) => {
    const c = ppCard(s.voice);
    if (!c) return;
    const prog = c.querySelector('.pp-prog');
    prog.hidden = s.state !== 'loading';
    if (s.total) prog.firstElementChild.style.width = `${Math.round((s.loaded / s.total) * 100)}%`;
    if (s.state === 'ready') markSaved(s.voice);
  });
  onLeavePage(() => { if (playing) playing.stop(); offPiper(); });
  $('[data-test-here]').addEventListener('click', () => hear($('[data-test-text]').value || t('tts.sample'), tts.voice));
  box.querySelectorAll('[data-hear]').forEach((b) => b.addEventListener('click', () => hear(t('tts.sample'), b.dataset.hear)));
  // 0.10.4: ouvir cada efeito na voz padrão
  box.querySelectorAll('[data-hear-fx]').forEach((b) => b.addEventListener('click', () => hear(t('tts.sample'), tts.voice, b.dataset.hearFx)));
  $('[data-test-obs]').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    await saver.flush();
    const r = await api('/api/test-event', { method: 'POST', body: { type: 'tts', text: $('[data-test-text]').value, voice: tts.voice, rate: tts.rate, effect: tts.effect } });
    ev.target.disabled = false;
    if (!r.ok) show(errorText(r.data.error || 'offline'));
    else show(t('tts.testSent'), 'ok');
  });
}
