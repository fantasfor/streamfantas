// Configurações do canal (Fase 3): alertas, metas, pontos e moderação.
// UMA fonte para as páginas do painel (formulários), para o OBS (alertas) e para o servidor
// (servidor/src/realtime.js valida tudo com sanitizeSettings antes de gravar).
// Não use nada do navegador aqui.
import { cleanProp } from './schema.js';
import { cleanGiveaway } from '../games/giveaway-spec.js';
import { cleanCommands } from '../commands-spec.js';
import { TTS_VOICE_IDS, DEFAULT_VOICE, LEGACY_VOICES } from '../tts.js';
import { TTS_EFFECTS } from '../voice-fx.js'; // 0.10.4

// 0.10.6: resub (sub de volta) tem alerta próprio; o evento continua sendo um sub (metas e contadores contam igual)
export const ALERT_TYPES = ['follow', 'sub', 'resub', 'gift', 'bits', 'raid', 'superchat', 'supersticker', 'member', 'milestone', 'redeem'];
// de onde vem cada alerta (para o painel mostrar o ícone certo)
export const ALERT_PLATFORM = {
  follow: 'twitch', sub: 'twitch', resub: 'twitch', gift: 'both', bits: 'twitch', raid: 'twitch',
  superchat: 'youtube', supersticker: 'youtube', member: 'youtube', milestone: 'youtube', redeem: 'both',
};
// tipos que têm mensagem do espectador (podem ter leitura em voz)
export const ALERT_HAS_MESSAGE = ['sub', 'resub', 'bits', 'superchat', 'supersticker', 'milestone'];

export const GOAL_TYPES = ['follow', 'sub', 'bits', 'superchat', 'member', 'manual'];
export const MAX_GOALS = 20;
export const MAX_STORE = 30;
export const MAX_VARIATIONS = 5;
export const MAX_ALERT_PROFILES = 8;   // Fase 6: conjuntos de alertas com nome
export const MAX_PRESETS = 12;         // Fase 6: predefinições de sorteio salvas na conta

const ID_RE = /^[A-Za-z0-9_-]{4,24}$/;

const DEFAULT_TEXT = {
  follow: '{nome} começou a seguir!',
  sub: '{nome} se inscreveu! ({meses} meses, tier {tier})',
  resub: '{nome} renovou o sub: {meses} meses!',
  gift: '{nome} deu {quantidade} sub(s) de presente!',
  bits: '{nome} mandou {valor}!',
  raid: '{nome} chegou com uma raid de {quantidade}!',
  superchat: '{nome} mandou um Super Chat de {valor}!',
  supersticker: '{nome} mandou um Super Sticker de {valor}!',
  member: '{nome} virou membro!',
  milestone: '{nome} é membro há {meses} meses!',
  redeem: '{nome} resgatou {item}!',
};

// palavrões comuns (o streamer edita a lista na página Moderação); comparação por palavra inteira
export const DEFAULT_BANNED = [
  'porra', 'caralho', 'merda', 'puta', 'puto', 'fdp', 'buceta', 'cacete', 'arrombado', 'viado', 'vsf', 'vtnc', 'pqp',
  'fuck', 'fucking', 'shit', 'bitch', 'cunt', 'nigger', 'faggot',
];

const num = (def, min, max, step = 1) => ({ type: 'number', def, min, max, step });
const bool = (def) => ({ type: 'bool', def });

