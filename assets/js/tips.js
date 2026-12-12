// 0.10.0: dicas em "?". Os textos de ajuda das caixas (p.auth-small e o texto logo abaixo do título) saem da
// página e vão para um botão "?" ao lado do título mais próximo. A dica aparece ao passar o mouse, com o foco
// do teclado ou ao tocar (celular). Esc fecha. O texto continua no HTML (leitor de tela lê ao abrir).
import { t } from './i18n.js';

const CONTAINERS = '.panel, fieldset, .mc-source, .page-head';
const SKIP = '.editor-page, .prose, .ed-panel, .tip-pop, .need-login, [data-no-tips]';
const HEADS = ['H1', 'H2', 'H3', 'LEGEND'];
let seq = 0;

function isStatic(p) {
  if (p.tagName !== 'P' || p.hidden || p.id) return false;
  for (const a of p.attributes) if (a.name.startsWith('data-')) return false;
  if (p.querySelector('a, button, input, select, textarea, [data-k]')) return false;
  if (p.className && !p.classList.contains('auth-small')) return false;
  return p.textContent.trim().length > 0;
}

/** Título do bloco: o mais próximo antes do parágrafo, no mesmo pai (ou o h2 dentro de uma linha de cabeçalho). */
function headingFor(p) {
  let n = p.previousElementSibling;
  while (n) {
    if (HEADS.includes(n.tagName)) return n;
    if (n.classList.contains('lv-row')) {
      const h = n.querySelector(':scope > h2, :scope > h3');
      if (h) return h;
    }
    n = n.previousElementSibling;
  }
  return null;
}

function tipFor(head) {
  let tip = head.querySelector(':scope > .tip');
  if (tip) return tip.querySelector('.tip-pop');
  const id = `tip-${++seq}`;
  const label = head.textContent.trim().replace(/\s+/g, ' ').slice(0, 60);
  tip = document.createElement('span');
  tip.className = 'tip';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'tip-btn';
  btn.textContent = '?';
  btn.setAttribute('aria-label', t('tip.open', { t: label }));
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', id);
  const pop = document.createElement('span');
  pop.className = 'tip-pop';
  pop.id = id;
  pop.setAttribute('role', 'note');
  pop.hidden = true;
  tip.append(btn, pop);
  // o "?" fica antes do selo de tempo real no h1 (o selo continua no fim)
  const pill = head.querySelector(':scope > .rt-pill');
  if (pill) head.insertBefore(tip, pill); else head.appendChild(tip);
  return pop;
}

/** 0.10.1: título da página onde a caixa está. */
function pageHeading(box) {
  const page = box.closest('section, #lv-root, #mc-root') || document;
  return page.querySelector('.page-head h1');
}

/**
 * 0.10.1: dica que muda com a página (ex.: explicação do modo escolhido). key separa as dicas do mesmo título;
 * texto vazio esconde.
 */
export function setTip(head, key, text) {
  if (!head) return;
  const pop = tipFor(head);
  let q = pop.querySelector(`[data-tip-key="${key}"]`);
  if (!q) {
    q = document.createElement('p');
    q.dataset.tipKey = key;
    pop.appendChild(q);
  }
  q.textContent = text || '';
  q.hidden = !text;
}

/** 0.10.1: título da caixa (o primeiro h2/h3 dela, mesmo dentro da linha de cabeçalho). */
function boxHeading(box) {
  return box.querySelector(':scope > h2, :scope > h3, :scope > legend, :scope > .lv-row > h2, :scope > .lv-row > h3, :scope > h1');
}

