// Desenho dos widgets: o MESMO código no editor (prévia) e no OBS (overlay.html).
// Segurança: texto vindo do chat/eventos entra só com textContent; imagens só de endereços conferidos.
//
// renderOverlay(stage, overlay, { preview, lang }) -> { update(overlay), event(e), history(list), destroy() }
// Para um widget novo: escreva um "mount" em MOUNT e as props em schema.js.
import { LOGO } from '../icons.js';
import { STAGE, safeImageUrl, safeFrameUrl } from './schema.js';
import { pickVariation, alertVars, fillTemplate, sanitizeSettings, alertTypesFor, alertTypeOf } from './settings.js';
import { playDefaultSound } from '../alert-sounds.js'; // 0.10.8
import { createGameView } from '../games/view.js';
import { revealMs } from '../games/giveaway-spec.js';
import { mountPoll, mountEmotes, mountViewers, mountLabel, LABEL_TYPES } from './render-fase8.js';
import { speakText, TTS_VOICE_ALL, rateOf } from '../tts.js';
import { FX_SYS_PITCH } from '../voice-fx.js';

/** Clareia (k > 0) ou escurece (k < 0) uma cor #rrggbb. */
function shadeHex(hex, k) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#555555';
  const v = parseInt(m[1], 16);
  const ch = (s) => {
    const x = (v >> s) & 255;
    return Math.round(k < 0 ? x * (1 + k) : x + (255 - x) * k);
  };
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

// 0.8.0: + 7TV, BetterTTV e FrankerFaceZ (o servidor só manda endereços desses três)
const EMOTE_HOSTS = ['static-cdn.jtvnw.net', 'yt3.ggpht.com', 'yt4.ggpht.com', 'www.gstatic.com', 'cdn.7tv.app', 'cdn.betterttv.net', 'cdn.frankerfacez.com'];
const NAME_COLORS = ['#ff7a90', '#c39bff', '#5fe0a0', '#ffd166', '#6fd3f5', '#ffa552', '#9be564', '#f58fd0'];

const TEXT = {
  pt: {
    follow: 'seguiu o canal', sub: 'se inscreveu', gift: 'deu {n} sub(s) de presente', bits: 'mandou {a}', raid: 'trouxe uma raid de {n}',
    superchat: 'mandou um Super Chat de {a}', member: 'virou membro', memberMonths: 'é membro há {n} meses', subMonths: 'se inscreveu ({n} meses)',
    supersticker: 'mandou um Super Sticker de {a}', milestone: 'é membro há {n} meses', redeem: 'resgatou {i}',
    goalEnds: 'até {d}', goalEnded: 'encerrada', goalPick: 'Escolha a meta nas propriedades', topEmpty: 'Ninguém pontuou ainda',
    alertSample: 'Área do alerta',
    badge: { broadcaster: 'CANAL', moderator: 'MOD', vip: 'VIP', subscriber: 'SUB', member: 'MEMBRO', verified: '✓' },
    sample: ['Boa noite, chat!', 'Que jogada!', 'Primeira vez aqui'], sampleNames: ['Ana_Plays', 'PixelPirata', 'LoboSolitario'],
  },
  en: {
    follow: 'followed', sub: 'subscribed', gift: 'gifted {n} sub(s)', bits: 'cheered {a}', raid: 'raided with {n}',
    superchat: 'sent a {a} Super Chat', member: 'became a member', memberMonths: 'member for {n} months', subMonths: 'subscribed ({n} months)',
    supersticker: 'sent a {a} Super Sticker', milestone: 'member for {n} months', redeem: 'redeemed {i}',
    goalEnds: 'until {d}', goalEnded: 'ended', goalPick: 'Pick the goal in the properties', topEmpty: 'Nobody scored yet',
    alertSample: 'Alert area',
    badge: { broadcaster: 'HOST', moderator: 'MOD', vip: 'VIP', subscriber: 'SUB', member: 'MEMBER', verified: '✓' },
    sample: ['Good evening, chat!', 'What a play!', 'First time here'], sampleNames: ['Ana_Plays', 'PixelPirata', 'LoneWolf'],
  },
};