export const ALERT_SPEC = {
  enabled: bool(true),
  text: { type: 'text', max: 200, def: '' },
  showMessage: bool(true),
  image: { type: 'url', max: 600, def: '', media: 'visual' }, // 0.10.0: imagem ou vídeo (MP4/WEBM)
  imageSize: num(0, 0, 800, 10), // 0 = tamanho automático
  sound: { type: 'url', max: 600, def: '', media: 'audio' },
  noSound: bool(false), // 0.10.8: sem som escolhido toca o som padrão do tipo; marcado = silêncio
  volume: num(70, 0, 100, 5),
  duration: num(6, 2, 30),
  animIn: { type: 'select', options: ['fade', 'slideDown', 'slideUp', 'zoom', 'bounce', 'none'], def: 'zoom' },
  animOut: { type: 'select', options: ['fade', 'slideUp', 'slideDown', 'zoom', 'none'], def: 'fade' },
  font: { type: 'font', def: 'Lilita One' },
  fontSize: num(48, 16, 120),
  textColor: { type: 'color', def: '#ffffff' },
  accentColor: { type: 'color', def: '#a970ff' },
  textShadow: bool(true),
  // 0.11.0: borda nas letras
  strokeOn: bool(false),
  strokeColor: { type: 'color', def: '#000000' },
  strokeWidth: { ...num(2, 1, 10), unit: 'px' },
  tts: bool(false),
  // 0.10.2: frase falada no alerta, com as mesmas variáveis do texto (ex.: "{nome} começou a seguir"). Vazia = não fala.
  ttsText: { type: 'text', max: 200, def: '' },
  // 0.10.4: voz e velocidade da frase ('default' = a voz de "Geral e leitura em voz")
  ttsVoice: { type: 'select', options: ['default', ...TTS_VOICE_IDS], def: 'default', voices: true, aliases: LEGACY_VOICES },
  ttsRate: num(100, 50, 200, 5),
  ttsEffect: { type: 'select', options: ['default', ...TTS_EFFECTS], def: 'default' }, // 0.10.4: efeito na voz da frase
};

// Fase 6: o formulário de cada alerta separado em grupos
export const ALERT_GROUPS = {
  media: ['image', 'imageSize', 'sound', 'noSound', 'volume'], // 0.10.8: noSound
  // 0.10.4: a frase falada (com voz e velocidade) fica logo abaixo do texto; sem grupo "Voz" separado
  text: ['text', 'ttsText', 'ttsVoice', 'ttsRate', 'ttsEffect', 'showMessage', 'tts', 'font', 'fontSize', 'textColor', 'accentColor', 'textShadow', 'strokeOn', 'strokeColor', 'strokeWidth'],
  anim: ['animIn', 'animOut', 'duration'],
};

// variação por valor: vale a partir de "min" (bits, valor do Super Chat, quantidade de presentes, viewers da raid, meses)
// campos vazios usam os do alerta normal
export const VARIATION_SPEC = {
  min: num(1000, 1, 100000000),
  text: { type: 'text', max: 200, def: '' },
  image: { type: 'url', max: 600, def: '', media: 'visual' },
  sound: { type: 'url', max: 600, def: '', media: 'audio' },
  accentColor: { type: 'color', def: '#ffd166' },
};

export const ALERTS_GLOBAL_SPEC = {
  gap: num(2, 0, 30),
  ttsEnabled: bool(false),
  ttsLang: { type: 'select', options: ['pt-BR', 'en-US', 'es-ES'], def: 'pt-BR' },
  ttsVolume: num(80, 0, 100, 5),
  ttsMaxChars: num(150, 20, 300),
  ttsMinValue: num(0, 0, 100000000),
  // 0.10.0: voz escolhida ('auto' = voz do computador no idioma acima, como antes)
  ttsVoice: { type: 'select', options: ['auto', ...TTS_VOICE_IDS], def: 'auto', voices: true, aliases: LEGACY_VOICES },
  ttsRate: num(100, 50, 200, 5), // 0.10.4: velocidade da leitura em %
  ttsEffect: { type: 'select', options: TTS_EFFECTS, def: 'none' }, // 0.10.4: efeito engraçado na voz
};

