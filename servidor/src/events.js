/**
 * Formato único dos eventos que vão para o painel e para os overlays (multichat, últimos eventos, alertas...).
 *
 *   { id, at, platform: 'twitch'|'youtube', kind, test?,
 *     user: { id, name, color, badges: [...] },
 *     parts: [{ t: 'text', v } | { t: 'emote', v: nome, url }],   (chat)
 *     amount?: '10 bits' | 'R$ 20,00', count?, months?, text? }
 *
 * kind: chat | follow | sub | gift | bits | raid | superchat | member | deleted
 * badges: broadcaster | moderator | vip | subscriber | member | verified
 * Imagens de emote só dos endereços oficiais (o overlay confere de novo antes de mostrar).
 */
import { randomToken } from './crypto.js';

const TWITCH_EMOTE = (id) => `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/dark/2.0`;
const clip = (s, n) => String(s ?? '').slice(0, n);
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

// ------------------------------------------------------------------ Twitch (EventSub channel.chat.message)
const TWITCH_BADGES = { broadcaster: 'broadcaster', moderator: 'moderator', vip: 'vip', subscriber: 'subscriber', founder: 'subscriber', partner: 'verified' };

/**
 * 0.10.5: imagens das insígnias da mensagem (até 4), na ordem da Twitch. map = chatBadges() ({ 'set/versão': url }).
 * -> [{ s: set_id, u: url }] (só endereços oficiais da Twitch).
 */
export function badgeImages(map, raw) {
  if (!map) return [];
  const out = [];
  for (const b of raw || []) {
    const u = map[`${b.set_id}/${b.id}`];
    if (u && u.startsWith('https://static-cdn.jtvnw.net/') && out.length < 4) out.push({ s: clip(b.set_id, 30), u: clip(u, 200) });
  }
  return out;
}

export function fromTwitchChat(ev, at = Date.now()) {
  const badges = [...new Set((ev.badges || []).map((b) => TWITCH_BADGES[b.set_id]).filter(Boolean))];
  const parts = [];
  for (const f of (ev.message && ev.message.fragments) || []) {
    if (f.type === 'emote' && f.emote && f.emote.id) parts.push({ t: 'emote', v: clip(f.text, 60), url: TWITCH_EMOTE(f.emote.id) });
    else parts.push({ t: 'text', v: clip(f.text, 500) });
  }
  if (!parts.length) parts.push({ t: 'text', v: clip(ev.message && ev.message.text, 500) });
  const out = {
    id: `tw-${clip(ev.message_id, 64)}`,
    at,
    platform: 'twitch',
    kind: 'chat',
    user: { id: clip(ev.chatter_user_id, 32), name: clip(ev.chatter_user_name || ev.chatter_user_login, 60), color: COLOR_RE.test(ev.color || '') ? ev.color : '', badges },
    parts,
  };
  if (ev.cheer && ev.cheer.bits) out.amount = `${Number(ev.cheer.bits) || 0} bits`;
  return out;
}

// ------------------------------------------------------------------ Twitch (outros avisos do EventSub)
const tier = (t) => String(Math.max(1, Math.round((Number(t) || 1000) / 1000)));
const twUser = (id, name, login, anonymous) => ({
  id: anonymous ? '' : clip(id, 32), name: anonymous ? 'Anônimo' : clip(name || login, 60), color: '', badges: [],
});

/**
 * Avisos do EventSub (seguidor, subs, bits, raid, live). msgId = Twitch-Eventsub-Message-Id (o mesmo nos reenvios).
 * Devolve null para o que não vira evento (ex.: sub ganha de presente: o alerta é o do presente).
 */
