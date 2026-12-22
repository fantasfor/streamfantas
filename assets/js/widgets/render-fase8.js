// 0.8.0: widgets novos (enquete, emotes na tela, espectadores ao vivo e labels de eventos).
// Mesmo código no editor (prévia) e no OBS. Texto do chat só com textContent; imagens só de endereços conferidos.
// Dados do servidor: shared.stats (mensagem "stats") e shared.poll (mensagem "poll").
import { rgba, platformIcon, safeEmote } from './render.js';

export const LABEL_TYPES = ['lastFollow', 'lastSub', 'lastGift', 'lastBits', 'lastRaid', 'lastMember', 'lastSuperchat', 'topSupporter', 'sessionCount'];

const T = {
  pt: {
    vote: 'Digite !votar e o número', left: '{t} restantes', closed: 'Encerrada', votes: '{n} voto(s)', winner: 'Venceu',
    pollSample: { question: 'Qual jogo na próxima live?', options: ['Soulmask', '7 Days to Die', 'Outro'] }, total: 'Total',
  },
  en: {
    vote: 'Type !vote and the number', left: '{t} left', closed: 'Closed', votes: '{n} vote(s)', winner: 'Winner',
    pollSample: { question: 'Which game next stream?', options: ['Soulmask', '7 Days to Die', 'Other'] }, total: 'Total',
  },
};
const L = (ctx) => T[ctx.lang] || T.pt;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const nf = (n, dec = 0) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: dec });
const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function boxStyle(node, p) {
  node.style.background = p.bgOpacity ? rgba(p.bgColor, p.bgOpacity) : 'transparent';
  node.style.borderRadius = `${p.radius || 0}px`;
}

// ------------------------------------------------------------------ enquete
export function mountPoll(root, ctx) {
  root.classList.add('ow-poll');
  const box = el('div', 'ow-poll-box');
  const q = el('div', 'ow-poll-q');
  const list = el('div', 'ow-poll-list');
  const foot = el('div', 'ow-poll-foot');
  const hint = el('span', 'ow-poll-hint');
  const timer = el('span', 'ow-poll-timer');
  foot.append(hint, timer);
  box.append(q, list, foot);
  root.appendChild(box);
  let p = {};
  let rows = [];
  let sig = '';
  let tick = null;

  function sample() {
    const s = L(ctx).pollSample;
    const v = [12, 7, 3];
    return { id: 'sample', question: s.question, status: 'open', endsAt: Date.now() + 45_000, total: 22, options: s.options.map((t, i) => ({ t, v: v[i], pct: Math.round((v[i] / 22) * 1000) / 10 })) };
  }

  function data() {
    return ctx.shared.poll || (ctx.preview ? sample() : null);
  }

  function hiddenNow(d) {
    if (!d) return !ctx.preview || p.pollHide;
    if (d.status === 'closed' && p.pollResultSecs > 0 && d.closedAt && Date.now() - d.closedAt > p.pollResultSecs * 1000) return !ctx.preview;
    return false;
  }

  function draw() {
    const d = data();
    box.hidden = hiddenNow(d) || !d;
    if (!d) return;
    const tx = L(ctx);
    q.textContent = d.question;
    const s = `${d.id}|${d.options.map((o) => o.t).join('|')}`;
    if (s !== sig) {
      sig = s;
      list.textContent = '';
      rows = d.options.map((o, i) => {
        const row = el('div', 'ow-poll-row');
        const head = el('div', 'ow-poll-head');
        const name = el('span', 'ow-poll-name', `${i + 1}. ${o.t}`);
        const val = el('span', 'ow-poll-val');
        head.append(name, val);
        const track = el('div', 'ow-poll-track');
        const fill = el('div', 'ow-poll-fill');
        track.appendChild(fill);
        row.append(head, track);
        list.appendChild(row);
        return { row, val, fill, track };
      });
    }
    d.options.forEach((o, i) => {
      const r = rows[i];
      if (!r) return;
      const parts = [];
      if (p.pollShow !== 'votes') parts.push(`${nf(o.pct, 1)}%`);
      if (p.pollShow !== 'percent') parts.push(p.pollShow === 'both' ? `(${nf(o.v)})` : nf(o.v));
      r.val.textContent = parts.join(' ');
      r.fill.style.width = `${Math.max(0, Math.min(100, o.pct))}%`;
      r.fill.style.background = o.win ? p.accentColor : p.barColor;
      r.track.style.background = rgba(p.trackColor, 70);
      r.row.classList.toggle('win', Boolean(o.win));
    });
    hint.textContent = d.status === 'open' && p.pollHint ? tx.vote : (d.status === 'closed' ? `${tx.closed} · ${tx.votes.replace('{n}', nf(d.total))}` : '');
    const left = d.status === 'open' && d.endsAt ? d.endsAt - Date.now() : 0;
    timer.textContent = p.showTimer && left > 0 ? tx.left.replace('{t}', clock(left)) : '';
    timer.style.color = p.accentColor;
  }

  function startTick() {
    clearInterval(tick);
    tick = setInterval(draw, 1000);
  }

  return {
    update(w) {
      p = w.props;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      boxStyle(box, p);
      sig = '';
      draw();
      startTick();
    },
    history() {},
    event() {},
    channel(msg) { if (msg.t === 'poll') draw(); },
    destroy() { clearInterval(tick); },
  };
}

