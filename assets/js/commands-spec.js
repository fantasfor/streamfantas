// Aba Comandos (0.7.0): comandos personalizados, comandos prontos e temporizadores.
// UMA fonte para a página (formulários) e para o servidor (validação em settings.js e respostas em servidor/src/commands.js).
// Não use nada do navegador aqui.
import { cleanBySpec, cleanName } from './widgets/settings.js';

const bool = (def) => ({ type: 'bool', def });
const num = (def, min, max, step = 1) => ({ type: 'number', def, min, max, step });

export const MAX_CUSTOM = 50;
export const MAX_TIMERS = 10;
export const MAX_ALIASES = 5;
export const PERMS = ['all', 'sub', 'mod'];

/**
 * Comandos prontos. platform: onde funcionam (o YouTube não tem seguidores, categoria nem idade da conta pela API).
 * perm: quem pode usar. names: como chamar (português e inglês).
 */
export const BUILTIN = {
  uptime: { platform: 'both', perm: 'all', names: ['!uptime', '!tempo'], def: true },
  followage: { platform: 'twitch', perm: 'all', names: ['!followage', '!seguindo'], def: true },
  accountage: { platform: 'twitch', perm: 'all', names: ['!accountage', '!idadeconta'], def: false },
  so: { platform: 'both', perm: 'mod', names: ['!so', '!shoutout'], def: true },
  game: { platform: 'twitch', perm: 'all', names: ['!game', '!jogo'], def: true },
  title: { platform: 'both', perm: 'all', names: ['!title', '!titulo'], def: true },
  comandos: { platform: 'both', perm: 'all', names: ['!comandos', '!commands'], def: true },
};
export const BUILTIN_KEYS = Object.keys(BUILTIN);

// comandos de pontos (points.js): os nomes ficam reservados e não podem virar comando personalizado
export const POINTS_NAMES = ['!pontos', '!points', '!top', '!dar', '!give', '!loja', '!resgatar', '!comprar', '!redeem', '!unir', '!link'];
export const GAME_NAMES = ['!atacar', '!attack', '!defender', '!defend', '!turbo'];

export const BUILTIN_SPEC = {
  enabled: bool(true),
  cooldown: num(10, 0, 3600),
};

export const CUSTOM_SPEC = {
  enabled: bool(true),
  name: { type: 'text', max: 30, def: '!novo' },
  aliases: { type: 'text', max: 160, def: '' },
  response: { type: 'text', max: 400, def: '' },
  perm: { type: 'select', options: PERMS, def: 'all' },
  cooldown: num(10, 0, 3600),
  userCooldown: num(0, 0, 3600),
  platforms: { type: 'select', options: ['both', 'twitch', 'youtube'], def: 'both' },
};

export const TIMER_SPEC = {
  enabled: bool(true),
  name: { type: 'text', max: 40, def: 'Aviso' },
  message: { type: 'text', max: 400, def: '' },
  interval: num(15, 5, 240),
  minLines: num(5, 0, 500),
  // enviar no YouTube gasta 50 de cota por mensagem: por padrão só na Twitch
  platforms: { type: 'select', options: ['twitch', 'both', 'youtube'], def: 'twitch' },
};

export const COMMANDS_GLOBAL_SPEC = {
  enabled: bool(true),
  replyYouTube: bool(false),
};

const ID_RE = /^[A-Za-z0-9_-]{4,24}$/;

/** Nome de comando: uma palavra, minúscula, começando com "!" (ex.: "Discord" -> "!discord"). */
export function cleanCommandName(v) {
  const w = String(v || '').trim().toLowerCase().split(/\s+/)[0].replace(/^!+/, '').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 29);
  return w ? `!${w}` : '';
}

export function cleanAliases(v) {
  const out = [];
  for (const raw of String(v || '').split(/[\s,;]+/)) {
    const n = cleanCommandName(raw);
    if (n && !out.includes(n)) out.push(n);
    if (out.length >= MAX_ALIASES) break;
  }
  return out.join(' ');
}

/** Texto que vai para o chat: uma linha e sem começar com "/" ou "." (não vira comando da Twitch) nem "!" (não chama outro comando). */
export function safeReply(text, max = 450) {
  return String(text || '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/^[\s/.\\!]+/, '').trim().slice(0, max);
}

export function cleanCommands(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = cleanBySpec(COMMANDS_GLOBAL_SPEC, src);
  const b = src.builtin && typeof src.builtin === 'object' ? src.builtin : {};
  out.builtin = {};
  for (const k of BUILTIN_KEYS) out.builtin[k] = cleanBySpec(BUILTIN_SPEC, { enabled: BUILTIN[k].def, ...(b[k] || {}) });
  const reserved = new Set([...POINTS_NAMES, ...GAME_NAMES, ...BUILTIN_KEYS.flatMap((k) => BUILTIN[k].names)]);
  const seen = new Set();
  const names = new Set();
  out.custom = [];
  for (const [i, c] of (Array.isArray(src.custom) ? src.custom.slice(0, MAX_CUSTOM) : []).entries()) {
    const id = ID_RE.test(String(c && c.id)) ? String(c.id) : `cmd${i + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const x = { id, ...cleanBySpec(CUSTOM_SPEC, c) };
    x.name = cleanCommandName(x.name) || `!comando${i + 1}`;
    x.aliases = cleanAliases(x.aliases).split(' ').filter((a) => a && a !== x.name && !reserved.has(a) && !names.has(a)).join(' ');
    // nome repetido ou de um comando pronto: fica salvo, mas desligado (a página avisa)
    x.clash = reserved.has(x.name) || names.has(x.name);
    if (x.clash) x.enabled = false;
    names.add(x.name);
    for (const a of x.aliases.split(' ').filter(Boolean)) names.add(a);
    out.custom.push(x);
  }
  out.timers = [];
  const tseen = new Set();
  for (const [i, tm] of (Array.isArray(src.timers) ? src.timers.slice(0, MAX_TIMERS) : []).entries()) {
    const id = ID_RE.test(String(tm && tm.id)) ? String(tm.id) : `tmr${i + 1}`;
    if (tseen.has(id)) continue;
    tseen.add(id);
    const x = { id, ...cleanBySpec(TIMER_SPEC, tm) };
    x.name = cleanName(x.name, `Aviso ${i + 1}`);
    out.timers.push(x);
  }
  return out;
}

/** Quem pode: all < sub (sub, membro, VIP) < mod (moderador e dono do canal). */
export function userLevel(e) {
  const b = (e && e.user && e.user.badges) || [];
  if (b.includes('broadcaster') || b.includes('moderator')) return 2;
  if (b.includes('subscriber') || b.includes('member') || b.includes('vip')) return 1;
  return 0;
}
export const permLevel = (perm) => Math.max(0, PERMS.indexOf(perm));
