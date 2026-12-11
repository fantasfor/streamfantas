/**
 * 0.8.0: emotes de 7TV, BetterTTV e FrankerFaceZ (os do canal na Twitch e os globais).
 *
 * São palavras comuns no chat ("catJAM", "OMEGALUL"): o servidor guarda nome -> imagem e troca a palavra pelo emote
 * nas mensagens (Twitch e YouTube), então aparecem no chat, no multichat e no widget "Emotes na tela".
 * Listas públicas, sem login. Atualiza a cada 6 horas; se uma das APIs falhar, usa o que já tinha.
 * Imagens só dos endereços oficiais (cdn.7tv.app, cdn.betterttv.net, cdn.frankerfacez.com); o OBS confere de novo.
 */
const REFRESH_MS = 6 * 60 * 60_000;
const RETRY_MS = 30 * 60_000;
const MAX_EMOTES = 2500;
const MAX_PARTS = 80;
const NAME_RE = /^[^\s]{2,40}$/;

const https = (u) => {
  const s = String(u || '');
  if (s.startsWith('//')) return `https:${s}`;
  return s.startsWith('https://') ? s : '';
};

async function getJson(fetchFn, url) {
  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

function from7tv(set, out) {
  for (const em of (set && set.emotes) || []) {
    const host = em && em.data && em.data.host;
    const url = host && https(host.url);
    if (em && NAME_RE.test(em.name || '') && url) out[em.name] = `${url}/2x.webp`;
  }
}

function fromBttv(list, out) {
  for (const em of list || []) {
    if (em && NAME_RE.test(em.code || '') && /^[a-f0-9]{24}$/i.test(em.id || '')) out[em.code] = `https://cdn.betterttv.net/emote/${em.id}/2x`;
  }
}

function fromFfz(data, out) {
  for (const set of Object.values((data && data.sets) || {})) {
    for (const em of (set && set.emoticons) || []) {
      const urls = (em && em.urls) || {};
      const url = https(urls['2'] || urls['1']);
      if (NAME_RE.test(em.name || '') && url) out[em.name] = url;
    }
  }
}

/** Busca as listas (globais + do canal). Devolve { nome: url }. */
export async function fetchThirdParty(fetchFn, twitchId) {
  const out = {};
  const id = String(twitchId || '').replace(/\D/g, '');
  const [g7, gb, c7, cb, cf] = await Promise.all([
    getJson(fetchFn, 'https://7tv.io/v3/emote-sets/global'),
    getJson(fetchFn, 'https://api.betterttv.net/3/cached/emotes/global'),
    id ? getJson(fetchFn, `https://7tv.io/v3/users/twitch/${id}`) : null,
    id ? getJson(fetchFn, `https://api.betterttv.net/3/cached/users/twitch/${id}`) : null,
    id ? getJson(fetchFn, `https://api.frankerfacez.com/v1/room/id/${id}`) : null,
  ]);
  const ok = Boolean(g7 || gb || c7 || cb || cf);
  // globais primeiro: os do canal vencem quando o nome se repete
  from7tv(g7, out);
  fromBttv(gb, out);
  fromFfz(cf, out);
  fromBttv(cb && cb.channelEmotes, out);
  fromBttv(cb && cb.sharedEmotes, out);
  from7tv(c7 && c7.emote_set, out);
  const entries = Object.entries(out).slice(0, MAX_EMOTES);
  return { ok, map: Object.fromEntries(entries) };
}

/** Troca palavras que são emotes por partes { t: 'emote' }. Não mexe em quem já é emote. */
export function applyEmotes(parts, map) {
  if (!map || !parts || !parts.length) return parts;
  const out = [];
  for (const p of parts) {
    if (p.t !== 'text' || !p.v || out.length >= MAX_PARTS) { out.push(p); continue; }
    const tokens = String(p.v).split(/(\s+)/);
    let buf = '';
    for (const tk of tokens) {
      const url = tk && Object.prototype.hasOwnProperty.call(map, tk) ? map[tk] : '';
      if (url && out.length < MAX_PARTS - 2) {
        if (buf) out.push({ t: 'text', v: buf });
        buf = '';
        out.push({ t: 'emote', v: tk, url, src: '3p' });
      } else buf += tk;
    }
    if (buf) out.push({ t: 'text', v: buf });
  }
  return out;
}

export class ThirdPartyEmotes {
  constructor(core) {
    this.core = core;
    this.map = null;
    this.at = 0;
    this.busy = null;
  }

  async load() {
    if (this.map) return;
    const saved = (await this.core.ctx.storage.get('emotes3p')) || {};
    this.map = saved.map || {};
    this.at = saved.at || 0;
  }

  /** Atualiza em segundo plano quando venceu (não atrasa o chat). */
  async refreshIfOld() {
    await this.load();
    const now = this.core.now();
    if (this.busy || now - this.at < (Object.keys(this.map).length ? REFRESH_MS : RETRY_MS)) return;
    const deps = this.core.deps;
    if (!deps.fetchFn) return;
    this.at = now; // não tenta de novo enquanto busca nem logo depois de uma falha
    this.busy = (async () => {
      try {
        const uid = await this.core.uid();
        const id = deps.twitchBroadcasterId && uid ? await deps.twitchBroadcasterId(uid).catch(() => '') : '';
        const r = await fetchThirdParty(deps.fetchFn, id);
        if (r.ok) {
          this.map = r.map;
          await this.core.ctx.storage.put('emotes3p', { at: now, map: this.map });
        }
      } finally {
        this.busy = null;
      }
    })();
    if (this.core.ctx.waitUntil) this.core.ctx.waitUntil(this.busy);
  }

  async annotate(events) {
    const chats = events.filter((e) => e.kind === 'chat' && e.parts);
    if (!chats.length) return;
    await this.load();
    this.refreshIfOld().catch(() => {});
    if (!Object.keys(this.map).length) return;
    for (const e of chats) e.parts = applyEmotes(e.parts, this.map);
  }
}