// 0.10.0: aba TTS. TTS pago com pontos pelo chat (!tts texto) e a voz padrão de tudo que fala.
export const TTS_SPEC = {
  enabled: bool(false),
  command: { type: 'text', max: 24, def: '!tts' },
  cost: num(100, 0, 1000000000),
  voice: { type: 'select', options: TTS_VOICE_IDS, def: DEFAULT_VOICE, voices: true, aliases: LEGACY_VOICES },
  viewerVoice: bool(true),          // quem manda pode escolher a voz: !tts brian hello
  viewerEffect: bool(true),         // 0.10.4: quem manda pode escolher o efeito: !tts monstro oi
  who: { type: 'select', options: ['all', 'sub'], def: 'all' },
  volume: num(80, 0, 100, 5),
  rate: num(100, 50, 200, 5),       // 0.10.4: velocidade da fala em %
  effect: { type: 'select', options: TTS_EFFECTS, def: 'none' }, // 0.10.4: efeito padrão
  maxChars: num(200, 20, 300),
  cooldown: num(10, 0, 3600),       // segundos entre dois TTS (de qualquer pessoa)
  userCooldown: num(60, 0, 86400),  // segundos entre dois TTS da mesma pessoa
  showText: bool(true),             // mostra o texto na tela (no widget de alertas) enquanto fala
};

export const GOAL_SPEC = {
  title: { type: 'text', max: 60, def: 'Meta' },
  type: { type: 'select', options: GOAL_TYPES, def: 'follow' },
  target: num(100, 1, 1000000000),
  start: num(0, 0, 1000000000),
  endsAt: { type: 'datetime', def: '' },
  endsAtTs: num(0, 0, 4102444800000), // a mesma data em milissegundos (o navegador calcula com o fuso do streamer)
  sound: { type: 'url', max: 600, def: '', media: 'audio' },
};

export const POINTS_SPEC = {
  enabled: bool(true),
  name: { type: 'text', max: 24, def: 'pontos' },
  perMinute: num(2, 0, 1000),
  perMessage: num(1, 0, 1000),
  messageCooldown: num(60, 0, 3600),
  follow: num(50, 0, 1000000),
  sub: num(300, 0, 1000000),
  member: num(300, 0, 1000000),
  bitsPer100: num(10, 0, 100000),
  superchatPerUnit: num(10, 0, 100000),
  cmdPontos: bool(true),
  cmdTop: bool(true),
  cmdLoja: bool(true),
  allowUnite: bool(true),
  replyYouTube: bool(false),
  // 0.11.1: quem não ganha pontos e fica fora do ranking (cada opção vale sozinha)
  exBroadcaster: bool(true),                        // o próprio streamer
  exBots: bool(true),                               // bots conhecidos + nome terminado em "bot"
  exAllow: { type: 'text', max: 300, def: '' },     // nomes que parecem bot mas não são
  exMods: bool(false),
  exVips: bool(false),
  exSubs: bool(false),                              // subs da Twitch e membros do YouTube
  exUsers: { type: 'text', max: 1000, def: '' },     // nomes separados por vírgula ou espaço
  // 0.10.1: visual da vitrine pública (desligado = cores do site)
  vitCustom: bool(false),
  vitBgColor: { type: 'color', def: '#120e1a' },
  vitBgImage: { type: 'url', max: 600, def: '', media: 'image' },
  vitBgImageOpacity: num(35, 0, 100, 5),
  vitCardColor: { type: 'color', def: '#1d1728' },
  vitCardOpacity: num(90, 0, 100, 5),
  vitTextColor: { type: 'color', def: '#f3eefc' },
  vitAccentColor: { type: 'color', def: '#a970ff' },
  vitFont: { type: 'font', def: 'Inter' },
  // 0.11.0: borda nas letras da vitrine
  vitStrokeOn: bool(false),
  vitStrokeColor: { type: 'color', def: '#000000' },
  vitStrokeWidth: { ...num(1, 1, 6), unit: 'px' },
};
/** 0.10.1: campos do visual da vitrine (a vitrine pública recebe só estes). */
export const VIT_LOOK_KEYS = ['vitCustom', 'vitBgColor', 'vitBgImage', 'vitBgImageOpacity', 'vitCardColor', 'vitCardOpacity', 'vitTextColor', 'vitAccentColor', 'vitFont', 'vitStrokeOn', 'vitStrokeColor', 'vitStrokeWidth'];

