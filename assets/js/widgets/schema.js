// Esquema dos overlays e widgets: UMA fonte para o editor (formulários), para o OBS (desenho)
// e para o servidor (validação ao salvar: servidor/src/overlays.js importa este arquivo).
// Não use nada do navegador aqui (roda também no Cloudflare Worker e no Node dos testes).
//
// Widget = { id, type, name, x, y, w, h, hidden, props: {...} }   (posição em pixels da tela 1920x1080)
// Para um widget novo: acrescente em WIDGETS (com phase e props) e o desenho em widgets/render.js.

export const STAGE = { w: 1920, h: 1080 };
export const MAX_WIDGETS = 40;
export const MAX_OVERLAYS = 20;

export const FONTS = ['Inter', 'Roboto', 'Montserrat', 'Poppins', 'Barlow Condensed', 'Oswald', 'Bebas Neue', 'Cinzel', 'Spectral', 'Lilita One', 'Press Start 2P'];

// tipos de evento (chat e "últimos eventos"); os da Twitch e YouTube de verdade chegam nas fases 2 e 3
export const EVENT_KINDS = ['follow', 'sub', 'gift', 'bits', 'raid', 'superchat', 'supersticker', 'member', 'milestone', 'redeem'];

// tipos de propriedade:
//   text {max} | textarea {max} | color | number {min,max,step} | bool | select {options} | font | datetime
//   url {media: 'image'|'audio'} (só https; com media aparece o botão "Enviar do computador")
//   frame (página de fora: só https) | ref (id de outra coisa do canal: meta, perfil de alertas)
// group: onde o widget aparece na galeria do editor (site = coisas do StreamFantas, content = seu conteúdo,
// external = coisas de fora do site).
const P = {
  font: (def = 'Inter') => ({ type: 'font', def }),
  size: (def, min = 8, max = 200) => ({ type: 'number', def, min, max, step: 1 }),
  color: (def) => ({ type: 'color', def }),
  pct: (def) => ({ type: 'number', def, min: 0, max: 100, step: 5 }),
  bool: (def) => ({ type: 'bool', def }),
};

/** 0.11.0: borda nas letras (contorno), igual em todo widget com texto. */
export const STROKE_PROPS = {
  strokeOn: { type: 'bool', def: false },
  strokeColor: { type: 'color', def: '#000000' },
  strokeWidth: { type: 'number', def: 2, min: 1, max: 10, step: 1, unit: 'px' },
};
const stroke = () => ({ ...STROKE_PROPS });