// ------------------------------------------------------------------ utilidades
export function rgba(hex, pct) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return 'transparent';
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${Math.max(0, Math.min(100, Number(pct) || 0)) / 100})`;
}

export function badgeLabel(kind, lang = 'pt') {
  return (TEXT[lang] || TEXT.pt).badge[kind] || kind;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function safeEmote(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && EMOTE_HOSTS.includes(u.hostname) ? u.toString() : '';
  } catch (e) {
    return '';
  }
}

export function nameColor(user) {
  if (user && /^#[0-9a-f]{6}$/i.test(user.color || '')) return user.color;
  let h = 0;
  for (const c of String((user && user.name) || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return NAME_COLORS[h % NAME_COLORS.length];
}

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

/** Frase do evento ("seguiu o canal", "mandou 500 bits"...). */
export function eventPhrase(e, lang = 'pt') {
  const L = TEXT[lang] || TEXT.pt;
  if (e.kind === 'sub' && e.months > 1) return fill(L.subMonths, { n: e.months });
  if (e.kind === 'member' && e.months > 1) return fill(L.memberMonths, { n: e.months });
  return fill(L[e.kind] || e.kind, { n: e.kind === 'milestone' ? e.months : (e.count || 1), a: e.amount || '', i: e.item || '' });
}

export function platformIcon(platform) {
  const s = el('span', `ow-plat ${platform === 'youtube' ? 'yt' : 'tw'}`);
  s.innerHTML = LOGO[platform === 'youtube' ? 'youtube' : 'twitch']; // SVG fixo do próprio site
  return s;
}

function applyBox(node, p) {
  node.style.background = p.bgOpacity ? rgba(p.bgColor, p.bgOpacity) : 'transparent';
}

const SHADOW = '0 2px 4px rgba(0,0,0,.85), 0 0 2px rgba(0,0,0,.9)';
/**
 * 0.11.0: borda nas letras. O traço é desenhado por trás do preenchimento (paint-order), por isso a largura
 * pedida vale o dobro no CSS. Vale para tudo dentro do nó (herda).
 */
export function applyStroke(node, on, color, width) {
  node.style.webkitTextStroke = on ? `${(Number(width) || 2) * 2}px ${color || '#000000'}` : '';
  node.style.paintOrder = on ? 'stroke fill' : '';
}
const PLATFORM_COLOR = { twitch: '#a970ff', youtube: '#ff4f4f' };

/** Texto puro de uma mensagem do chat (para esconder comandos). */
function plainText(e) {
  if (e.parts) return e.parts.map((x) => (x.t === 'emote' ? '' : x.v || '')).join('').trim();
  return String(e.text || '').trim();
}

// ------------------------------------------------------------------ chat
/** Fundo, cantos, espaço e bordas de uma mensagem do chat (OBS e lista do Multichat). */
/**
 * 0.10.5: insígnias de quem mandou. Com as imagens da Twitch (e.user.bi: globais e do canal, ex.: sub por meses)
 * mostra as imagens; sem elas (YouTube, testes), as etiquetas de texto de antes. label(k) = nome da etiqueta. -> nó ou null
 */
export function badgesNode(e, label) {
  const u = e.user || {};
  const imgs = (Array.isArray(u.bi) ? u.bi : []).filter((x) => x && typeof x.u === 'string' && x.u.startsWith('https://static-cdn.jtvnw.net/'));
  const names = Array.isArray(u.badges) ? u.badges : [];
  if (!imgs.length && !names.length) return null;
  const b = el('span', 'ow-badges');
  if (imgs.length) {
    for (const x of imgs.slice(0, 4)) {
      const im = document.createElement('img');
      im.className = 'ow-badge-img';
      im.src = x.u;
      im.alt = String(x.s || '');
      im.title = String(x.s || '');
      im.referrerPolicy = 'no-referrer';
      b.appendChild(im);
    }
  } else for (const k of names) b.appendChild(el('span', `ow-badge b-${k}`, label(k)));
  return b;
}

export function paintChatRow(row, e, p) {
  row.style.background = rgba(p.msgBgColor, p.msgBgOpacity);
  row.style.borderRadius = `${p.radius}px`;
  row.style.padding = `${Math.round(p.padding * 0.5)}px ${p.padding}px`;
  // 0.10.1: borda em volta da mensagem
  row.style.border = p.msgBorderWidth > 0 ? `${p.msgBorderWidth}px solid ${rgba(p.msgBorderColor, p.msgBorderOpacity ?? 60)}` : '';
  // 0.11.0: barra à esquerda com a cor da plataforma (configurável), do nome de quem mandou ou uma cor só
  const bar = p.barMode === 'user' ? nameColor(e.user) : p.barMode === 'solid' ? (p.barSolid || PLATFORM_COLOR.twitch)
    : e.platform === 'youtube' ? (p.barYoutube || PLATFORM_COLOR.youtube) : (p.barTwitch || PLATFORM_COLOR.twitch);
  row.style.boxShadow = p.platformBorder ? `inset ${p.barWidth || 4}px 0 0 ${bar}` : '';
}

/** Cor e peso do nome. */
export function paintChatName(name, e, p) {
  name.style.color = p.nameColorMode === 'custom' ? p.nameColor
    : p.nameColorMode === 'platform' ? (PLATFORM_COLOR[e.platform] || PLATFORM_COLOR.twitch) : nameColor(e.user);
  name.style.fontWeight = p.nameBold ? '' : '400';
}

/**
 * 0.10.1: a caixa do chat: cor de fundo, imagem de fundo (com transparência própria), cantos, espaço interno,
 * borda de cor ou imagem na borda (a imagem é cortada em 9 partes: os cantos ficam e os lados esticam).
 */
export function paintChatBox(root, p) {
  applyBox(root, p);
  root.style.borderRadius = p.boxRadius ? `${p.boxRadius}px` : '';
  root.style.padding = p.boxPadding ? `${p.boxPadding}px` : '';
  const bw = Number(p.boxBorderWidth) || 0;
  const bimg = safeImageUrl(p.boxBorderImage || '');
  root.style.border = bw > 0 ? `${bw}px solid ${p.boxBorderColor || '#a970ff'}` : '';
  root.style.borderImage = bw > 0 && bimg ? `url("${bimg}") ${p.boxBorderSlice || 30}% / ${bw}px stretch` : '';
  let bg = root.querySelector(':scope > .ow-chat-bg');
  const img = safeImageUrl(p.bgImage || '');
  if (!img) { if (bg) bg.remove(); return; }
  if (!bg) {
    bg = el('div', 'ow-chat-bg');
    root.prepend(bg);
  }
  bg.style.backgroundImage = `url("${img}")`;
  bg.style.opacity = String((p.bgImageOpacity ?? 100) / 100);
  bg.style.borderRadius = p.boxRadius ? `${p.boxRadius}px` : '';
  const fit = p.bgImageFit || 'cover';
  bg.style.backgroundSize = fit === 'tile' ? 'auto' : fit === 'stretch' ? '100% 100%' : fit;
  bg.style.backgroundRepeat = fit === 'tile' ? 'repeat' : 'no-repeat';
  bg.style.backgroundPosition = 'center';
}

function mountChat(root, ctx) {
  root.classList.add('ow-chat');
  const list = el('div', 'ow-chat-list');
  root.appendChild(list);
  let p = {};
  let items = [];
  const arrived = new Map(); // 0.11.0: id -> quando chegou (some após "hideAfter" contado da chegada, mesmo redesenhando)

  function messageNode(e, animate) {
    const L = TEXT[ctx.lang] || TEXT.pt;
    const row = el('div', 'ow-msg');
    row.dataset.id = e.id;
    if (e.kind === 'superchat' || e.amount) row.classList.add('ow-highlight');
    if (animate && p.animation !== 'none') row.classList.add(`ow-anim-${p.animation}`);
    paintChatRow(row, e, p);
    if (!p.inline) row.classList.add('ow-stack');
    if (p.showPlatform) row.appendChild(platformIcon(e.platform));
    if (p.showBadges) {
      const b = badgesNode(e, (k) => L.badge[k] || k);
      if (b) row.appendChild(b);
    }
    const name = el('span', 'ow-name', (e.user && e.user.name) || '?');
    paintChatName(name, e, p);
    if (p.nameFont && p.nameFont !== 'same') name.style.fontFamily = `'${p.nameFont}', sans-serif`;
    row.appendChild(name);
    const text = el('span', 'ow-text');
    if (e.amount) text.appendChild(el('span', 'ow-amount', e.amount));
    if (e.kind === 'chat') {
      for (const part of e.parts || []) {
        const src = part.t === 'emote' ? safeEmote(part.url) : '';
        if (src) {
          const img = el('img', 'ow-emote');
          img.src = src;
          img.alt = part.v || '';
          img.referrerPolicy = 'no-referrer';
          text.appendChild(img);
        } else {
          text.appendChild(document.createTextNode(part.v || ''));
        }
      }
    } else if (e.text) {
      text.appendChild(document.createTextNode(e.text));
    }
    row.appendChild(text);
    // 0.10.0: as mensagens de exemplo da prévia não somem (senão a prévia fica vazia ao mexer na aparência)
    if (p.hideAfter > 0 && !isSample(e)) {
      if (!arrived.has(e.id)) arrived.set(e.id, Date.now());
      const at = arrived.get(e.id) + p.hideAfter * 1000;
      row.dataset.hideAt = String(at);
      if (at < Date.now()) row.classList.add('ow-gone');
    }
    return row;
  }

  const isSample = (e) => String(e.id).startsWith('sample-');
  function samples() {
    const L = TEXT[ctx.lang] || TEXT.pt;
    return L.sample.map((s, i) => ({
      id: `sample-${i}`, at: 0, platform: i === 1 ? 'youtube' : 'twitch', kind: 'chat',
      user: { name: L.sampleNames[i], color: '', badges: i === 0 ? ['moderator'] : (i === 1 ? ['member'] : []) },
      parts: [{ t: 'text', v: s }],
    }));
  }

  function accepts(e) {
    if (e.kind !== 'chat' && e.kind !== 'superchat') return false;
    if (p.hideCommands && e.kind === 'chat' && plainText(e).startsWith('!')) return false;
    if (p.hideBots && e.user) {
      const bots = String(p.botNames || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
      const who = [e.user.name, e.user.login].filter(Boolean).map((s) => String(s).toLowerCase());
      if (who.some((s) => bots.includes(s))) return false;
    }
    return p.platforms === 'both' || p.platforms === e.platform;
  }

  function draw() {
    list.textContent = '';
    for (const e of items) list.appendChild(messageNode(e, false));
  }

  function add(e, animate = true) {
    if (e.kind === 'deleted') {
      items = items.filter((x) => x.id !== e.target);
      const n = list.querySelector(`[data-id="${CSS.escape(e.target || '')}"]`);
      if (n) n.remove();
      return;
    }
    if (!accepts(e) || items.some((x) => x.id === e.id)) return;
    items.push(e);
    arrived.set(e.id, Date.now());
    list.appendChild(messageNode(e, animate));
    while (items.length > p.maxMessages) {
      arrived.delete(items.shift().id);
      if (list.firstChild) list.firstChild.remove();
    }
  }

  const timer = setInterval(() => {
    const now = Date.now();
    list.querySelectorAll('[data-hide-at]').forEach((n) => {
      if (Number(n.dataset.hideAt) < now) n.classList.add('ow-gone');
    });
  }, 1000);

  return {
    update(w) {
      p = w.props;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.textColor;
      root.style.textShadow = p.shadow ? SHADOW : 'none';
      root.style.lineHeight = String((p.lineHeight || 130) / 100);
      paintChatBox(root, p);
      list.style.gap = `${p.gap}px`;
      list.classList.toggle('ow-top', p.direction === 'top');
      items = items.filter(accepts).slice(-p.maxMessages);
      // 0.10.0: na prévia sem mensagens de verdade, os exemplos voltam (ex.: trocou "Só YouTube" e depois "Os dois")
      if (ctx.preview && !items.some((x) => !isSample(x))) items = samples().filter(accepts).slice(-p.maxMessages);
      draw();
    },
    history(events) {
      for (const e of events) add(e, false);
      if (ctx.preview && !items.length) samples().forEach((e) => add(e, false));
    },
    event(e) {
      items = items.filter((x) => !String(x.id).startsWith('sample-'));
      list.querySelectorAll('[data-id^="sample-"]').forEach((n) => n.remove());
      add(e);
    },
    destroy() { clearInterval(timer); },
  };
}

// ------------------------------------------------------------------ últimos eventos
function mountEvents(root, ctx) {
  root.classList.add('ow-events');
  const list = el('div', 'ow-events-list');
  root.appendChild(list);
  let p = {};
  let items = [];

  function node(e) {
    const row = el('div', 'ow-event ow-anim-slide');
    row.style.background = rgba(p.bgColor, p.bgOpacity);
    row.style.borderLeftColor = p.accentColor;
    if (p.showPlatform) row.appendChild(platformIcon(e.platform));
    const name = el('span', 'ow-name', (e.user && e.user.name) || '?');
    name.style.color = p.accentColor;
    row.appendChild(name);
    row.appendChild(el('span', 'ow-event-text', ` ${eventPhrase(e, ctx.lang)}`));
    return row;
  }

  function draw() {
    list.textContent = '';
    for (const e of items.slice().reverse()) list.appendChild(node(e));
  }

  const accepts = (e) => p[e.kind] === true;

  function add(e) {
    if (!accepts(e) || items.some((x) => x.id === e.id)) return;
    items.push(e);
    items = items.slice(-p.maxItems);
    draw();
  }

  return {
    update(w) {
      p = w.props;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      draw();
    },
    history(events) {
      for (const e of events) if (accepts(e) && !items.some((x) => x.id === e.id)) items.push(e);
      items = items.slice(-p.maxItems);
      if (ctx.preview && !items.length) {
        const L = TEXT[ctx.lang] || TEXT.pt;
        items = [
          { id: 'sample-e1', platform: 'twitch', kind: 'follow', user: { name: L.sampleNames[0] } },
          { id: 'sample-e2', platform: 'youtube', kind: 'superchat', amount: 'R$ 20,00', user: { name: L.sampleNames[1] } },
        ].filter(accepts);
      }
      draw();
    },
    event(e) {
      items = items.filter((x) => !String(x.id).startsWith('sample-'));
      add(e);
    },
    destroy() {},
  };
}

// ------------------------------------------------------------------ texto
function mountText(root) {
  root.classList.add('ow-textbox');
  const span = el('div', 'ow-textinner');
  root.appendChild(span);
  return {
    update(w) {
      const p = w.props;
      span.textContent = p.text;
      root.style.fontFamily = `'${p.font}', serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      root.style.fontWeight = p.bold ? '700' : '400';
      root.style.fontStyle = p.italic ? 'italic' : 'normal';
      root.style.textAlign = p.align;
      root.style.justifyContent = { left: 'flex-start', center: 'center', right: 'flex-end' }[p.align];
      root.style.textShadow = p.shadow ? SHADOW : 'none';
      applyBox(root, p);
    },
    history() {}, event() {}, destroy() {},
  };
}