export const STORE_ITEM_SPEC = {
  enabled: bool(true),
  name: { type: 'text', max: 40, def: 'Recompensa' },
  cost: num(100, 1, 1000000000),
  // 0.10.0: 'tts' (fala o texto de quem comprou) e 'game' (abre um minigame no chat)
  action: { type: 'select', options: ['alert', 'sound', 'message', 'tts', 'game'], def: 'alert' },
  sound: { type: 'url', max: 600, def: '', media: 'audio' },
  text: { type: 'text', max: 200, def: '' },
  cooldown: num(30, 0, 3600),
  // 0.8.0: loja completa
  description: { type: 'text', max: 200, def: '' },
  image: { type: 'url', max: 600, def: '', media: 'image' },
  stock: num(0, 0, 1000000),        // 0 = sem limite
  perUser: num(0, 0, 1000),         // 0 = sem limite (conta desde a última reposição do estoque)
  userCooldown: num(0, 0, 86400),   // segundos entre resgates da mesma pessoa
  approval: bool(false),            // vai para a fila: o streamer aprova (toca o alerta) ou recusa (devolve os pontos)
  needText: bool(false),            // pede um texto junto (ex.: "!resgatar 2 nome da música")
  // 0.10.0: comando de compra direto (ex.: !arena) e opções das ações novas
  command: { type: 'text', max: 24, def: '' },
  voice: { type: 'select', options: ['default', ...TTS_VOICE_IDS], def: 'default', voices: true, aliases: LEGACY_VOICES },
  rate: num(100, 50, 200, 5),       // 0.10.4: velocidade da fala do item TTS em %
  effect: { type: 'select', options: ['default', ...TTS_EFFECTS], def: 'default' }, // 0.10.4
  game:{ type: 'select', options: ['arena', 'shooter', 'race'], def: 'arena' },
  gameKeyword: { type: 'text', max: 24, def: '!entrar' },
  gameMinutes: num(1, 1, 10),
};

export const MOD_SPEC = {
  bannedWords: { type: 'list', max: 300, def: DEFAULT_BANNED },
  blockedUsers: { type: 'list', max: 500, def: [] },
  hideBlockedChat: bool(true),
  censorChat: bool(false),
};

// ------------------------------------------------------------------ limpeza
function cleanList(v, max) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[\n,]/);
  const out = [];
  for (const raw of arr) {
    const s = String(raw || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().toLowerCase().replace(/^@/, '').slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export function cleanBySpec(spec, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k, s] of Object.entries(spec)) {
    out[k] = s.type === 'list' ? cleanList(src[k] === undefined ? s.def : src[k], s.max) : cleanProp(s, src[k]);
  }
  return out;
}

const cleanId = (v, fallback) => (ID_RE.test(String(v)) ? String(v) : fallback);

export function defaultAlert(type) {
  return { ...cleanBySpec(ALERT_SPEC, {}), text: DEFAULT_TEXT[type], tts: false, variations: [] };
}

function cleanAlertTypes(srcTypes) {
  const types = {};
  for (const type of ALERT_TYPES) {
    let r = srcTypes && srcTypes[type];
    // 0.10.6: quem já tinha configurado o sub antes do resub existir: o resub começa com o mesmo visual e som
    if (!r && type === 'resub' && srcTypes && srcTypes.sub) r = { ...srcTypes.sub, text: DEFAULT_TEXT.resub, variations: [] };
    const base = cleanBySpec(ALERT_SPEC, { ...defaultAlert(type), ...(r || {}) });
    if (!base.text) base.text = DEFAULT_TEXT[type];
    const vars = Array.isArray(r && r.variations) ? r.variations.slice(0, MAX_VARIATIONS) : [];
    base.variations = vars.map((v) => cleanBySpec(VARIATION_SPEC, v)).sort((a, b) => a.min - b.min);
    types[type] = base;
  }
  return types;
}