export const WIDGETS = {
  chat: {
    phase: 2,
    group: 'site',
    size: [560, 640],
    props: {
      platforms: { type: 'select', options: ['both', 'twitch', 'youtube'], def: 'both' },
      font: P.font('Inter'),
      fontSize: P.size(24, 10, 72),
      textColor: P.color('#ffffff'),
      nameBold: P.bool(true),
      showPlatform: P.bool(true),
      showBadges: P.bool(true),
      maxMessages: { type: 'number', def: 12, min: 1, max: 50, step: 1 },
      hideAfter: { type: 'number', def: 10, min: 0, max: 600, step: 1 }, // 0.11.0: some após 10 s (0 = não some)
      direction: { type: 'select', options: ['bottom', 'top'], def: 'bottom' },
      animation: { type: 'select', options: ['slide', 'fade', 'none'], def: 'slide' },
      msgBgColor: P.color('#0c0a10'),
      msgBgOpacity: P.pct(55),
      bgColor: P.color('#000000'),
      bgOpacity: P.pct(0),
      shadow: P.bool(true),
      // Fase 6: aparência configurável
      nameColorMode: { type: 'select', options: ['user', 'platform', 'custom'], def: 'user' },
      nameColor: P.color('#a970ff'),
      lineHeight: { type: 'number', def: 130, min: 100, max: 220, step: 5 },
      radius: { type: 'number', def: 10, min: 0, max: 40, step: 1 },
      padding: { type: 'number', def: 10, min: 0, max: 40, step: 1 },
      gap: { type: 'number', def: 6, min: 0, max: 40, step: 1 },
      ...stroke(), // 0.11.0: substitui o antigo textOutline (migrado em sanitizeWidget)
      platformBorder: P.bool(true),
      // 0.11.0: cor da barra à esquerda da mensagem
      barMode: { type: 'select', options: ['platform', 'user', 'solid'], def: 'platform' },
      barTwitch: P.color('#a970ff'),
      barYoutube: P.color('#ff4f4f'),
      barSolid: P.color('#a970ff'),
      barWidth: { type: 'number', def: 4, min: 1, max: 16, step: 1, unit: 'px' },
      inline: P.bool(true),
      hideCommands: P.bool(false),
      hideBots: P.bool(false),
      botNames: { type: 'text', max: 300, def: 'nightbot, streamelements, streamlabs, moobot, fossabot, wizebot' },
      // 0.10.1: borda de cada mensagem, caixa do chat (fundo, imagem, borda e imagem na borda)
      msgBorderWidth: { type: 'number', def: 0, min: 0, max: 10, step: 1 },
      msgBorderColor: P.color('#ffffff'),
      msgBorderOpacity: P.pct(60),
      bgImage: { type: 'url', max: 600, def: '', media: 'image' },
      bgImageFit: { type: 'select', options: ['cover', 'contain', 'tile', 'stretch'], def: 'cover' },
      bgImageOpacity: P.pct(100),
      boxRadius: { type: 'number', def: 0, min: 0, max: 60, step: 1 },
      boxPadding: { type: 'number', def: 0, min: 0, max: 60, step: 1 },
      boxBorderWidth: { type: 'number', def: 0, min: 0, max: 40, step: 1 },
      boxBorderColor: P.color('#a970ff'),
      boxBorderImage: { type: 'url', max: 600, def: '', media: 'image' },
      boxBorderSlice: { type: 'number', def: 30, min: 1, max: 50, step: 1 },
    },
  },
  text: {
    phase: 2,
    group: 'content',
    size: [700, 120],
    props: {
      text: { type: 'textarea', max: 500, def: 'StreamFantas' },
      font: P.font('Cinzel'),
      fontSize: P.size(64, 8, 300),
      color: P.color('#ffffff'),
      bold: P.bool(true),
      italic: P.bool(false),
      align: { type: 'select', options: ['left', 'center', 'right'], def: 'center' },
      shadow: P.bool(true),
      ...stroke(),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(0),
    },
  },
  image: {
    phase: 2,
    group: 'content',
    size: [400, 400],
    props: {
      url: { type: 'url', max: 600, def: '', media: 'image' },
      fit: { type: 'select', options: ['contain', 'cover', 'fill'], def: 'contain' },
      opacity: P.pct(100),
      radius: { type: 'number', def: 0, min: 0, max: 50, step: 1 },
    },
  },
  clock: {
    phase: 2,
    group: 'site',
    size: [420, 140],
    props: {
      mode: { type: 'select', options: ['clock', 'countdown', 'countup'], def: 'clock' },
      target: { type: 'datetime', def: '' },
      label: { type: 'text', max: 80, def: '' },
      doneText: { type: 'text', max: 80, def: '00:00' },
      showSeconds: P.bool(true),
      font: P.font('Barlow Condensed'),
      fontSize: P.size(80, 12, 300),
      color: P.color('#ffffff'),
      labelColor: P.color('#a970ff'),
      shadow: P.bool(true),
      ...stroke(),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(0),
    },
  },
  events: {
    phase: 2,
    group: 'site',
    size: [460, 420],
    props: {
      follow: P.bool(true),
      sub: P.bool(true),
      gift: P.bool(true),
      bits: P.bool(true),
      raid: P.bool(true),
      superchat: P.bool(true),
      supersticker: P.bool(true),
      member: P.bool(true),
      milestone: P.bool(true),
      redeem: P.bool(true),
      maxItems: { type: 'number', def: 6, min: 1, max: 20, step: 1 },
      showPlatform: P.bool(true),
      font: P.font('Inter'),
      fontSize: P.size(22, 10, 64),
      color: P.color('#ffffff'),
      accentColor: P.color('#a970ff'),
      ...stroke(),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(55),
    },
  },
  // Fase 3. O visual de cada tipo de alerta fica na página Alertas (vale para todos os overlays);
  // aqui só onde aparece e quais tipos este widget mostra.
  alert: {
    phase: 3,
    group: 'site',
    size: [900, 420],
    props: {
      profile: { type: 'ref', def: '' }, // Fase 6: perfil de alertas (vazio = o principal)
      follow: P.bool(true),
      sub: P.bool(true),
      resub: P.bool(true), // 0.10.6
      gift: P.bool(true),
      bits: P.bool(true),
      raid: P.bool(true),
      superchat: P.bool(true),
      supersticker: P.bool(true),
      member: P.bool(true),
      milestone: P.bool(true),
      redeem: P.bool(true),
      layout: { type: 'select', options: ['above', 'side', 'textOnly'], def: 'above' },
      sounds: P.bool(true),
      tts: P.bool(true),
    },
  },
  goal: {
    phase: 3,
    group: 'site',
    size: [720, 110],
    props: {
      goalId: { type: 'ref', def: '' },
      style: { type: 'select', options: ['bar', 'thin', 'pill'], def: 'bar' },
      showTitle: P.bool(true),
      showNumbers: P.bool(true),
      showPercent: P.bool(false),
      showEnd: P.bool(true),
      font: P.font('Barlow Condensed'),
      fontSize: P.size(30, 10, 120),
      textColor: P.color('#ffffff'),
      barColor: P.color('#a970ff'),
      barColor2: P.color('#ff4f9a'),
      trackColor: P.color('#0c0a10'),
      trackOpacity: P.pct(70),
      ...stroke(),
      celebrate: P.bool(true),
    },
  },
  points: {
    phase: 3,
    group: 'site',
    size: [420, 420],
    props: {
      title: { type: 'text', max: 60, def: 'Top da live' },
      count: { type: 'number', def: 5, min: 1, max: 20, step: 1 },
      showPlatform: P.bool(true),
      font: P.font('Inter'),
      fontSize: P.size(24, 10, 72),
      color: P.color('#ffffff'),
      accentColor: P.color('#ffd166'),
      ...stroke(),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(55),
    },
  },
  // Fase 4. As regras do sorteio ficam na página Sorteio; aqui só o visual.
  giveaway: {
    phase: 4,
    group: 'site',
    size: [900, 520],
    props: {
      showRecent: P.bool(true),
      showTimer: P.bool(true),
      confetti: P.bool(true),
      font: P.font('Barlow Condensed'),
      fontSize: P.size(34, 12, 96),
      color: P.color('#ffffff'),
      accentColor: P.color('#a970ff'),
      accent2Color: P.color('#ff4f5e'),
      ...stroke(),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(80),
    },
  },
  minigame: {
    phase: 4,
    group: 'site',
    size: [1920, 1080],
    props: {
      names: { type: 'select', options: ['auto', 'all', 'top'], def: 'auto' },
      nameSize: { type: 'number', def: 18, min: 10, max: 40, step: 1 },
      showFeed: P.bool(true),
      showBoard: P.bool(true),
      sceneOpacity: P.pct(100),
      colorA: P.color('#a970ff'),
      colorB: P.color('#ff4f5e'),
      confetti: P.bool(true),
      ...stroke(),
      // 0.7.0: efeitos sonoros gerados no próprio OBS (golpes, tiros, motor, vitória)
      sound: P.bool(true),
      volume: { type: 'number', def: 50, min: 0, max: 100, step: 5 },
    },
  },
  // ---------------------------------------------------------------- Fase 6
  shape: {
    phase: 6,
    group: 'content',
    size: [500, 200],
    props: {
      shape: { type: 'select', options: ['rect', 'ellipse'], def: 'rect' },
      color: P.color('#a970ff'),
      gradient: { type: 'select', options: ['none', 'horizontal', 'vertical', 'radial'], def: 'none' },
      color2: P.color('#ff4f5e'),
      opacity: P.pct(80),
      radius: { type: 'number', def: 16, min: 0, max: 300, step: 1 },
      borderWidth: { type: 'number', def: 0, min: 0, max: 40, step: 1 },
      borderColor: P.color('#ffffff'),
      shadow: P.bool(false),
      blur: { type: 'number', def: 0, min: 0, max: 30, step: 1 }, // vidro fosco atrás da forma
    },
  },
  ticker: {
    phase: 6,
    group: 'content',
    size: [1920, 60],
    props: {
      text: { type: 'textarea', max: 500, def: 'Bem-vindos à live! Sigam o canal e digitem !pontos no chat.' },
      speed: { type: 'number', def: 120, min: 20, max: 400, step: 10 }, // pixels por segundo
      font: P.font('Barlow Condensed'),
      fontSize: P.size(34, 10, 120),
      color: P.color('#ffffff'),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(70),
      shadow: P.bool(true),
      ...stroke(),
    },
  },
  video: {
    phase: 6,
    group: 'external',
    size: [640, 360],
    props: {
      url: { type: 'url', max: 600, def: '' }, // link https de um arquivo .mp4/.webm
      loop: P.bool(true),
      muted: P.bool(true),
      volume: P.pct(60),
      fit: { type: 'select', options: ['contain', 'cover', 'fill'], def: 'cover' },
      opacity: P.pct(100),
      radius: { type: 'number', def: 0, min: 0, max: 50, step: 1 },
    },
  },
  web: {
    phase: 6,
    group: 'external',
    size: [800, 450],
    props: {
      url: { type: 'frame', max: 600, def: '' },
      zoom: { type: 'number', def: 100, min: 25, max: 300, step: 5 },
      opacity: P.pct(100),
      radius: { type: 'number', def: 0, min: 0, max: 50, step: 1 },
    },
  },
  // ---------------------------------------------------------------- 0.8.0
  // Enquete: as perguntas ficam na página Enquete; aqui só o visual.
  poll: {
    phase: 8,
    group: 'site',
    size: [640, 380],
    props: {
      pollShow: { type: 'select', options: ['both', 'percent', 'votes'], def: 'both' },
      showTimer: P.bool(true),
      pollHint: P.bool(true),
      pollHide: P.bool(true),
      pollResultSecs: { type: 'number', def: 30, min: 0, max: 600, step: 5 },
      font: P.font('Barlow Condensed'),
      fontSize: P.size(28, 10, 96),
      color: P.color('#ffffff'),
      barColor: P.color('#a970ff'),
      accentColor: P.color('#ffd166'),
      trackColor: P.color('#0c0a10'),
      ...stroke(),
      bgColor: P.color('#0c0a10'),
      bgOpacity: P.pct(75),
      radius: { type: 'number', def: 14, min: 0, max: 40, step: 1 },
    },
  },
  // Emotes do chat animados na tela (Twitch, 7TV/BTTV/FFZ e emoji; do YouTube só os emoji)
  emotes: {
    phase: 8,
    group: 'site',
    size: [1920, 1080],
    props: {
      emDirection: { type: 'select', options: ['up', 'down', 'float'], def: 'up' },
      emMax: { type: 'number', def: 30, min: 1, max: 150, step: 1 },
      emSize: { type: 'number', def: 72, min: 16, max: 256, step: 4 },
      emDuration: { type: 'number', def: 6, min: 2, max: 20, step: 1 },
      emPerMessage: { type: 'number', def: 3, min: 1, max: 20, step: 1 },
      platforms: { type: 'select', options: ['both', 'twitch', 'youtube'], def: 'both' },
      emTwitch: P.bool(true),
      emThird: P.bool(true),
      emEmoji: P.bool(true),
      emOnlySubs: P.bool(false),
      emBlocked: { type: 'text', max: 300, def: '' },
    },
  },
  // Espectadores ao vivo (Twitch e YouTube, separados e somados)
  viewers: {
    phase: 8,
    group: 'labels',
    size: [460, 90],
    props: {
      // 0.5.8: padrão compacto numa linha só: [ícone Twitch] [ícone YouTube] [total]
      vwShow: { type: 'select', options: ['sum', 'all', 'both', 'twitch', 'youtube'], def: 'sum' },
      // 0.11.0: visual do modo "Só o total": ícones das plataformas conectadas, bolinha vermelha ou só o número
      vwSumStyle: { type: 'select', options: ['icons', 'dot', 'plain'], def: 'icons' },
      lbTitle: { type: 'text', max: 60, def: '' },
      showPlatform: P.bool(true),
      ...labelLook(),
    },
  },
  lastFollow: labelWidget('Último seguidor', '{nome}'),
  lastSub: labelWidget('Último sub', '{nome} ({meses} meses)'),
  lastGift: labelWidget('Último sub de presente', '{nome} deu {quantidade}'),
  lastBits: labelWidget('Últimos bits', '{nome} · {valor} bits', { lbMode: { type: 'select', options: ['last', 'best'], def: 'last' } }),
  lastRaid: labelWidget('Último raid', '{nome} ({quantidade})'),
  lastMember: labelWidget('Último membro', '{nome}'),
  lastSuperchat: labelWidget('Último Super Chat', '{nome} · {valor}', { lbMode: { type: 'select', options: ['last', 'best'], def: 'last' } }),
  topSupporter: labelWidget('Top do dia', '{posicao}. {nome} · {valor}', {
    lbPeriod: { type: 'select', options: ['day', 'week'], def: 'day' },
    lbMetric: { type: 'select', options: ['bits', 'superchat', 'gift', 'chat'], def: 'bits' },
    count: { type: 'number', def: 3, min: 1, max: 10, step: 1 },
  }, [380, 200]),
  sessionCount: labelWidget('Seguidores na live', '{valor}', {
    lbCount: { type: 'select', options: ['follow', 'sub', 'gift', 'bits', 'raid', 'member', 'superchat', 'chat'], def: 'follow' },
  }),
};

