// Envio de arquivos do computador (Fase 6): botão ao lado dos campos de link de imagem e de som.
// O arquivo vai para o servidor (Durable Object do canal) e o campo recebe o endereço dele.
// Também abre "Meus arquivos" para escolher um que já foi enviado.
import { t } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';

const ACCEPT = {
  image: 'image/png,image/jpeg,image/gif,image/webp',
  audio: 'audio/mpeg,audio/ogg,audio/wav,audio/x-wav,.mp3,.ogg,.wav',
  // 0.10.0: imagem ou vídeo (alertas)
  visual: 'image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,.mp4,.webm',
};
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO = 20 * 1024 * 1024; // 0.10.0

/** Botões que vão logo depois do campo de link. */
export function mediaButtonsHtml(media) {
  if (!ACCEPT[media]) return '';
  return `<span class="md-btns">
    <button type="button" class="gb-btn small" data-upload="${media}">${esc(t('md.upload'))}</button>
    <button type="button" class="gb-btn small" data-library="${media}">${esc(t('md.library'))}</button>
  </span>`;
}

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const isImage = (f) => ['png', 'jpg', 'gif', 'webp'].includes(f.ext);
const isVideo = (f) => ['mp4', 'webm'].includes(f.ext);
const isAudio = (f) => !isImage(f) && !isVideo(f);
/** Quais arquivos aparecem em "Meus arquivos" para cada tipo de campo. */
const FITS = { image: isImage, audio: isAudio, visual: (f) => isImage(f) || isVideo(f) };

/** Põe o endereço no campo e avisa o formulário (como se a pessoa tivesse digitado). */
function setField(input, url) {
  input.value = url;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Campo de link que fica junto do botão (o input irmão dentro do mesmo rótulo). */
function fieldFor(btn) {
  const label = btn.closest('label, .ed-field');
  return label && label.querySelector('input[type="url"], input[type="text"]');
}

export async function uploadFile(file) {
  const video = /^video\//.test(file.type) || /\.(mp4|webm)$/i.test(file.name);
  if (file.size > (video ? MAX_VIDEO : MAX_BYTES)) return { ok: false, error: 'file_too_big' };
  const bytes = await file.arrayBuffer();
  const r = await api(`/api/media/upload?name=${encodeURIComponent(file.name.slice(0, 120))}`, { method: 'POST', raw: bytes });
  return r.ok ? { ok: true, file: r.data.file } : { ok: false, error: r.data.error || 'offline' };
}

/**
 * Liga os botões [data-upload] / [data-library] dentro de root (delegação: vale para formulários redesenhados).
 * show(texto, tipo) mostra avisos.
 */
export function wireMediaButtons(root, show) {
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.hidden = true;
  root.appendChild(picker);
  let target = null;

  picker.addEventListener('change', async () => {
    const file = picker.files && picker.files[0];
    picker.value = '';
    if (!file || !target) return;
    const input = target;
    show(t('md.sending', { n: file.name }), 'ok');
    const r = await uploadFile(file);
    if (!r.ok) { show(errorText(r.error)); return; }
    setField(input, r.file.url);
    show(t('md.sent', { n: r.file.name }), 'ok');
  });

  root.addEventListener('click', async (ev) => {
    const up = ev.target.closest('[data-upload]');
    const lib = ev.target.closest('[data-library]');
    if (up) {
      target = fieldFor(up);
      if (!target) return;
      picker.accept = ACCEPT[up.dataset.upload] || '';
      picker.click();
    } else if (lib) {
      const input = fieldFor(lib);
      if (input) openLibrary(lib.dataset.library, (url) => setField(input, url), show);
    }
  });
}

/** Janela "Meus arquivos": escolher, enviar mais ou apagar. */
export async function openLibrary(media, onPick, show) {
  const dlg = document.createElement('dialog');
  dlg.className = 'md-dialog';
  dlg.setAttribute('aria-label', t('md.library'));
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener('close', () => dlg.remove());

  async function render() {
    const r = await api('/api/media');
    if (!r.ok) {
      dlg.innerHTML = `<p>${esc(errorText(r.data.error || 'offline'))}</p><button type="button" class="gb-btn" data-close>${esc(t('md.close'))}</button>`;
      return;
    }
    const files = r.data.files.filter((f) => !media || !FITS[media] || FITS[media](f));
    const lim = r.data.limits;
    dlg.innerHTML = `
      <div class="md-head">
        <h2>${esc(t('md.library'))}</h2>
        <button type="button" class="gb-btn small" data-close aria-label="${esc(t('md.close'))}">✕</button>
      </div>
      <p class="auth-small">${esc(t('md.usage', { used: kb(r.data.used), max: kb(lim.totalBytes), n: r.data.files.length, maxN: lim.files }))}</p>
      <p class="auth-small">${esc(t('md.rules'))}</p>
      <div class="md-grid">
        ${files.length ? files.map((f) => `
          <div class="md-item">
            ${isImage(f) ? `<img src="${esc(f.url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : isVideo(f) ? `<video src="${esc(f.url)}" muted preload="metadata" playsinline></video>` : '<span class="md-audio" aria-hidden="true">♪</span>'}
            <span class="md-name" title="${esc(f.name)}">${esc(f.name)}</span>
            <small>${esc(kb(f.size))}</small>
            <span class="md-actions">
              ${onPick ? `<button type="button" class="gb-btn small primary" data-pick="${esc(f.url)}">${esc(t('md.use'))}</button>` : ''}
              ${isAudio(f) ? `<button type="button" class="gb-btn small" data-play="${esc(f.url)}" aria-label="${esc(t('md.play'))}">▶</button>` : ''}
              <button type="button" class="gb-btn small danger" data-del="${esc(f.id)}" aria-label="${esc(t('md.delete'))}">✕</button>
            </span>
          </div>`).join('') : `<p class="auth-small">${esc(t('md.empty'))}</p>`}
      </div>`;
  }

  let audio = null;
  dlg.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-close')) close();
    else if (b.dataset.pick) { onPick(b.dataset.pick); close(); } else if (b.dataset.play) {
      if (audio) audio.pause();
      audio = new Audio(b.dataset.play);
      audio.volume = 0.6;
      audio.play().catch(() => {});
    } else if (b.dataset.del) {
      if (!window.confirm(t('md.deleteConfirm'))) return;
      const r = await api('/api/media/delete', { method: 'POST', body: { id: b.dataset.del } });
      if (!r.ok) show(errorText(r.data.error || 'offline'));
      await render();
    }
  });
  dlg.showModal();
  dlg.innerHTML = `<p>${esc(t('md.loading'))}</p>`;
  await render();
}