export function tipify(root) {
  if (!root) return;
  // 0.10.1: textos de ajuda (p.auth-small) dentro de blocos internos da caixa (ex.: perfis de alerta) também vão
  // para o "?" do título da caixa
  root.querySelectorAll('p.auth-small').forEach((p) => {
    if (p.closest(SKIP) || !isStatic(p)) return;
    const box = p.parentElement && p.parentElement.closest(CONTAINERS);
    if (!box || p.parentElement === box || box.closest(SKIP)) return; // filhos diretos: regra de baixo
    if (headingFor(p)) return; // tem título no próprio bloco: regra de baixo (se o bloco for uma caixa)
    const head = boxHeading(box);
    if (!head) return;
    const q = document.createElement('p');
    q.textContent = p.textContent.trim();
    tipFor(head).appendChild(q);
    p.remove();
  });
  root.querySelectorAll(CONTAINERS).forEach((box) => {
    if (box.closest(SKIP)) return;
    // texto sem classe só vira dica quando é a apresentação logo abaixo do título (caixas e topo da página);
    // avisos de estado ("não vinculada", "ligado") continuam à vista
    const introOk = box.matches('.panel, .page-head');
    const ps = [...box.children].filter((p) => isStatic(p) && (p.classList.contains('auth-small')
      || (introOk && p.previousElementSibling && (HEADS.includes(p.previousElementSibling.tagName)
        || p.previousElementSibling.matches('.lv-row.lv-between')))));
    for (const p of ps) {
      // 0.10.1: caixa sem título usa o título da página
      const head = headingFor(p) || boxHeading(box) || pageHeading(box);
      if (!head || head.closest(SKIP)) continue;
      const pop = tipFor(head);
      const q = document.createElement('p');
      q.textContent = p.textContent.trim();
      pop.appendChild(q);
      p.remove();
    }
  });
}

function closeAll(except) {
  document.querySelectorAll('.tip-btn[aria-expanded="true"]').forEach((b) => {
    if (b === except) return;
    b.setAttribute('aria-expanded', 'false');
    const pop = document.getElementById(b.getAttribute('aria-controls'));
    if (pop) pop.hidden = true;
  });
}

/** Mantém a janelinha da dica dentro da tela (celular e bordas). */
function placePop(tip) {
  const pop = tip.querySelector('.tip-pop');
  if (!pop) return;
  pop.style.left = '';
  pop.style.right = '';
  tip.classList.remove('tip-right');
  requestAnimationFrame(() => {
    const r = pop.getBoundingClientRect();
    if (!r.width) return;
    const vw = document.documentElement.clientWidth;
    let shift = 0;
    if (r.right > vw - 8) shift = vw - 8 - r.right;
    if (r.left + shift < 8) shift = 8 - r.left;
    if (shift) pop.style.left = `${-8 + shift}px`;
  });
}

let wired = false;
/** Liga os cliques (uma vez) e observa a página para tratar o que for desenhado depois. */
export function setupTips(container) {
  if (!wired) {
    wired = true;
    document.addEventListener('click', (ev) => {
      const b = ev.target.closest('.tip-btn');
      if (!b) { if (!ev.target.closest('.tip-pop')) closeAll(); return; }
      ev.preventDefault();
      const open = b.getAttribute('aria-expanded') !== 'true';
      closeAll(b);
      b.setAttribute('aria-expanded', String(open));
      const pop = document.getElementById(b.getAttribute('aria-controls'));
      if (pop) pop.hidden = !open;
      if (open) placePop(b.parentElement);
    });
    document.addEventListener('focusin', (ev) => { if (ev.target.matches && ev.target.matches('.tip-btn')) placePop(ev.target.parentElement); });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const b = document.activeElement && document.activeElement.closest && document.activeElement.closest('.tip');
      closeAll();
      if (b) b.querySelector('.tip-btn').blur();
    });
    document.addEventListener('mouseover', (ev) => {
      const b = ev.target.closest && ev.target.closest('.tip-btn');
      if (b) placePop(b.parentElement);
    });
  }
  let timer = null;
  const run = () => { timer = null; tipify(container); };
  new MutationObserver(() => { if (!timer) timer = setTimeout(run, 30); }).observe(container, { childList: true, subtree: true });
  run();
}
