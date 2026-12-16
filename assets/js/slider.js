// 0.10.1: ajustes em % (opacidade, volume, tamanho em %) viram uma barra de arrastar com o valor ao lado.
// Usado pelos formulários das páginas (live-common.js) e pelo painel do editor (editor.js).
import { esc } from './util.js';

/** O campo é em %? (o texto do rótulo tem "%", ou o nome é opacidade/volume, de 0 a 100) */
export function isPctField(key, spec, label) {
  if (!spec || spec.type !== 'number') return false;
  if (spec.pct || spec.unit) return true; // 0.11.0: unit = barra com outra unidade (ex.: 'px')
  if (/%/.test(String(label || ''))) return true;
  return /(opacity|volume)$/i.test(key) && spec.min === 0 && spec.max === 100;
}

/** Barra de arrastar + valor. attrs: atributos do input (ex.: 'data-k="volume"'). */
export function sliderHtml({ id, attrs, value, spec, label }) {
  const v = Number(value);
  return `<label class="ed-field ed-slider"><span>${label}</span>
    <span class="ed-slider-row"><input type="range" id="${esc(id)}" ${attrs} value="${esc(Number.isFinite(v) ? v : spec.def)}" min="${spec.min}" max="${spec.max}" step="${spec.step || 1}">
    <output for="${esc(id)}" class="ed-slider-val" data-unit="${esc(spec.unit || '%')}">${esc(Number.isFinite(v) ? v : spec.def)}${esc(spec.unit ? ` ${spec.unit}` : '%')}</output></span></label>`;
}

// o valor ao lado acompanha a barra (um único ouvinte para o site todo)
if (globalThis.document) {
  document.addEventListener('input', (ev) => {
    const r = ev.target;
    if (!(r instanceof HTMLInputElement) || r.type !== 'range') return;
    const out = r.parentElement && r.parentElement.querySelector('.ed-slider-val');
    if (out) out.textContent = out.dataset.unit && out.dataset.unit !== '%' ? `${r.value} ${out.dataset.unit}` : `${r.value}%`;
  }, true);
}