// ------------------------------------------------------------------ imagem
function mountImage(root, ctx) {
  root.classList.add('ow-image');
  const img = el('img');
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  const empty = el('div', 'ow-image-empty', ctx.lang === 'en' ? 'Image: paste an https:// link' : 'Imagem: cole um link https://');
  root.append(img, empty);
  return {
    update(w) {
      const p = w.props;
      const src = safeImageUrl(p.url);
      const ok = Boolean(src);
      img.hidden = !ok;
      empty.hidden = ok || !ctx.preview;
      if (ok && img.getAttribute('src') !== src) img.src = src;
      img.style.objectFit = p.fit;
      img.style.opacity = String(p.opacity / 100);
      img.style.borderRadius = `${p.radius}%`;
    },
    history() {}, event() {}, destroy() {},
  };
}

// ------------------------------------------------------------------ relógio / contador
const pad = (n) => String(n).padStart(2, '0');

export function clockText(p, now = Date.now()) {
  const fmt = (ms) => {
    const s = Math.floor(Math.abs(ms) / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const hm = h > 0 ? `${h}:${pad(m)}` : `${pad(m)}`;
    return p.showSeconds ? `${hm}:${pad(sec)}` : (h > 0 ? `${h}:${pad(m)}` : `${m} min`);
  };
  if (p.mode === 'clock') {
    const d = new Date(now);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}${p.showSeconds ? `:${pad(d.getSeconds())}` : ''}`;
  }
  const target = p.target ? new Date(p.target).getTime() : NaN;
  if (!Number.isFinite(target)) return p.showSeconds ? '00:00' : '0 min';
  if (p.mode === 'countdown') return target - now <= 0 ? p.doneText : fmt(target - now);
  return now < target ? fmt(0) : fmt(now - target);
}

function mountClock(root) {
  root.classList.add('ow-clock');
  const label = el('div', 'ow-clock-label');
  const value = el('div', 'ow-clock-value');
  root.append(label, value);
  let p = {};
  const tick = () => { value.textContent = clockText(p); };
  const timer = setInterval(tick, 250);
  return {
    update(w) {
      p = w.props;
      label.textContent = p.label;
      label.hidden = !p.label;
      label.style.color = p.labelColor;
      label.style.fontSize = `${Math.round(p.fontSize * 0.35)}px`;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      value.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      root.style.textShadow = p.shadow ? SHADOW : 'none';
      applyBox(root, p);
      tick();
    },
    history() {}, event() {},
    destroy() { clearInterval(timer); },
  };
}

// ------------------------------------------------------------------ alertas (Fase 3)
// A fila fica em cada widget de alerta (no OBS). O servidor só manda os eventos e os comandos pausar/pular.
const ANIM_MS = 600;

/**
 * Fala o texto. -> { ms, stop } (ms 0 = não falou)
 * 0.10.0: voz escolhida (voice do evento, senão a dos alertas); 'auto' = voz do computador no idioma, como antes.
 */
function speak(text, g, volume = 1, voice = '', extra = 0, rate = undefined, effect = undefined) {
  // extra: letras a mais além do limite (0.10.2: a frase do alerta não gasta o limite da mensagem)
  const max = g.ttsMaxChars + extra;
  const r = rate ?? g.ttsRate ?? 100; // 0.10.4: velocidade em %
  const fx = effect || g.ttsEffect || 'none'; // 0.10.4: efeito na voz
  const v = TTS_VOICE_ALL.includes(voice) ? voice : (TTS_VOICE_ALL.includes(g.ttsVoice) ? g.ttsVoice : '');
  if (v) return speakText(String(text || '').slice(0, max), v, (g.ttsVolume / 100) * volume, r, fx);
  return speakSystem(String(text || ''), { ...g, ttsMaxChars: max }, volume, r, fx); // 'auto': voz do computador no idioma
}

/** 0.10.4: várias falas, uma depois da outra (ex.: frase do alerta na voz dela + mensagem na voz geral). */
function speakAll(parts, g) {
  let cur = null;
  let stopped = false;
  const list = parts.filter((x) => x.text);
  const first = list.length ? speak(list[0].text, g, 1, list[0].voice, list[0].extra || 0, list[0].rate, list[0].effect) : null;
  (async () => {
    for (let i = 0; i < list.length && !stopped; i += 1) {
      cur = i === 0 ? first : speak(list[i].text, g, 1, list[i].voice, list[i].extra || 0, list[i].rate, list[i].effect);
      await cur.done;
    }
  })();
  // tempo estimado de tudo (a primeira já começou; as outras pela quantidade de letras)
  const ms = (first ? first.ms : 0) + list.slice(1).reduce((s, x) => s + Math.min(60_000, 1500 + (x.text.length * 75) / ((x.rate || g.ttsRate || 100) / 100)), 0);
  return { ms, stop() { stopped = true; if (cur) cur.stop(); } };
}

const VIDEO_RE = /\.(mp4|webm)(\?|#|$)/i;

function speakSystem(text, g, volume = 1, rate = 100, effect = 'none') {
  const nothing = { ms: 0, stop() {}, done: Promise.resolve() };
  try {
    if (!text || !('speechSynthesis' in window)) return nothing;
    const u = new SpeechSynthesisUtterance(text.slice(0, g.ttsMaxChars));
    u.lang = g.ttsLang;
    u.volume = Math.max(0, Math.min(1, (g.ttsVolume / 100) * volume));
    u.rate = rateOf(rate); // 0.10.4
    if (FX_SYS_PITCH[effect]) u.pitch = FX_SYS_PITCH[effect]; // efeito: a voz do computador só muda o tom
    const voice = speechSynthesis.getVoices().find((v) => v.lang === g.ttsLang);
    if (voice) u.voice = voice;
    const ms = Math.min(30_000, 1500 + (text.length * 70) / rateOf(rate)); // tempo aproximado da fala
    const done = new Promise((ok) => { u.onend = ok; u.onerror = ok; setTimeout(ok, ms + 2000); });
    speechSynthesis.speak(u);
    return { ms, done, stop() { try { speechSynthesis.cancel(); } catch (e) { /* ignora */ } } };
  } catch (e) {
    return nothing;
  }
}

function playSound(url, volume) {
  const src = safeImageUrl(url);
  if (!src) return null;
  try {
    const a = new Audio(src);
    a.volume = Math.max(0, Math.min(1, volume / 100));
    a.play().catch(() => {});
    return a;
  } catch (e) {
    return null;
  }
}

function mountAlert(root, ctx) {
  root.classList.add('ow-alert');
  let p = {};
  const queue = [];
  let current = null; // { node, timer, audio, done }
  let lastSkip = 0;
  let sample = null;
  const seen = new Set(); // o mesmo evento pode chegar duas vezes (resposta do Testar + WebSocket)

  const settings = () => (ctx.shared.config && ctx.shared.config.alerts) || sanitizeSettings({}).alerts;

  function wants(e) {
    if (!e || e.noAlert || e.old || e.kind === 'chat' || e.kind === 'deleted') return false;
    // 0.10.0: TTS pago com pontos (!tts ou item da loja): sai no widget que tem "ler em voz alta" ligado
    if (e.kind === 'tts') return p.tts !== false && Boolean(e.text);
    const type = alertTypeOf(e); // 0.10.6: resub usa o alerta dele
    if (!(p[type] === undefined && type === 'resub' ? p.sub : p[type])) return false; // widget antigo sem a opção: segue o sub
    const cfg = alertTypesFor(settings(), p.profile)[type];
    if (!cfg || !cfg.enabled) return false;
    if (e.kind === 'redeem' && e.mode === 'message') return false;
    return true;
  }

  function build(e, cfg) {
    const box = el('div', `ow-alert-box ow-al-${p.layout}`);
    box.style.setProperty('--al-accent', cfg.accentColor);
    box.style.fontFamily = `'${cfg.font}', sans-serif`;
    box.style.color = cfg.textColor;
    // 0.8.0: resgate da loja mostra a imagem do item (se tiver)
    const img = safeImageUrl(e.kind === 'redeem' && e.image ? e.image : cfg.image);
    if (img && p.layout !== 'textOnly') {
      // 0.10.0: vídeo (MP4/WEBM) no lugar da imagem
      const isVideo = VIDEO_RE.test(img);
      const i = el(isVideo ? 'video' : 'img', 'ow-alert-img');
      i.src = img;
      if (isVideo) {
        // 0.10.1: o som do vídeo toca (uma vez, no volume do alerta); se o vídeo for mais curto que o alerta,
        // a imagem continua repetindo sem som. Se o navegador bloquear o som, toca mudo.
        i.autoplay = true;
        i.playsInline = true;
        i.preload = 'auto';
        const withSound = p.sounds !== false && (!ctx.preview || ctx.previewSound);
        i.muted = !withSound;
        i.volume = Math.max(0, Math.min(1, cfg.volume / 100));
        i.addEventListener('ended', () => { i.muted = true; i.currentTime = 0; i.play().catch(() => {}); });
        i.play().catch(() => { i.muted = true; i.play().catch(() => {}); });
      } else {
        i.alt = '';
      }
      i.referrerPolicy = 'no-referrer';
      if (cfg.imageSize > 0) {
        i.style.width = `${cfg.imageSize}px`;
        i.style.maxHeight = `${cfg.imageSize}px`;
      }
      box.appendChild(i);
    }
    if (cfg.textShadow === false) box.classList.add('ow-al-noshadow');
    applyStroke(box, cfg.strokeOn, cfg.strokeColor, cfg.strokeWidth); // 0.11.0
    const body = el('div', 'ow-alert-body');
    const title = el('div', 'ow-alert-title');
    title.style.fontSize = `${cfg.fontSize}px`;
    for (const part of fillTemplate(cfg.text, alertVars(e))) {
      const s = el('span', part.t === 'var' ? 'ow-alert-var' : '', part.v);
      title.appendChild(s);
    }
    body.appendChild(title);
    if (cfg.showMessage && e.text && e.kind !== 'member') {
      const msg = el('div', 'ow-alert-msg', e.text);
      msg.style.fontSize = `${Math.round(cfg.fontSize * 0.5)}px`;
      body.appendChild(msg);
    }
    box.appendChild(body);
    return box;
  }

  /** 0.10.8: som escolhido; sem som = o som padrão do tipo (a não ser "Sem som" ou um vídeo, que já tem o som dele). */
  function alertSound(e, cfg, url) {
    if (url) return playSound(url, cfg.volume);
    if (cfg.noSound || (cfg.image && VIDEO_RE.test(cfg.image))) return null;
    return playDefaultSound(alertTypeOf(e), cfg.volume);
  }

  // busy fica ligado do início do alerta até o fim do intervalo depois dele (nada entra por cima)
  let busy = false;

  function finish() {
    if (!current || current.ending) return;
    const c = current;
    c.ending = true;
    clearTimeout(c.timer);
    if (c.audio) try { c.audio.pause(); } catch (err) { /* ignora */ }
    if (c.voice) c.voice.stop();
    const out = c.cfg.animOut;
    if (out !== 'none') c.node.classList.add(`ow-al-out-${out}`);
    setTimeout(() => {
      c.node.remove();
      current = null;
      if (sample) sample.hidden = false;
      setTimeout(() => {
        busy = false;
        next();
      }, settings().global.gap * 1000);
    }, out === 'none' ? 0 : ANIM_MS);
  }

  function next() {
    if (busy || current || !queue.length) return;
    if (ctx.shared.alertctl && ctx.shared.alertctl.paused) return;
    const e = queue.shift();
    const g = settings().global;
    if (e.kind === 'tts') {
      playTts(e, g);
      return;
    }
    const base = alertTypesFor(settings(), p.profile)[alertTypeOf(e)];
    const cfg = pickVariation(base, Number(e.value) || 0);
    // resgate só de som: toca e passa para o próximo
    if (e.kind === 'redeem' && e.mode === 'sound') {
      if (p.sounds && (!ctx.preview || ctx.previewSound)) alertSound(e, cfg, e.sound || cfg.sound);
      setTimeout(next, 300);
      return;
    }
    if (sample) sample.hidden = true;
    busy = true;
    const node = build(e, cfg);
    if (cfg.animIn !== 'none') node.classList.add(`ow-al-in-${cfg.animIn}`);
    root.appendChild(node);
    let audio = null;
    let voice = null;
    if (!ctx.preview || ctx.previewSound) { // 0.9.0: o botão de som do editor liga os sons na prévia
      if (p.sounds) audio = alertSound(e, cfg, e.kind === 'redeem' && e.sound ? e.sound : cfg.sound);
      const value = Number(e.value) || 0;
      // 0.10.2: a frase do alerta (com variáveis) fala sempre que estiver preenchida; a mensagem de quem mandou
      // continua dependendo de "Ligar leitura em voz" e do valor mínimo
      const phrase = cfg.ttsText ? fillTemplate(cfg.ttsText, alertVars(e)).map((x) => x.v).join('').trim() : '';
      const msg = g.ttsEnabled && cfg.tts && e.text && value >= g.ttsMinValue ? e.text : '';
      if (p.tts !== false && (phrase || msg)) {
        // fala depois do som começar. 0.10.4: a frase na voz e velocidade do alerta; a mensagem na voz geral
        voice = speakAll([
          { text: phrase, voice: cfg.ttsVoice && cfg.ttsVoice !== 'default' ? cfg.ttsVoice : '', rate: cfg.ttsRate, effect: cfg.ttsEffect && cfg.ttsEffect !== 'default' ? cfg.ttsEffect : '', extra: 300 },
          { text: msg },
        ], g);
      }
    }
    const ms = Math.max(cfg.duration * 1000, (voice ? voice.ms : 0) + 500);
    current = { node, cfg, audio, voice, timer: setTimeout(() => finish(), ms) };
  }

  /** 0.10.0: TTS pago (!tts / item da loja): fala o texto e mostra quem mandou (se ligado na aba TTS). */
  function playTts(e, g) {
    const t = (ctx.shared.config && ctx.shared.config.tts) || {};
    const cfg = alertTypesFor(settings(), p.profile).redeem; // usa o visual do alerta de resgate
    if (sample) sample.hidden = true;
    busy = true;
    const box = el('div', `ow-alert-box ow-al-textOnly ow-alert-tts`);
    box.style.setProperty('--al-accent', cfg.accentColor);
    box.style.fontFamily = `'${cfg.font}', sans-serif`;
    box.style.color = cfg.textColor;
    const body = el('div', 'ow-alert-body');
    const title = el('div', 'ow-alert-title');
    title.style.fontSize = `${Math.round(cfg.fontSize * 0.7)}px`;
    title.appendChild(el('span', 'ow-alert-var', (e.user && e.user.name) || '?'));
    title.appendChild(el('span', '', ':'));
    body.appendChild(title);
    const msg = el('div', 'ow-alert-msg', e.text);
    msg.style.fontSize = `${Math.round(cfg.fontSize * 0.55)}px`;
    body.appendChild(msg);
    box.appendChild(body);
    if (t.showText === false) box.hidden = true;
    if (cfg.animIn !== 'none') box.classList.add(`ow-al-in-${cfg.animIn}`);
    root.appendChild(box);
    let voice = null;
    if (!ctx.preview || ctx.previewSound) {
      // volume e voz padrão da aba TTS (a voz do evento, se tiver, ganha)
      const tg = { ...g, ttsVolume: Number(t.volume ?? 80), ttsVoice: t.voice || g.ttsVoice, ttsMaxChars: t.maxChars || 200 };
      // 0.10.4: velocidade do evento (item da loja / teste da página) ou a da aba TTS
      voice = speak(String(e.text), tg, 1, e.voice, 0, e.rate || t.rate || 100, e.effect || t.effect || 'none');
    }
    const ms = Math.max(3000, (voice ? voice.ms : 0) + 500);
    current = { node: box, cfg, audio: null, voice, timer: setTimeout(() => finish(), ms) };
  }

  function showSample() {
    if (!ctx.preview) return;
    if (!sample) {
      sample = el('div', 'ow-alert-sample');
      root.appendChild(sample);
    }
    sample.textContent = (TEXT[ctx.lang] || TEXT.pt).alertSample;
    sample.hidden = Boolean(current);
  }

  return {
    update(w) {
      p = w.props;
      showSample();
    },
    history() { showSample(); },
    event(e) {
      if (!wants(e) || seen.has(e.id)) return;
      seen.add(e.id);
      if (seen.size > 200) seen.delete(seen.values().next().value);
      if (queue.length > 50) queue.shift();
      queue.push(e);
      next();
    },
    channel(msg) {
      if (msg.t === 'alertctl') {
        if (msg.skip && msg.skip !== lastSkip) {
          lastSkip = msg.skip;
          finish();
        }
        if (!msg.paused) next();
      }
    },
    destroy() {
      if (current) clearTimeout(current.timer);
      if (current && current.voice) current.voice.stop();
      queue.length = 0;
    },
  };
}

// ------------------------------------------------------------------ meta (Fase 3)
const fmtNum = (n, type) => (type === 'superchat'
  ? Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
  : Math.floor(Number(n)).toLocaleString('pt-BR'));

export function goalPercent(g) {
  if (!g || !g.target) return 0;
  return Math.max(0, Math.min(100, (g.current / g.target) * 100));
}

function mountGoal(root, ctx) {
  root.classList.add('ow-goal');
  const title = el('div', 'ow-goal-title');
  const track = el('div', 'ow-goal-track');
  const bar = el('div', 'ow-goal-bar');
  const label = el('div', 'ow-goal-label');
  const end = el('div', 'ow-goal-end');
  track.append(bar, label);
  root.append(title, track, end);
  let p = {};

  function goal() {
    const list = ctx.shared.goals || [];
    const g = list.find((x) => x.id === p.goalId) || (p.goalId ? null : list[0]);
    if (g) return g;
    if (ctx.preview) return { id: 'sample', title: 'Meta de seguidores', type: 'follow', current: 37, target: 50, endsAt: '' };
    return null;
  }

  function draw() {
    const L = TEXT[ctx.lang] || TEXT.pt;
    const g = goal();
    root.classList.toggle('ow-goal-empty', !g);
    if (!g) {
      title.textContent = ctx.preview ? L.goalPick : '';
      bar.style.width = '0%';
      label.textContent = '';
      end.textContent = '';
      return;
    }
    const pct = goalPercent(g);
    title.textContent = g.title;
    title.hidden = !p.showTitle;
    bar.style.width = `${pct}%`;
    const parts = [];
    if (p.showNumbers) parts.push(`${fmtNum(g.current, g.type)} / ${fmtNum(g.target, g.type)}`);
    if (p.showPercent) parts.push(`${Math.floor(pct)}%`);
    label.textContent = parts.join('  ·  ');
    const endTs = g.endsAtTs || (g.endsAt ? new Date(g.endsAt).getTime() : 0);
    if (p.showEnd && endTs) {
      end.hidden = false;
      end.textContent = Date.now() > endTs ? L.goalEnded
        : fill(L.goalEnds, { d: new Date(endTs).toLocaleDateString(ctx.lang === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit' }) });
    } else end.hidden = true;
    root.classList.toggle('ow-goal-done', pct >= 100);
  }

  return {
    update(w) {
      p = w.props;
      root.className = `ow-widget ow-goal ow-goal-${p.style}`;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.textColor;
      root.style.setProperty('--goal-a', p.barColor);
      root.style.setProperty('--goal-b', p.barColor2);
      track.style.background = rgba(p.trackColor, p.trackOpacity);
      draw();
    },
    history() { draw(); },
    event() {},
    channel(msg) {
      if (msg.t === 'goals') draw();
      if (msg.t === 'celebrate') {
        const g = goal();
        if (!g || g.id !== msg.id || !p.celebrate) return;
        root.classList.remove('ow-goal-party');
        void root.offsetWidth; // reinicia a animação
        root.classList.add('ow-goal-party');
        setTimeout(() => root.classList.remove('ow-goal-party'), 5000);
        if (!ctx.preview && g.sound) playSound(g.sound, 80);
      }
    },
    destroy() {},
  };
}

// ------------------------------------------------------------------ top de pontos (Fase 3)
function mountPoints(root, ctx) {
  root.classList.add('ow-rank');
  const head = el('div', 'ow-top-title');
  const list = el('ol', 'ow-top-list');
  root.append(head, list);
  let p = {};

  function draw() {
    const L = TEXT[ctx.lang] || TEXT.pt;
    let rows = (ctx.shared.top || []).slice(0, p.count);
    if (!rows.length && ctx.preview) {
      rows = L.sampleNames.map((n, i) => ({ k: `s${i}`, n, p: i === 1 ? 'youtube' : (i === 2 ? 'both' : 'twitch'), pts: [1520, 980, 455][i] }));
    }
    head.textContent = p.title;
    head.hidden = !p.title || !rows.length; // no OBS, sem ninguém com pontos o widget fica vazio
    list.textContent = '';
    if (!rows.length) return;
    const unit = (ctx.shared.config && ctx.shared.config.points && ctx.shared.config.points.name) || '';
    rows.forEach((r, i) => {
      const li = el('li', 'ow-top-row');
      li.style.background = rgba(p.bgColor, p.bgOpacity);
      const pos = el('span', 'ow-top-pos', `${i + 1}`);
      pos.style.color = p.accentColor;
      li.appendChild(pos);
      if (p.showPlatform) {
        const icons = el('span', 'ow-top-plat');
        if (r.p === 'both') icons.append(platformIcon('twitch'), platformIcon('youtube'));
        else icons.appendChild(platformIcon(r.p));
        li.appendChild(icons);
      }
      li.appendChild(el('span', 'ow-top-name', r.n));
      const pts = el('span', 'ow-top-pts', Number(r.pts).toLocaleString('pt-BR'));
      pts.title = unit;
      pts.style.color = p.accentColor;
      li.appendChild(pts);
      list.appendChild(li);
    });
  }

  return {
    update(w) {
      p = w.props;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      draw();
    },
    history() { draw(); },
    event() {},
    channel(msg) { if (msg.t === 'top' || msg.t === 'config') draw(); },
    destroy() {},
  };
}

// ------------------------------------------------------------------ confete (DOM, sorteio comum)
function confettiBurst(root, colors) {
  const cv = document.createElement('canvas');
  cv.className = 'ow-confetti';
  const w = root.clientWidth || 900;
  const h = root.clientHeight || 520;
  cv.width = w;
  cv.height = h;
  root.appendChild(cv);
  const c = cv.getContext('2d');
  const parts = Array.from({ length: 160 }, (_, k) => ({
    x: w / 2 + (Math.random() - 0.5) * w * 0.3, y: h * 0.45, vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 14 - 4,
    r: Math.random() * 3, vr: (Math.random() - 0.5) * 0.3, s: 6 + Math.random() * 7, col: colors[k % colors.length],
  }));
  const start = performance.now();
  (function step() {
    if (!cv.isConnected) return;
    c.clearRect(0, 0, w, h);
    for (const p of parts) {
      p.vy += 0.35;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.r);
      c.fillStyle = p.col;
      c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      c.restore();
    }
    if (performance.now() - start < 5000) requestAnimationFrame(step);
    else cv.remove();
  }());
}

// ------------------------------------------------------------------ sorteio (Fase 4)
const GW_TEXT = {
  pt: { type: 'Digite {k} no chat para participar', closed: 'Inscrições encerradas', count: '{n} participante(s)', cost: 'custa {c} {u}',
    subs: 'só subs e membros', followers: 'só seguidores', winner: 'Ganhador(a)', sample: 'Sorteio de exemplo', drawing: 'Sorteando...', game: 'Minigame',
    cfWait: '{n}, digite {w} no chat para confirmar: {s} s', cfWaitAny: '{n}, mande uma mensagem no chat para confirmar: {s} s', cfOk: '{n} confirmou a presença!', cfNone: 'Ninguém confirmou a presença' },
  en: { type: 'Type {k} in chat to join', closed: 'Entries closed', count: '{n} entr(y/ies)', cost: 'costs {c} {u}',
    subs: 'subs and members only', followers: 'followers only', winner: 'Winner', sample: 'Sample giveaway', drawing: 'Drawing...', game: 'Minigame',
    cfWait: '{n}, type {w} in chat to confirm: {s} s', cfWaitAny: '{n}, send any message in chat to confirm: {s} s', cfOk: '{n} confirmed!', cfNone: 'Nobody confirmed' },
};

const SAMPLE_GW = {
  id: 'sample', status: 'open', title: '', keyword: '!entrar', mode: 'classic', style: 'roulette', cost: 0, count: 42, endsAt: 0,
  recent: [{ n: 'Ana_Plays', p: 'twitch' }, { n: 'PixelPirata', p: 'youtube' }, { n: 'LoboSolitario', p: 'twitch' }], draw: null, winner: null,
};

function mountGiveaway(root, ctx) {
  root.classList.add('ow-gw');
  const card = el('div', 'ow-gw-card');
  root.appendChild(card);
  // 0.10.4: confirmação de presença, embaixo do cartão, com contagem regressiva
  const cf = el('div', 'ow-gw-confirm');
  cf.hidden = true;
  root.appendChild(cf);
  let cfTimer = 0;
  let cfG = null; // o objeto do sorteio que chegou por último (a contagem vale a partir da chegada)
  let cfAt = 0;
  let p = {};
  let drawn = '';  // id do sorteio já animado (não repete ao redesenhar)
  let timer = 0;

  function confirmTick() {
    clearTimeout(cfTimer);
    const G = GW_TEXT[ctx.lang] || GW_TEXT.pt;
    const g = gw();
    const c = g && g.confirm;
    if (!c || root.classList.contains('ow-gw-off')) { cf.hidden = true; return; }
    if (g !== cfG) { cfG = g; cfAt = Date.now(); }
    const past = Date.now() - cfAt;
    if (c.state === 'wait' && past < c.startIn) { // a animação ainda não mostrou quem ganhou
      cf.hidden = true;
      cfTimer = setTimeout(confirmTick, c.startIn - past + 50);
      return;
    }
    cf.hidden = false;
    cf.style.borderColor = p.accentColor;
    cf.style.background = rgba(p.bgColor, p.bgOpacity);
    if (c.state === 'wait') {
      const s = Math.max(0, Math.min(c.secs, Math.ceil((c.left - past) / 1000)));
      cf.textContent = c.word ? fill(G.cfWait, { n: c.n, w: c.word, s }) : fill(G.cfWaitAny, { n: c.n, s }); // 0.10.5
      cf.classList.toggle('ow-gw-urgent', s <= 10);
      if (s > 0) cfTimer = setTimeout(confirmTick, 250);
    } else {
      cf.classList.remove('ow-gw-urgent');
      cf.textContent = c.state === 'ok' ? fill(G.cfOk, { n: c.n }) : G.cfNone;
      cf.classList.toggle('ow-gw-ok', c.state === 'ok');
    }
  }

  function gw() {
    const g = ctx.shared.gw;
    if (g) return g;
    return ctx.preview ? { ...SAMPLE_GW, title: (GW_TEXT[ctx.lang] || GW_TEXT.pt).sample } : null;
  }

  function chip(e) {
    const c = el('span', 'ow-gw-chip');
    c.appendChild(platformIcon(e.p));
    c.appendChild(el('span', '', e.n));
    return c;
  }

  function winnerCard(g, animate) {
    const G = GW_TEXT[ctx.lang] || GW_TEXT.pt;
    card.textContent = '';
    card.appendChild(el('div', 'ow-gw-title', g.title));
    card.appendChild(el('div', 'ow-gw-label', G.winner));
    const w = el('div', 'ow-gw-winner');
    const win = (g.draw && g.draw.winner) || g.winner || { n: '?', p: 'twitch' }; // 0.10.4: minigame não tem g.draw
    w.appendChild(platformIcon(win.p));
    w.appendChild(el('span', '', win.n));
    w.style.color = p.accentColor;
    card.appendChild(w);
    if (animate && p.confetti) confettiBurst(root, [p.accentColor, p.accent2Color, '#ffd166', '#ffffff']);
  }

  function roulette(g, ms) {
    card.textContent = '';
    card.appendChild(el('div', 'ow-gw-title', g.title));
    const win = el('div', 'ow-gw-reel');
    const strip = el('div', 'ow-gw-strip');
    for (const e of g.draw.reel) strip.appendChild(chip(e));
    const mark = el('div', 'ow-gw-mark');
    mark.style.background = p.accent2Color;
    win.append(strip, mark);
    card.appendChild(win);
    requestAnimationFrame(() => {
      const item = strip.children[32];
      if (!item) return;
      const target = item.offsetLeft + item.offsetWidth / 2 - win.clientWidth / 2;
      strip.style.transition = `transform ${ms}ms cubic-bezier(.12,.8,.2,1)`;
      strip.style.transform = `translateX(${-target}px)`;
    });
    timer = setTimeout(() => winnerCard(g, true), ms + 400);
  }

  // 0.7.0: roda com os nomes, gira e desacelera até parar no vencedor (ponteiro em cima)
  function wheel(g, ms) {
    card.textContent = '';
    card.appendChild(el('div', 'ow-gw-title', g.title));
    const names = g.draw.names && g.draw.names.length ? g.draw.names : [{ ...g.draw.winner, win: 1 }];
    const wrap = el('div', 'ow-gw-wheel');
    const cv = document.createElement('canvas');
    wrap.appendChild(cv);
    card.appendChild(wrap);
    const size = Math.max(160, Math.floor(Math.min(root.clientWidth * 0.9, (root.clientHeight || 520) - (p.fontSize || 34) * 2.6)));
    cv.width = size;
    cv.height = size;
    cv.style.width = `${size}px`;
    cv.style.height = `${size}px`;
    const c = cv.getContext('2d');
    const n = names.length;
    const seg = (Math.PI * 2) / n;
    const winAt = Math.max(0, names.findIndex((x) => x.win));
    const colors = [p.accentColor, p.accent2Color, shadeHex(p.accentColor, -0.35), shadeHex(p.accent2Color, -0.35)];
    // ângulo final: o meio da fatia do vencedor embaixo do ponteiro (topo = -90°), depois de várias voltas
    const turns = Math.max(3, Math.round(ms / 1600));
    const end = -Math.PI / 2 - (winAt + 0.5) * seg + turns * Math.PI * 2;
    const r = size / 2 - 6;
    const font = Math.max(11, Math.min(size / 14, (r * seg) / 1.6));
    function paint(rot) {
      c.clearRect(0, 0, size, size);
      c.save();
      c.translate(size / 2, size / 2);
      for (let i = 0; i < n; i += 1) {
        const a0 = rot + i * seg;
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, r, a0, a0 + seg);
        c.closePath();
        // A B A' B' ...; com número ímpar a última fatia ganha outra cor para não encostar na primeira igual
        c.fillStyle = n % 2 && i === n - 1 && n > 1 ? '#3b3155' : colors[(i % 2) + (Math.floor(i / 2) % 2) * 2];
        c.fill();
        c.strokeStyle = 'rgba(0,0,0,.35)';
        c.lineWidth = 2;
        c.stroke();
        c.save();
        c.rotate(a0 + seg / 2);
        c.fillStyle = '#fff';
        c.font = `700 ${font}px '${p.font}', sans-serif`;
        c.textAlign = 'right';
        c.textBaseline = 'middle';
        c.shadowColor = 'rgba(0,0,0,.8)';
        c.shadowBlur = 4;
        let label = names[i].n;
        while (label.length > 3 && c.measureText(label).width > r * 0.78) label = label.slice(0, -1);
        if (label !== names[i].n) label += '…';
        c.fillText(label, r - 12, 0);
        c.restore();
      }
      c.beginPath();
      c.arc(0, 0, size * 0.07, 0, Math.PI * 2);
      c.fillStyle = '#fff';
      c.fill();
      c.restore();
      // ponteiro
      c.beginPath();
      c.moveTo(size / 2 - size * 0.045, 2);
      c.lineTo(size / 2 + size * 0.045, 2);
      c.lineTo(size / 2, size * 0.1);
      c.closePath();
      c.fillStyle = '#ffffff';
      c.strokeStyle = 'rgba(0,0,0,.6)';
      c.lineWidth = 3;
      c.stroke();
      c.fill();
    }
    const start = performance.now();
    const step = (now) => {
      if (!cv.isConnected) return;
      const k = Math.min(1, (now - start) / ms);
      paint(end * (1 - (1 - k) ** 3));
      if (k < 1) requestAnimationFrame(step);
    };
    paint(0);
    requestAnimationFrame(step);
    timer = setTimeout(() => winnerCard(g, true), ms + 700);
  }

  // 0.7.0: os nomes somem um a um até sobrar o vencedor
  function fade(g, ms) {
    card.textContent = '';
    card.appendChild(el('div', 'ow-gw-title', g.title));
    const names = g.draw.names && g.draw.names.length ? g.draw.names : [{ ...g.draw.winner, win: 1 }];
    const grid = el('div', 'ow-gw-fade');
    if (names.length > 12) grid.classList.add('many');
    const cells = names.map((e) => { const b = el('div', 'ow-gw-box'); b.appendChild(chip(e)); grid.appendChild(b); return b; });
    card.appendChild(grid);
    const order = cells.filter((_, i) => !names[i].win);
    const last = cells[names.findIndex((x) => x.win)] || cells[0];
    // começa rápido e fica mais lento perto do fim (suspense nos últimos)
    const total = order.length;
    order.forEach((cell, i) => {
      const at = ms * (1 - ((total - i) / (total + 1)) ** 1.6);
      setTimeout(() => { if (cell.isConnected) cell.classList.add('out'); }, at);
    });
    timer = setTimeout(() => {
      last.classList.add('on');
      timer = setTimeout(() => winnerCard(g, true), 900);
    }, ms);
  }

  function boxes(g, ms) {
    card.textContent = '';
    card.appendChild(el('div', 'ow-gw-title', g.title));
    const grid = el('div', 'ow-gw-boxes');
    const names = g.draw.reel.slice(0, 12);
    const winAt = 32 % 12;
    names[winAt] = g.draw.winner;
    const cells = names.map((e) => { const b = el('div', 'ow-gw-box'); b.appendChild(chip(e)); grid.appendChild(b); return b; });
    card.appendChild(grid);
    let k = 0;
    let delay = 70;
    let elapsed = 0;
    const hop = () => {
      cells.forEach((c) => c.classList.remove('on'));
      const done = elapsed > ms * 0.8 && k % 12 === winAt;
      cells[k % 12].classList.add('on');
      if (done) { timer = setTimeout(() => winnerCard(g, true), 900); return; }
      k += 1 + (elapsed < ms * 0.5 ? Math.floor(Math.random() * 3) : 0);
      elapsed += delay;
      delay = Math.min(360, delay * 1.06);
      timer = setTimeout(hop, delay);
    };
    hop();
  }

  function draw() {
    const G = GW_TEXT[ctx.lang] || GW_TEXT.pt;
    const g = gw();
    clearTimeout(timer);
    const minigame = g && g.mode !== 'classic' && (g.status === 'game' || g.status === 'done');
    // um minigame de teste (página Minigames) por cima de um sorteio comum já feito: o cartão sai da frente
    const gm = ctx.shared.game && ctx.shared.game.game;
    const testOnTop = g && g.status === 'done' && gm && gm.status === 'running' && gm.gwId !== g.id;
    // 0.10.4: minigame terminado com confirmação de presença: o cartão do vencedor aparece para a contagem
    const gameConfirm = minigame && g.status === 'done' && g.confirm;
    const visible = g && g.status !== 'cancelled' && (!minigame || gameConfirm) && !testOnTop;
    root.classList.toggle('ow-gw-off', !visible);
    confirmTick();
    if (!visible) { card.textContent = ''; return; }
    card.style.background = rgba(p.bgColor, p.bgOpacity);
    card.style.borderColor = p.accentColor;
    if (g.status === 'done' && !g.draw && g.winner) { // minigame (ou o próximo colocado, se o 1º não confirmou)
      winnerCard(g, drawn !== `${g.id}:w${g.winners}`);
      drawn = `${g.id}:w${g.winners}`;
      return;
    }
    if (g.status === 'done' && g.draw) {
      const ms = g.draw.secs === undefined ? 6000 : revealMs(g.draw); // sorteio antigo (sem secs): 6 s como antes
      const style = g.draw.style || g.style;
      const fresh = Date.now() - (g.draw.at || 0) < ms + 2000 && drawn !== `${g.id}:${g.draw.drawNo}`;
      drawn = `${g.id}:${g.draw.drawNo}`;
      if (!fresh) winnerCard(g, false);
      else if (style === 'instant' || !ms) winnerCard(g, true);
      else if (style === 'boxes') boxes(g, ms);
      else if (style === 'wheel') wheel(g, ms);
      else if (style === 'fade') fade(g, ms);
      else roulette(g, ms);
      return;
    }
    card.textContent = '';
    card.appendChild(el('div', 'ow-gw-title', g.title));
    const line = el('div', 'ow-gw-line', g.status === 'open' ? fill(G.type, { k: g.keyword }) : G.closed);
    line.style.color = p.accentColor;
    card.appendChild(line);
    const notes = [];
    if (g.cost) notes.push(fill(G.cost, { c: g.cost, u: (ctx.shared.config && ctx.shared.config.points && ctx.shared.config.points.name) || '' }));
    if (g.onlySubs) notes.push(G.subs);
    if (g.onlyFollowers) notes.push(G.followers);
    if (notes.length) card.appendChild(el('div', 'ow-gw-notes', notes.join(' · ')));
    const count = el('div', 'ow-gw-count', fill(G.count, { n: g.count }));
    count.style.color = p.accent2Color;
    card.appendChild(count);
    if (p.showTimer && g.status === 'open' && g.endsAt) {
      const tm = el('div', 'ow-gw-timer');
      const tick = () => {
        const s = Math.max(0, Math.ceil((g.endsAt - Date.now()) / 1000));
        tm.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
        if (s > 0 && tm.isConnected) timer = setTimeout(tick, 500);
      };
      card.appendChild(tm);
      tick();
    }
    if (p.showRecent && g.recent && g.recent.length) {
      const rec = el('div', 'ow-gw-recent');
      for (const e of g.recent.slice(-8).reverse()) rec.appendChild(chip(e));
      card.appendChild(rec);
    }
  }

  return {
    update(w) {
      p = w.props;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      draw();
    },
    history() {},
    event() {},
    channel(msg) { if (['gw', 'config', 'game', 'gameEnd'].includes(msg.t)) draw(); },
    destroy() { clearTimeout(timer); clearTimeout(cfTimer); },
  };
}

// ------------------------------------------------------------------ minigame (Fase 4): canvas em games/view.js
function mountMinigame(root, ctx) {
  root.classList.add('ow-game');
  const cv = document.createElement('canvas');
  cv.className = 'ow-game-canvas';
  const hint = el('div', 'ow-game-hint', ctx.lang === 'en' ? 'The minigame shows up here during a giveaway (use "Test minigame")' : 'O minigame aparece aqui durante o sorteio (use "Testar minigame")');
  root.append(cv, hint);
  // som só no OBS (e na prévia da página Minigames, que pede); o editor e o sorteio ficam mudos para não somar com o OBS
  const view = createGameView(cv, { lang: ctx.lang, sound: !ctx.preview || Boolean(ctx.previewSound) });
  const setShown = (on) => {
    root.classList.toggle('ow-game-off', !on);
    hint.hidden = on || !ctx.preview;
  };
  view.onShow(setShown);
  setShown(false);
  const g = ctx.shared.game;
  if (g && g.game) view.setGame(g.game, g.now + (Date.now() - g.recv));
  return {
    update(w) { view.setProps(w.props); },
    history() {},
    event() {},
    channel(msg) {
      if (msg.t === 'game') view.setGame(msg.game, msg.now);
      if (msg.t === 'gameInput') view.addInput(msg.id, msg.input);
      if (msg.t === 'gameEnd') view.end(msg.id, msg.result, msg.cancelled);
      // sorteio comum novo (roleta) ou inscrições abertas: o final do jogo anterior sai da tela
      if (msg.t === 'gw' && msg.gw && (msg.gw.status === 'open' || (msg.gw.mode === 'classic' && msg.gw.draw))) view.setGame(null);
    },
    destroy() { view.destroy(); },
  };
}

/**
 * Guarda o estado do canal para redesenhar um overlay novo (editor, painel): a última mensagem de cada tipo,
 * e o jogo com os comandos e o final já aplicados.
 */
export function keepChannel(state, m) {
  if (['config', 'goals', 'top', 'alertctl', 'gw', 'stats', 'poll'].includes(m.t)) state[m.t] = m;
  else if (m.t === 'game') state.game = { ...m, game: m.game && { ...m.game, inputs: (m.game.inputs || []).slice() }, recv: Date.now() };
  else if (m.t === 'gameInput' && state.game && state.game.game && state.game.game.id === m.id) state.game.game.inputs.push(m.input);
  else if (m.t === 'gameEnd' && state.game && state.game.game && state.game.game.id === m.id) {
    if (m.cancelled) delete state.game;
    else Object.assign(state.game.game, { result: m.result, status: 'done' });
  }
}

/** Mensagem do canal com o relógio corrigido (para repetir o "game" guardado). */
export function replayChannel(state) {
  const out = Object.entries(state).filter(([k]) => k !== 'game').map(([, m]) => m);
  if (state.game) out.push({ ...state.game, now: state.game.now + (Date.now() - state.game.recv) });
  return out;
}

// ------------------------------------------------------------------ Fase 6: forma
function mountShape(root) {
  root.classList.add('ow-shape');
  const box = el('div', 'ow-shape-box');
  root.appendChild(box);
  return {
    update(w) {
      const p = w.props;
      const a = rgba(p.color, 100);
      const b = rgba(p.color2, 100);
      box.style.background = p.gradient === 'horizontal' ? `linear-gradient(90deg, ${a}, ${b})`
        : p.gradient === 'vertical' ? `linear-gradient(180deg, ${a}, ${b})`
          : p.gradient === 'radial' ? `radial-gradient(circle, ${a}, ${b})` : a;
      box.style.opacity = String(p.opacity / 100);
      box.style.borderRadius = p.shape === 'ellipse' ? '50%' : `${p.radius}px`;
      box.style.border = p.borderWidth ? `${p.borderWidth}px solid ${p.borderColor}` : 'none';
      box.style.boxShadow = p.shadow ? '0 10px 30px rgba(0,0,0,.55)' : 'none';
      root.style.backdropFilter = p.blur ? `blur(${p.blur}px)` : '';
      root.style.borderRadius = box.style.borderRadius;
    },
    history() {}, event() {}, destroy() {},
  };
}

// ------------------------------------------------------------------ Fase 6: texto rolante
function mountTicker(root) {
  root.classList.add('ow-ticker');
  const track = el('div', 'ow-ticker-track');
  root.appendChild(track);
  let p = {};
  let anim = null;
  function start() {
    if (anim) anim.cancel();
    track.textContent = '';
    // duas cópias lado a lado: quando a primeira sai, a segunda está no lugar dela (sem "pulo")
    for (let k = 0; k < 2; k += 1) track.appendChild(el('span', 'ow-ticker-item', p.text));
    const width = track.firstChild.getBoundingClientRect().width || 600;
    const ms = Math.max(2000, (width / Math.max(20, p.speed)) * 1000);
    anim = track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(-${width}px)` }], { duration: ms, iterations: Infinity });
  }
  let key = '';
  return {
    update(w) {
      p = w.props;
      root.style.fontFamily = `'${p.font}', sans-serif`;
      root.style.fontSize = `${p.fontSize}px`;
      root.style.color = p.color;
      root.style.textShadow = p.shadow ? SHADOW : 'none';
      applyBox(root, p);
      const k = `${p.text}|${p.speed}|${p.font}|${p.fontSize}|${w.w}`;
      if (k !== key) { key = k; requestAnimationFrame(start); }
    },
    history() {}, event() {},
    destroy() { if (anim) anim.cancel(); },
  };
}