/** Visual comum das labels (0.8.0). */
function labelLook() {
  return {
    lbLayout: { type: 'select', options: ['stack', 'inline'], def: 'stack' },
    align: { type: 'select', options: ['left', 'center', 'right'], def: 'left' },
    font: P.font('Barlow Condensed'),
    fontSize: P.size(30, 10, 120),
    color: P.color('#ffffff'),
    accentColor: P.color('#a970ff'),
    bgColor: P.color('#0c0a10'),
    bgOpacity: P.pct(60),
    radius: { type: 'number', def: 12, min: 0, max: 40, step: 1 },
    shadow: P.bool(true),
    ...stroke(),
    lbAnim: P.bool(true),
  };
}

/** Label de evento: caixa própria com título + texto ({nome}, {valor}, {quantidade}, {meses}, {posicao}). */
function labelWidget(title, text, extra = {}, size = [420, 96]) {
  return {
    phase: 8,
    group: 'labels',
    label: true,
    size,
    props: {
      ...extra,
      lbTitle: { type: 'text', max: 60, def: title },
      lbText: { type: 'text', max: 120, def: text },
      lbEmpty: { type: 'text', max: 60, def: '—' },
      showPlatform: P.bool(true),
      ...labelLook(),
    },
  };
}

export const WIDGET_GROUPS = ['site', 'labels', 'content', 'external'];