export function fromTwitchNotification(type, ev, msgId, at = Date.now()) {
  const base = { id: `tw-${clip(msgId, 80)}`, at, platform: 'twitch' };
  switch (type) {
    case 'channel.follow':
      return { ...base, kind: 'follow', value: 1, user: twUser(ev.user_id, ev.user_name, ev.user_login) };
    case 'channel.subscribe':
      if (ev.is_gift) return null;
      return { ...base, kind: 'sub', months: 1, tier: tier(ev.tier), value: 1, user: twUser(ev.user_id, ev.user_name, ev.user_login) };
    case 'channel.subscription.message': {
      const months = Number(ev.cumulative_months) || 1;
      // 0.10.6: resub tem alerta próprio (resub: true); streak = meses seguidos (só vem se a pessoa quis mostrar)
      return { ...base, kind: 'sub', resub: months > 1, months, streak: Number(ev.streak_months) || 0, tier: tier(ev.tier), value: months, text: clip(ev.message && ev.message.text, 500), user: twUser(ev.user_id, ev.user_name, ev.user_login) };
    }
    case 'channel.subscription.gift': {
      const count = Number(ev.total) || 1;
      return { ...base, kind: 'gift', count, tier: tier(ev.tier), value: count, user: twUser(ev.user_id, ev.user_name, ev.user_login, ev.is_anonymous) };
    }
    case 'channel.cheer': {
      const bits = Number(ev.bits) || 0;
      return { ...base, kind: 'bits', value: bits, amount: `${bits} bits`, text: clip(ev.message, 500), user: twUser(ev.user_id, ev.user_name, ev.user_login, ev.is_anonymous) };
    }
    case 'channel.raid': {
      const viewers = Number(ev.viewers) || 0;
      return { ...base, kind: 'raid', count: viewers, value: viewers, user: twUser(ev.from_broadcaster_user_id, ev.from_broadcaster_user_name, ev.from_broadcaster_user_login) };
    }
    case 'stream.online': return { ...base, kind: 'live', on: true };
    case 'stream.offline': return { ...base, kind: 'live', on: false };
    default: return null;
  }
}

const micros = (v) => Math.round((Number(v) || 0) / 10000) / 100; // 5000000 -> 5

// ------------------------------------------------------------------ YouTube (liveChatMessages)
export function fromYouTube(item, at = Date.now()) {
  const s = item.snippet || {};
  const a = item.authorDetails || {};
  const badges = [];
  if (a.isChatOwner) badges.push('broadcaster');
  if (a.isChatModerator) badges.push('moderator');
  if (a.isChatSponsor) badges.push('member');
  if (a.isVerified) badges.push('verified');
  const base = {
    id: `yt-${clip(item.id, 120)}`,
    at: Date.parse(s.publishedAt) || at,
    platform: 'youtube',
    user: { id: clip(a.channelId, 40), name: clip(a.displayName, 60), color: '', badges },
  };
  const text = clip(s.displayMessage, 500);
  switch (s.type) {
    case 'textMessageEvent':
      return { ...base, kind: 'chat', parts: [{ t: 'text', v: clip((s.textMessageDetails || {}).messageText || text, 500) }] };
    case 'superChatEvent': {
      const d = s.superChatDetails || {};
      return { ...base, kind: 'superchat', amount: clip(d.amountDisplayString, 30), value: micros(d.amountMicros), currency: clip(d.currency, 3), text: clip(d.userComment, 300) };
    }
    case 'superStickerEvent': {
      const d = s.superStickerDetails || {};
      return { ...base, kind: 'supersticker', amount: clip(d.amountDisplayString, 30), value: micros(d.amountMicros), currency: clip(d.currency, 3), text: clip(d.superStickerMetadata && d.superStickerMetadata.altText, 120) };
    }
    case 'newSponsorEvent':
      return { ...base, kind: 'member', value: 1, text: clip((s.newSponsorDetails || {}).memberLevelName, 60) };
    case 'memberMilestoneChatEvent': {
      const d = s.memberMilestoneChatDetails || {};
      const months = Number(d.memberMonth) || 0;
      return { ...base, kind: 'milestone', months, value: months, text: clip(d.userComment, 300) };
    }
    case 'membershipGiftingEvent': {
      const count = Number((s.membershipGiftingDetails || {}).giftMembershipsCount) || 1;
      return { ...base, kind: 'gift', count, value: count };
    }
    case 'messageDeletedEvent':
      return { ...base, kind: 'deleted', target: `yt-${clip((s.messageDeletedDetails || {}).deletedMessageId, 120)}` };
    default:
      return null; // banimentos, enquetes etc.: ignorados por enquanto
  }
}