// ------------------------------------------------------------------ Fase 6: vídeo (link https de .mp4/.webm)
function mountVideo(root, ctx) {
  root.classList.add('ow-video');
  const v = el('video');
  v.playsInline = true;
  v.autoplay = true;
  v.setAttribute('referrerpolicy', 'no-referrer');
  const empty = el('div', 'ow-image-empty', ctx.lang === 'en' ? 'Video: paste an https:// link (.mp4 or .webm)' : 'Vídeo: cole um link https:// (.mp4 ou .webm)');
  root.append(v, empty);
  return {
    update(w) {
      const p = w.props;
      const src = safeImageUrl(p.url);
      v.hidden = !src;
      empty.hidden = Boolean(src) || !ctx.preview;
      v.loop = p.loop;
      // na prévia do editor fica sempre mudo (o som vai só para o OBS)
      v.muted = ctx.preview || p.muted;
      v.volume = Math.max(0, Math.min(1, p.volume / 100));
      v.style.objectFit = p.fit;
      v.style.opacity = String(p.opacity / 100);
      v.style.borderRadius = `${p.radius}%`;
      if (src && v.getAttribute('src') !== src) {
        v.src = src;
        v.play().catch(() => {});
      }
    },
    history() {}, event() {},
    destroy() { v.pause(); v.removeAttribute('src'); },
  };
}