// ------------------------------------------------------------------ emotes na tela
const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;
const SUB_BADGES = ['subscriber', 'member', 'vip', 'moderator', 'broadcaster'];
const SAMPLE_EMOJI = ['🔥', '😂', '❤️', '🎉', '👏', '😱', '💜', '🤣'];

export function mountEmotes(root, ctx) {
  root.classList.add('ow-emotes');
  let p = {};
  let live = 0;
  let sampleTimer = null;
  let blocked = new Set();

  function pick(e) {
    const out = [];
    for (const part of e.parts || []) {
      if (part.t === 'emote') {
        const ok = part.src === '3p' ? p.emThird : p.emTwitch;
        const src = ok ? safeEmote(part.url) : '';
        if (src && !blocked.has(String(part.v || '').toLowerCase())) out.push({ img: src });
      } else if (p.emEmoji && part.v) {
        for (const m of String(part.v).matchAll(EMOJI_RE)) if (!blocked.has(m[0])) out.push({ emoji: m[0] });
      }
      if (out.length >= p.emPerMessage) break;
    }
    return out.slice(0, p.emPerMessage);
  }

  function spawn(item) {
    if (live >= p.emMax) return;
    const W = root.clientWidth || 1920;
    const H = root.clientHeight || 1080;
    const size = Math.round(p.emSize * (0.85 + Math.random() * 0.3));
    let node;
    if (item.img) {
      node = el('img', 'ow-emote-fly');
      node.src = item.img;
      node.alt = '';
      node.referrerPolicy = 'no-referrer';
      node.style.height = `${size}px`;
    } else {
      node = el('span', 'ow-emote-fly ow-emoji', item.emoji);
      node.style.fontSize = `${Math.round(size * 0.85)}px`;
      node.style.lineHeight = '1';
    }
    const x = Math.random() * Math.max(1, W - size);
    node.style.left = `${x}px`;
    node.style.top = '0px';
    root.appendChild(node);
    live += 1;
    const dur = p.emDuration * 1000 * (0.8 + Math.random() * 0.4);
    const sway = (Math.random() - 0.5) * Math.min(240, W * 0.15);
    let frames;
    if (p.emDirection === 'down') {
      frames = [
        { transform: `translate(0, ${-size}px) rotate(-8deg)`, opacity: 1 },
        { transform: `translate(${sway}px, ${H * 0.5}px) rotate(8deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${sway * 0.4}px, ${H + size}px) rotate(-4deg)`, opacity: 0.9 },
      ];
    } else if (p.emDirection === 'float') {
      const y = size + Math.random() * Math.max(1, H - size * 2);
      frames = [
        { transform: `translate(0, ${y}px) scale(0.3)`, opacity: 0 },
        { transform: `translate(${sway * 0.3}px, ${y - 20}px) scale(1)`, opacity: 1, offset: 0.15 },
        { transform: `translate(${sway}px, ${y - 80}px) scale(1.05)`, opacity: 1, offset: 0.8 },
        { transform: `translate(${sway * 1.2}px, ${y - 110}px) scale(0.8)`, opacity: 0 },
      ];
    } else {
      frames = [
        { transform: `translate(0, ${H}px) rotate(6deg)`, opacity: 1 },
        { transform: `translate(${sway}px, ${H * 0.5}px) rotate(-6deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${sway * 0.4}px, ${-size}px) rotate(4deg)`, opacity: 0.6 },
      ];
    }
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      live -= 1;
      node.remove();
    };
    try {
      const a = node.animate(frames, { duration: dur, easing: 'ease-in-out', fill: 'forwards' });
      a.onfinish = end;
    } catch (err) { /* navegador sem animate() */ }
    setTimeout(end, dur + 500);
  }

  return {
    update(w) {
      p = w.props;
      blocked = new Set(String(p.emBlocked || '').split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean));
      clearInterval(sampleTimer);
      if (ctx.preview) {
        sampleTimer = setInterval(() => {
          if (!root.isConnected) return;
          spawn({ emoji: SAMPLE_EMOJI[Math.floor(Math.random() * SAMPLE_EMOJI.length)] });
        }, 900);
      }
    },
    history() {}, // emotes antigos não sobem de novo ao abrir o OBS
    event(e) {
      if (!e || e.kind !== 'chat') return;
      if (p.platforms !== 'both' && e.platform !== p.platforms) return;
      if (p.emOnlySubs && !((e.user && e.user.badges) || []).some((b) => SUB_BADGES.includes(b))) return;
      pick(e).forEach((item, i) => setTimeout(() => spawn(item), i * 120));
    },
    destroy() { clearInterval(sampleTimer); },
  };
}