export const ACTIVE_TYPES = Object.keys(WIDGETS).filter((k) => !WIDGETS[k].soon);

// ------------------------------------------------------------------ validação (servidor e editor)
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const ID_RE = /^[A-Za-z0-9_-]{4,24}$/;

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const cleanText = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, max);

/**
 * Endereço de imagem/som aceito: só https (ou vazio). Exceção: http://localhost e 127.0.0.1,
 * para os arquivos enviados funcionarem no teste local (o servidor local roda sem https).
 */
export function safeImageUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const local = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    return u.protocol === 'https:' || local ? u.toString().slice(0, 600) : '';
  } catch (e) {
    return '';
  }
}

/** Página de fora dentro do overlay (widget "Página web"): só https, sem usuário/senha no endereço. */
export function safeFrameUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    return u.toString().slice(0, 600);
  } catch (e) {
    return '';
  }
}

export function cleanProp(spec, value) {
  const v = value === undefined ? spec.def : value;
  switch (spec.type) {
    case 'text': return cleanText(v, spec.max || 200).replace(/[\r\n]+/g, ' ');
    case 'textarea': return cleanText(v, spec.max || 500);
    case 'color': return COLOR_RE.test(String(v)) ? String(v).toLowerCase() : spec.def;
    case 'number': {
      const n = Number(v);
      return Number.isFinite(n) ? clamp(Math.round(n / (spec.step || 1)) * (spec.step || 1), spec.min, spec.max) : spec.def;
    }
    case 'bool': return v === true || v === 'true';
    case 'select': {
      // 0.10.1: vozes antigas (se:Brian...) viram a voz nova do mesmo idioma
      const x = spec.aliases && spec.aliases[v] ? spec.aliases[v] : v;
      return spec.options.includes(x) ? x : spec.def;
    }
    case 'font': return FONTS.includes(v) ? v : spec.def;
    case 'url': return safeImageUrl(v);
    case 'frame': return safeFrameUrl(v);
    case 'datetime': return DATETIME_RE.test(String(v)) ? String(v) : '';
    case 'ref': return ID_RE.test(String(v)) ? String(v) : '';
    default: return spec.def;
  }
}