// ------------------------------------------------------------------ eventos de teste (botão "Testar")
const NAMES = ['GuerreiroDoNorte', 'Ana_Plays', 'PixelPirata', 'LoboSolitario', 'MestreDasPocoes', 'CapitaoFarofa', 'NinjaDoAcai', 'DragaoSonolento'];
const COLORS = ['#ff4d6d', '#a970ff', '#39d98a', '#ffd166', '#4cc9f0', '#f77f00'];
const LINES = [
  'boa noite chat!', 'que jogada!!', 'primeira vez aqui, curti demais', 'GG', 'qual build você está usando?',
  'manda um salve pro pessoal do YouTube', 'hoje sai o boss?', 'kkkkkkk', 'essa música é boa demais',
];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const TEST_TYPES = ['chat', 'follow', 'sub', 'resub', 'gift', 'bits', 'raid', 'superchat', 'supersticker', 'member', 'milestone', 'redeem'];

const brl = (n) => `R$ ${n.toFixed(2).replace('.', ',')}`;

/** Evento falso do botão "Testar". value (opcional) força o valor, para testar as variações por valor. */
export function testEvent(type, platform, at = Date.now(), value) {
  const p = platform === 'youtube' || platform === 'twitch' ? platform : pick(['twitch', 'youtube']);
  const name = pick(NAMES);
  const badges = [];
  if (Math.random() < 0.3) badges.push(p === 'twitch' ? 'subscriber' : 'member');
  if (Math.random() < 0.15) badges.push('moderator');
  const base = { id: `test-${randomToken(9)}`, at, platform: p, test: true, user: { id: 'test', name, color: p === 'twitch' ? pick(COLORS) : '', badges } };
  const v = (list) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : pick(list));
  switch (type) {
    case 'follow': return { ...base, platform: 'twitch', kind: 'follow', value: 1 };
    case 'sub': {
      const months = v([1, 3, 12, 24]);
      return { ...base, platform: 'twitch', kind: 'sub', months, tier: pick(['1', '1', '2', '3']), value: months, text: months > 1 ? 'mais um mês com vocês!' : '' };
    }
    case 'resub': { // 0.10.6: alerta próprio de resub
      const months = v([2, 6, 12, 24]);
      return { ...base, platform: 'twitch', kind: 'sub', resub: true, months, streak: Math.max(1, months - pick([0, 0, 1, 3])), tier: pick(['1', '1', '2', '3']), value: months, text: 'mais um mês com vocês!' };
    }
    case 'gift': { const count = v([1, 5, 10]); return { ...base, kind: 'gift', count, tier: '1', value: count }; }
    case 'bits': { const bits = v([100, 500, 1000, 5000]); return { ...base, platform: 'twitch', kind: 'bits', value: bits, amount: `${bits} bits`, text: 'toma esses bits!' }; }
    case 'raid': { const n = v([12, 48, 230]); return { ...base, platform: 'twitch', kind: 'raid', count: n, value: n }; }
    case 'superchat': { const n = v([5, 20, 100]); return { ...base, platform: 'youtube', kind: 'superchat', value: n, currency: 'BRL', amount: brl(n), text: 'valeu pela live!' }; }
    case 'supersticker': { const n = v([5, 10, 50]); return { ...base, platform: 'youtube', kind: 'supersticker', value: n, currency: 'BRL', amount: brl(n), text: 'Figurinha' }; }
    case 'member': return { ...base, platform: 'youtube', kind: 'member', value: 1, text: 'Membro' };
    case 'milestone': { const m = v([2, 6, 12]); return { ...base, platform: 'youtube', kind: 'milestone', months: m, value: m, text: 'amo esse canal!' }; }
    case 'redeem': return { ...base, kind: 'redeem', item: 'Recompensa de teste', mode: 'alert', sound: '', text: '' };
    default: return { ...base, kind: 'chat', parts: [{ t: 'text', v: pick(LINES) }] };
  }
}