// ------------------------------------------------------------------ labels (comum)
const SAMPLE = {
  last: {
    follow: { n: 'Ana_Plays', p: 'twitch' }, sub: { n: 'PixelPirata', p: 'twitch', m: 6, v: 6 }, gift: { n: 'LoboSolitario', p: 'twitch', v: 5 },
    bits: { n: 'CapitaoFarofa', p: 'twitch', v: 500 }, raid: { n: 'NinjaDoAcai', p: 'twitch', v: 48 },
    member: { n: 'DragaoSonolento', p: 'youtube', m: 1, v: 1 }, superchat: { n: 'MestreDasPocoes', p: 'youtube', v: 20, a: 'R$ 20,00' },
  },
  best: { bits: { n: 'GuerreiroDoNorte', p: 'twitch', v: 5000 }, superchat: { n: 'Ana_Plays', p: 'youtube', v: 100, a: 'R$ 100,00' } },
  counts: { follow: 23, sub: 7, gift: 10, bits: 4200, raid: 2, member: 3, superchat: 135, chat: 812 },
  top: ['Ana_Plays', 'PixelPirata', 'LoboSolitario', 'CapitaoFarofa', 'NinjaDoAcai'],
  viewers: { twitch: 128, youtube: 54 },
};

function fillText(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
}

function lookStyle(root, box, p) {
  root.style.fontFamily = `'${p.font}', sans-serif`;
  root.style.fontSize = `${p.fontSize}px`;
  root.style.color = p.color;
  root.style.textAlign = p.align;
  root.style.textShadow = p.shadow ? '0 2px 4px rgba(0,0,0,.85)' : 'none';
  root.classList.toggle('inline', p.lbLayout === 'inline');
  root.dataset.align = p.align;
  boxStyle(box, p);
}

function pop(node, on) {
  if (!on) return;
  node.classList.remove('ow-label-pop');
  void node.offsetWidth;
  node.classList.add('ow-label-pop');
}

// ------------------------------------------------------------------ espectadores
export function mountViewers(root, ctx) {
  root.classList.add('ow-label', 'ow-viewers');
  const box = el('div', 'ow-label-box');
  const title = el('div', 'ow-label-title');
  const value = el('div', 'ow-label-value');
  box.append(title, value);
  root.appendChild(box);
  let p = {};
  let sig = '';

  function draw() {
    const st = ctx.shared.stats;
    const v = st && st.viewers && (st.viewers.twitch !== null || st.viewers.youtube !== null)
      ? st.viewers : (ctx.preview ? SAMPLE.viewers : { twitch: null, youtube: null });
    title.textContent = p.lbTitle;
    title.hidden = !p.lbTitle;
    title.style.color = p.accentColor;
    const parts = [];
    const total = (v.twitch || 0) + (v.youtube || 0);
    const num = (n) => (n === null || n === undefined ? '—' : nf(n));
    if (['all', 'both', 'twitch'].includes(p.vwShow)) parts.push(['twitch', num(v.twitch)]);
    if (['all', 'both', 'youtube'].includes(p.vwShow)) parts.push(['youtube', num(v.youtube)]);
    if (['all', 'sum'].includes(p.vwShow)) parts.push(['sum', v.twitch === null && v.youtube === null ? '—' : nf(total)]);
    // 0.11.0: no modo "Só o total", visual escolhido: bolinha vermelha, ícones do YouTube e da Twitch, ou só o número
    const sumStyle = p.vwShow === 'sum' ? (p.vwSumStyle || 'dot') : 'dot';
    const s = `${sumStyle}#${v.twitch === null}${v.youtube === null}#${parts.map((x) => x.join(':')).join('|')}`;
    if (s === sig) return;
    sig = s;
    value.textContent = '';
    for (const [k, n] of parts) {
      const item = el('span', `ow-vw-item ow-vw-${k}`);
      if (k === 'sum' && sumStyle === 'icons') {
        // 0.5.8: Twitch e depois YouTube, só as plataformas que têm número (as duas se nenhuma tiver)
        const icons = el('span', 'ow-vw-icons');
        const on = ['twitch', 'youtube'].filter((k2) => v[k2] !== null && v[k2] !== undefined);
        icons.append(...(on.length ? on : ['twitch', 'youtube']).map((k2) => platformIcon(k2)));
        item.appendChild(icons);
      } else if (k === 'sum' && sumStyle === 'plain') {
        // só o número
      } else if (k === 'sum') {
        // 0.10.5: bolinha vermelha de "ao vivo" ao lado do total (apagada quando não há número)
        const dot = el('span', `ow-vw-live${n === '—' ? ' off' : ''}`);
        dot.setAttribute('aria-hidden', 'true');
        item.appendChild(dot);
      } else if (p.showPlatform) item.appendChild(platformIcon(k));
      item.appendChild(el('span', 'ow-vw-num', n));
      value.appendChild(item);
    }
    pop(value, p.lbAnim);
  }

  return {
    update(w) {
      p = w.props;
      lookStyle(root, box, p);
      sig = '';
      draw();
    },
    history() {},
    event() {},
    channel(msg) { if (msg.t === 'stats') draw(); },
    destroy() {},
  };
}