export function defaultProps(type) {
  const out = {};
  for (const [k, spec] of Object.entries(WIDGETS[type].props)) out[k] = spec.def;
  return out;
}

/** Widget novo, já no meio da tela. */
export function newWidget(type, id) {
  const [w, h] = WIDGETS[type].size;
  return { id, type, name: '', x: Math.round((STAGE.w - w) / 2), y: Math.round((STAGE.h - h) / 2), w, h, hidden: false, props: defaultProps(type) };
}

/** Limpa um widget vindo do navegador. Devolve null se o tipo não existe. */
export function sanitizeWidget(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const def = WIDGETS[raw.type];
  if (!def || def.soon) return null;
  const id = ID_RE.test(String(raw.id)) ? String(raw.id) : null;
  if (!id) return null;
  const w = clamp(Math.round(Number(raw.w) || def.size[0]), 20, STAGE.w * 2);
  const h = clamp(Math.round(Number(raw.h) || def.size[1]), 20, STAGE.h * 2);
  const props = {};
  const src = raw.props && typeof raw.props === 'object' ? raw.props : {};
  for (const [k, spec] of Object.entries(def.props)) props[k] = cleanProp(spec, src[k]);
  // 0.11.0: o antigo "Contorno preto no texto" do chat vira a borda nas letras (preta, 2 px)
  if (raw.type === 'chat' && src.textOutline === true && src.strokeOn === undefined) Object.assign(props, { strokeOn: true, strokeColor: '#000000', strokeWidth: 2 });
  return {
    id,
    type: raw.type,
    name: cleanText(raw.name, 40).replace(/[\r\n]+/g, ' '),
    x: clamp(Math.round(Number(raw.x) || 0), -w + 20, STAGE.w - 20),
    y: clamp(Math.round(Number(raw.y) || 0), -h + 20, STAGE.h - 20),
    w,
    h,
    hidden: raw.hidden === true,
    props,
  };
}

/** Limpa nome + widgets de um overlay. Ids repetidos ficam só uma vez. */
export function sanitizeOverlay(raw) {
  const seen = new Set();
  const widgets = [];
  for (const w of Array.isArray(raw && raw.widgets) ? raw.widgets.slice(0, MAX_WIDGETS) : []) {
    const clean = sanitizeWidget(w);
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id);
      widgets.push(clean);
    }
  }
  const name = cleanText(raw && raw.name, 60).replace(/[\r\n]+/g, ' ').trim() || 'Overlay';
  return { name, widgets };
}