/** Nome escolhido pela pessoa (uma linha, sem caracteres de controle). */
export function cleanName(v, fallback, max = 40) {
  const s = String(v || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
  return s || fallback;
}

function cleanAlerts(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  const profiles = [];
  for (const [i, pr] of (Array.isArray(src.profiles) ? src.profiles.slice(0, MAX_ALERT_PROFILES) : []).entries()) {
    const id = cleanId(pr && pr.id, `prof${i + 1}`);
    if (seen.has(id)) continue;
    seen.add(id);
    profiles.push({ id, name: cleanName(pr && pr.name, `Perfil ${i + 2}`), types: cleanAlertTypes(pr && pr.types) });
  }
  return { global: cleanBySpec(ALERTS_GLOBAL_SPEC, src.global), types: cleanAlertTypes(src.types), mainName: cleanName(src.mainName, 'Principal'), profiles };
}

/** Os alertas de um perfil ('' ou um id que não existe = o principal). */
export function alertTypesFor(alerts, profileId) {
  if (!alerts) return null;
  const pr = profileId && (alerts.profiles || []).find((x) => x.id === profileId);
  return pr ? pr.types : alerts.types;
}

function cleanPresets(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  const giveaway = [];
  for (const [i, pr] of (Array.isArray(src.giveaway) ? src.giveaway.slice(0, MAX_PRESETS) : []).entries()) {
    const id = cleanId(pr && pr.id, `gwp${i + 1}`);
    if (seen.has(id)) continue;
    seen.add(id);
    giveaway.push({ id, name: cleanName(pr && pr.name, `Sorteio ${i + 1}`), opts: cleanGiveaway(pr && pr.opts) });
  }
  return { giveaway };
}

function cleanGoals(raw) {
  const seen = new Set();
  const out = [];
  for (const [i, g] of (Array.isArray(raw) ? raw.slice(0, MAX_GOALS) : []).entries()) {
    const id = cleanId(g && g.id, `goal${i + 1}`);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, ...cleanBySpec(GOAL_SPEC, g) });
  }
  return out;
}

function cleanPoints(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  const store = [];
  for (const [i, it] of (Array.isArray(src.store) ? src.store.slice(0, MAX_STORE) : []).entries()) {
    const id = cleanId(it && it.id, `item${i + 1}`);
    if (seen.has(id)) continue;
    seen.add(id);
    const item = { id, ...cleanBySpec(STORE_ITEM_SPEC, it) };
    item.command = cleanCmdWord(item.command, '');
    item.gameKeyword = cleanCmdWord(item.gameKeyword, '!entrar');
    if (item.action === 'tts') {
      item.needText = true; // TTS sem texto não tem o que falar
      item.stock = 0; // 0.10.1: TTS não tem estoque nem limite por pessoa (o servidor também não conta)
      item.perUser = 0;
    }
    store.push(item);
  }
  const out = cleanBySpec(POINTS_SPEC, src);
  out.name = out.name.trim() || 'pontos';
  return { ...out, store };
}

/**
 * 0.10.7: conflitos de comando dos itens da loja. Regra (a mesma do servidor): primeiro os comandos prontos da loja e
 * dos pontos, depois o comando da aba TTS (se ligada), depois o comando de cada item (o primeiro da lista vence).
 * Devolve { [id do item]: 'builtin' | 'tts' | 'dup' } só para os itens que perdem o comando.
 */
export function storeCommandClash(points, tts) {
  const out = {};
  if (!points || !Array.isArray(points.store)) return out;
  const builtin = new Set(['!pontos', '!points', '!top', '!loja', '!resgatar', '!comprar', '!redeem', '!unir', '!link', `!${String(points.name || '').toLowerCase()}`]);
  const seen = new Set();
  for (const it of points.store) {
    if (!it.enabled || !it.command) continue;
    if (builtin.has(it.command)) out[it.id] = 'builtin';
    else if (tts && tts.enabled && it.command === tts.command) out[it.id] = 'tts';
    else if (seen.has(it.command)) out[it.id] = 'dup';
    seen.add(it.command);
  }
  return out;
}