// ------------------------------------------------------------------ labels de eventos
const LAST_KEY = { lastFollow: 'follow', lastSub: 'sub', lastGift: 'gift', lastBits: 'bits', lastRaid: 'raid', lastMember: 'member', lastSuperchat: 'superchat' };

function valueText(kind, it) {
  if (!it) return '';
  if (kind === 'superchat') return it.a || nf(it.v, 2);
  return nf(it.v);
}

export function mountLabel(root, ctx) {
  root.classList.add('ow-label');
  const box = el('div', 'ow-label-box');
  const title = el('div', 'ow-label-title');
  const value = el('div', 'ow-label-value');
  box.append(title, value);
  root.appendChild(box);
  let p = {};
  let type = '';
  let sig = '';

  function stats() {
    return ctx.shared.stats || (ctx.preview ? { last: {}, best: {}, counts: SAMPLE.counts, top: {} } : null);
  }

  function line(it, kind, extra = {}) {
    const row = el('span', 'ow-label-line');
    if (p.showPlatform && it && it.p) row.appendChild(platformIcon(it.p));
    const vars = { nome: it ? it.n : '', valor: valueText(kind, it), quantidade: it ? nf(it.v) : '', meses: it ? nf(it.m || it.v || 1) : '', ...extra };
    row.appendChild(el('span', 'ow-label-text', fillText(p.lbText, vars)));
    return row;
  }

  function draw() {
    const st = stats();
    title.textContent = p.lbTitle;
    title.hidden = !p.lbTitle;
    title.style.color = p.accentColor;
    const nodes = [];
    let s = '';
    if (type === 'topSupporter') {
      let list = ((st && st.top && st.top[p.lbPeriod]) || {})[p.lbMetric] || [];
      if (!list.length && ctx.preview) list = SAMPLE.top.map((n, i) => ({ n, v: [5000, 2500, 1000, 500, 100][i] })); // prévia: exemplo
      const rows = list.slice(0, p.count);
      s = JSON.stringify(rows);
      rows.forEach((r, i) => nodes.push(line({ n: r.n, v: r.v }, p.lbMetric, { posicao: i + 1, valor: p.lbMetric === 'superchat' ? nf(r.v, 2) : nf(r.v), quantidade: nf(r.v) })));
    } else if (type === 'sessionCount') {
      const n = st && st.counts ? st.counts[p.lbCount] || 0 : 0;
      s = String(n);
      const row = el('span', 'ow-label-line');
      row.appendChild(el('span', 'ow-label-text', fillText(p.lbText, { valor: nf(n, p.lbCount === 'superchat' ? 2 : 0), quantidade: nf(n) })));
      nodes.push(row);
    } else {
      const k = LAST_KEY[type];
      let it = st ? (p.lbMode === 'best' ? (st.best || {})[k] : (st.last || {})[k]) : null;
      if (!it && ctx.preview) it = (p.lbMode === 'best' ? SAMPLE.best[k] : null) || SAMPLE.last[k]; // prévia: exemplo
      s = JSON.stringify(it || null);
      if (it) nodes.push(line(it, k));
    }
    if (s === sig) return;
    sig = s;
    value.textContent = '';
    if (!nodes.length) value.appendChild(el('span', 'ow-label-empty', p.lbEmpty));
    else nodes.forEach((n) => value.appendChild(n));
    value.classList.toggle('ow-label-list', type === 'topSupporter');
    pop(value, p.lbAnim);
  }

  return {
    update(w) {
      p = w.props;
      type = w.type;
      lookStyle(root, box, p);
      sig = '';
      draw();
    },
    history() {},
    event() {},
    channel(msg) { if (msg.t === 'stats') draw(); },
    destroy() {},
  };
}