// ------------------------------------------------------------------ Fase 6: página web (iframe isolado)
// Só https. sandbox sem allow-top-navigation, allow-popups e allow-forms: a página de fora não troca o overlay,
// não abre janelas e não envia formulários. Sem allow-same-origin ela nem lê os próprios cookies;
// com allow-scripts os widgets comuns (contadores, players) funcionam.
function mountWeb(root, ctx) {
  root.classList.add('ow-web');
  const frame = el('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('loading', 'lazy');
  frame.setAttribute('allow', 'autoplay');
  frame.title = 'web';
  const empty = el('div', 'ow-image-empty', ctx.lang === 'en' ? 'Web page: paste an https:// link' : 'Página web: cole um link https://');
  root.append(frame, empty);
  return {
    update(w) {
      const p = w.props;
      const src = safeFrameUrl(p.url);
      frame.hidden = !src;
      empty.hidden = Boolean(src) || !ctx.preview;
      const z = p.zoom / 100;
      frame.style.width = `${100 / z}%`;
      frame.style.height = `${100 / z}%`;
      frame.style.transform = `scale(${z})`;
      root.style.opacity = String(p.opacity / 100);
      root.style.borderRadius = `${p.radius}%`;
      if (src && frame.getAttribute('src') !== src) frame.src = src;
      // no editor, o clique vai para o widget (arrastar), não para a página
      frame.style.pointerEvents = ctx.preview ? 'none' : '';
    },
    history() {}, event() {},
    destroy() { frame.src = 'about:blank'; },
  };
}

const MOUNT = {
  chat: mountChat, events: mountEvents, text: mountText, image: mountImage, clock: mountClock,
  alert: mountAlert, goal: mountGoal, points: mountPoints, giveaway: mountGiveaway, minigame: mountMinigame,
  shape: mountShape, ticker: mountTicker, video: mountVideo, web: mountWeb,
  // 0.8.0
  poll: mountPoll, emotes: mountEmotes, viewers: mountViewers,
  ...Object.fromEntries(LABEL_TYPES.map((k) => [k, mountLabel])),
};

// ------------------------------------------------------------------ overlay inteiro
// renderer.channel(msg) recebe do WebSocket: config, goals, top, alertctl, celebrate
export function renderOverlay(stage, overlay, { preview = false, lang = 'pt', previewSound = false } = {}) {
  stage.classList.add('ow-stage');
  stage.style.width = `${STAGE.w}px`;
  stage.style.height = `${STAGE.h}px`;
  const handles = new Map(); // id -> { type, node, h }
  const recent = [];
  const shared = { config: null, goals: [], top: [], alertctl: { paused: false, skip: 0 }, gw: null, game: null, stats: null, poll: null };
  const sound = { on: Boolean(previewSound) };

  function place(node, w, z) {
    node.style.left = `${w.x}px`;
    node.style.top = `${w.y}px`;
    node.style.width = `${w.w}px`;
    node.style.height = `${w.h}px`;
    node.style.zIndex = String(z + 1);
    node.hidden = Boolean(w.hidden);
  }

  function update(o) {
    const keep = new Set();
    (o.widgets || []).forEach((w, i) => {
      const mount = MOUNT[w.type];
      if (!mount) return;
      keep.add(w.id);
      let cur = handles.get(w.id);
      if (cur && cur.type !== w.type) {
        cur.h.destroy();
        cur.node.remove();
        cur = null;
      }
      if (!cur) {
        const node = el('div', 'ow-widget');
        node.dataset.wid = w.id;
        stage.appendChild(node);
        // 0.10.1: previewSound pode mudar depois (caixa "Som na prévia" da página Alertas)
        const h = mount(node, { preview, lang, shared, get previewSound() { return sound.on; } });
        h.update(w);
        h.history(recent);
        cur = { type: w.type, node, h };
        handles.set(w.id, cur);
      } else {
        cur.h.update(w);
      }
      place(cur.node, w, i);
      // 0.11.0: borda nas letras (todo widget com texto tem strokeOn/strokeColor/strokeWidth)
      const sp = w.props || {};
      applyStroke(cur.node, sp.strokeOn === true, sp.strokeColor, sp.strokeWidth);
    });
    for (const [id, cur] of handles) {
      if (!keep.has(id)) {
        cur.h.destroy();
        cur.node.remove();
        handles.delete(id);
      }
    }
  }

  update(overlay);

  return {
    update,
    /** 0.10.1: liga/desliga os sons da prévia (vale para os próximos alertas). */
    setPreviewSound(on) { sound.on = Boolean(on); },
    event(e) {
      recent.push(e);
      if (recent.length > 80) recent.shift();
      for (const { h } of handles.values()) h.event(e);
    },
    history(list) {
      for (const e of list) if (!recent.some((x) => x.id === e.id)) recent.push(e);
      recent.splice(0, Math.max(0, recent.length - 80));
      for (const { h } of handles.values()) h.history(list);
    },
    channel(msg) {
      if (msg.t === 'config') shared.config = msg.config;
      else if (msg.t === 'goals') shared.goals = msg.goals || [];
      else if (msg.t === 'top') shared.top = msg.top || [];
      else if (msg.t === 'alertctl') shared.alertctl = { paused: Boolean(msg.paused), skip: msg.skip || 0 };
      else if (msg.t === 'stats') shared.stats = msg.stats || null; // 0.8.0: labels e espectadores
      else if (msg.t === 'poll') shared.poll = msg.poll || null; // 0.8.0: enquete
      else if (['game', 'gameInput', 'gameEnd', 'gw'].includes(msg.t)) {
        if (msg.t === 'gw') shared.gw = msg.gw;
        else keepChannel(shared, msg);
      } else if (msg.t !== 'celebrate') return;
      for (const { h } of handles.values()) if (h.channel) h.channel(msg);
    },
    node(id) {
      const cur = handles.get(id);
      return cur ? cur.node : null;
    },
    destroy() {
      for (const { h, node } of handles.values()) {
        h.destroy();
        node.remove();
      }
      handles.clear();
    },
  };
}