/** Comando de uma palavra, minúsculo, começando com ! (vazio = sem comando). */export function cleanCmdWord(v, fallback) {
  const w = String(v || '').trim().toLowerCase().split(/\s+/)[0].replace(/[^\p{L}\p{N}!_-]/gu, '').slice(0, 24);
  if (!w || w === '!') return fallback;
  return w.startsWith('!') ? w : `!${w}`;
}

function cleanTts(raw) {
  const o = cleanBySpec(TTS_SPEC, raw);
  o.command = cleanCmdWord(o.command, '!tts');
  return o;
}

export const SETTINGS_PARTS = ['alerts', 'goals', 'points', 'moderation', 'presets', 'commands', 'tts'];

export function sanitizePart(part, raw) {
  switch (part) {
    case 'alerts': return cleanAlerts(raw);
    case 'goals': return cleanGoals(raw);
    case 'points': return cleanPoints(raw);
    case 'moderation': return cleanBySpec(MOD_SPEC, raw);
    case 'presets': return cleanPresets(raw);
    case 'commands': return cleanCommands(raw); // 0.7.0: aba Comandos
    case 'tts': return cleanTts(raw); // 0.10.0: aba TTS
    default: return null;
  }
}

export function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(SETTINGS_PARTS.map((p) => [p, sanitizePart(p, src[p])]));
}

// ------------------------------------------------------------------ uso comum (servidor e OBS)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const reCache = new Map();

/** Troca palavras proibidas (palavra inteira, sem diferença de maiúsculas) por ***. */
export function censor(text, words) {
  if (!text || !words || !words.length) return text || '';
  const key = words.join('\n');
  let re = reCache.get(key);
  if (!re) {
    re = new RegExp(`(^|[^\\p{L}\\p{N}])(${words.map(escapeRe).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'giu');
    if (reCache.size > 20) reCache.clear();
    reCache.set(key, re);
  }
  return String(text).replace(re, (_, pre) => `${pre}***`);
}

export function hasBanned(text, words) {
  return censor(text, words) !== String(text || '');
}

/** 0.10.6: qual alerta (tipo) um evento usa: resub tem o seu, o resto usa o tipo do evento. */
export function alertTypeOf(e) {
  return e && e.kind === 'sub' && e.resub ? 'resub' : e && e.kind;
}

/** Alerta a usar para um valor: a maior variação com min <= valor, por cima do alerta normal. */
export function pickVariation(cfg, value) {
  let chosen = null;
  for (const v of cfg.variations || []) if (Number(value) >= v.min) chosen = v;
  if (!chosen) return cfg;
  return {
    ...cfg,
    text: chosen.text || cfg.text,
    image: chosen.image || cfg.image,
    sound: chosen.sound || cfg.sound,
    accentColor: chosen.accentColor || cfg.accentColor,
    variation: chosen.min,
  };
}

/** Variáveis do texto do alerta a partir do evento. */
export function alertVars(e) {
  return {
    nome: (e.user && e.user.name) || '?',
    valor: e.amount || (e.value != null ? String(e.value) : ''),
    mensagem: e.text || '',
    meses: e.months != null ? String(e.months) : '1',
    sequencia: e.streak ? String(e.streak) : (e.months != null ? String(e.months) : '1'), // 0.10.6: meses seguidos
    tier: e.tier || '1',
    quantidade: e.count != null ? String(e.count) : (e.value != null ? String(e.value) : '1'),
    item: e.item || '',
  };
}

/** Texto em pedaços: [{ t: 'text'|'var', k, v }] (o OBS destaca as variáveis com a cor de destaque). */
export function fillTemplate(template, vars) {
  const parts = [];
  const re = /\{(nome|valor|mensagem|meses|sequencia|tier|quantidade|item)\}/g;
  let last = 0;
  let m;
  while ((m = re.exec(template))) {
    if (m.index > last) parts.push({ t: 'text', v: template.slice(last, m.index) });
    parts.push({ t: 'var', k: m[1], v: vars[m[1]] ?? '' });
    last = m.index + m[0].length;
  }
  if (last < template.length) parts.push({ t: 'text', v: template.slice(last) });
  return parts;
}