// ------------------------------------------------------------------ 0.8.0: simulador
// Tipos que o simulador entende além de TEST_TYPES: resub, ytgift (presente de membros), entry (entrar no
// sorteio), vote (enquete), emotes (chuva de emotes) — os três últimos viram mensagens de chat.
export const SIM_TYPES = [...TEST_TYPES, 'ytgift', 'entry', 'vote', 'emotes'];
const SIM_EMOTES = [
  { v: 'Kappa', url: TWITCH_EMOTE('25') }, { v: 'PogChamp', url: TWITCH_EMOTE('305954156') },
  { v: 'LUL', url: TWITCH_EMOTE('425618') }, { v: '<3', url: TWITCH_EMOTE('9') },
];

/** Nome do espectador simulado (o mesmo nome = o mesmo espectador nos pontos). */
export function simName(v) {
  return String(v || '').replace(/[^\p{L}\p{N}_ .-]/gu, '').trim().slice(0, 25);
}

/**
 * Evento do simulador. real = true: passa pelo caminho dos eventos de verdade (metas, pontos, labels,
 * comandos, sorteio, enquete), marcado com sim: true e com um espectador "sim-<nome>".
 * real = false: igual ao botão "Testar" (só aparece na tela).
 */
export function simEvent({ type, platform, name, value, text, real = true, keyword = '', badge = '' }, at = Date.now()) {
  const kind = type === 'resub' ? 'sub' : type === 'ytgift' ? 'gift' : ['entry', 'vote', 'emotes'].includes(type) ? 'chat' : type;
  const plat = type === 'ytgift' ? 'youtube' : platform;
  const e = testEvent(type === 'resub' ? 'resub' : kind, plat, at, Number(value) > 1 || type !== 'resub' ? value : 6);
  if (type === 'resub' && text) e.text = String(text).replace(/[\r\n]+/g, ' ').slice(0, 300); // 0.10.6: mensagem escrita no simulador
  const n = simName(name);
  if (n) e.user.name = n;
  // insígnia escolhida no simulador (sem sorteio de sub/mod, para testar permissões de comandos)
  e.user.badges = badge === 'mod' ? ['moderator'] : badge === 'sub' ? [e.platform === 'youtube' ? 'member' : 'subscriber'] : [];
  if (kind === 'chat') {
    let msg = String(text || '').replace(/[\r\n]+/g, ' ').slice(0, 300);
    if (type === 'entry') msg = keyword || '!entrar';
    if (type === 'vote') msg = `!votar ${Math.max(1, Math.round(Number(value) || 1))}`;
    if (type === 'emotes') {
      const list = e.platform === 'twitch' ? SIM_EMOTES : [];
      e.parts = [{ t: 'text', v: 'olha isso ' }];
      for (let i = 0; i < 3; i += 1) {
        if (list.length) {
          const em = pick(list);
          e.parts.push({ t: 'emote', v: em.v, url: em.url }, { t: 'text', v: ' ' });
        }
      }
      e.parts.push({ t: 'text', v: pick(['🔥🔥', '😂', '❤️ 🎉', '👏👏']) });
    } else e.parts = [{ t: 'text', v: msg || pick(LINES) }];
  }
  if (kind === 'superchat' || kind === 'supersticker') e.amount = brl(Number(e.value) || 0);
  if (!real) return e;
  delete e.test;
  e.sim = true;
  e.id = `sim-${randomToken(9)}`;
  e.user.id = `sim-${(n || e.user.name).toLowerCase().replace(/\s+/g, '_')}`;
  return e;
}
