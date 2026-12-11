/**
 * 0.8.0: números da live para as labels do OBS e o contador de espectadores.
 *
 * storage "stats": {
 *   session: { since, counts: { follow, sub, gift, bits, raid, member, superchat, chat } },
 *   last: { follow, sub, gift, bits, raid, member, superchat }   (último de cada tipo: { n, p, v, a?, m?, at })
 *   best: { bits, superchat }                                     (maior da sessão)
 *   day: { key, by: { bits|superchat|gift|chat: { nome: total } } }, week: { key, by }
 * }
 * Contam eventos de verdade e os do simulador (sim); os do botão "Testar" (test) não.
 * A sessão recomeça quando a live liga (ou pelo botão "Zerar sessão").
 *
 * Espectadores ao vivo (tarefa "viewers" do alarme, só com live e alguém conectado):
 *   Twitch: GET /helix/streams (token de app) a cada 60 s.
 *   YouTube: videos.list liveStreamingDetails (1 unidade) a cada 120 s, só com a leitura do chat ligada.
 */
import { COST } from './youtube.js';

export const STAT_KINDS = ['follow', 'sub', 'gift', 'bits', 'raid', 'member', 'superchat'];
export const TOP_METRICS = ['bits', 'superchat', 'gift', 'chat'];
const MAX_NAMES = 300;
const SAVE_MS = 15_000;
const PUSH_MS = 1000;
const VIEWERS_TW_MS = 60_000;
const VIEWERS_YT_MS = 120_000;
const TOP_N = 10;

const ZONE = 'America/Sao_Paulo';
export function dayKey(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}
/** Semana começando na segunda-feira (data da segunda). */
export function weekKey(now) {
  const d = new Date(`${dayKey(now)}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

const emptyCounts = () => ({ follow: 0, sub: 0, gift: 0, bits: 0, raid: 0, member: 0, superchat: 0, chat: 0 });
const round2 = (n) => Math.round(n * 100) / 100;

/** Quanto o evento soma em cada contador. */
function amounts(e) {
  switch (e.kind) {
    case 'follow': return { follow: 1 };
    case 'sub': return { sub: 1 };
    case 'gift': return e.platform === 'youtube' ? { member: Number(e.count) || 1, gift: Number(e.count) || 1 } : { sub: Number(e.count) || 1, gift: Number(e.count) || 1 };
    case 'bits': return { bits: Number(e.value) || 0 };
    case 'raid': return { raid: 1 };
    case 'member': case 'milestone': return { member: 1 };
    case 'superchat': case 'supersticker': return { superchat: Number(e.value) || 0 };
    case 'chat': return { chat: 1 };
    default: return {};
  }
}

function lastOf(e) {
  const base = { n: (e.user && e.user.name) || '?', p: e.platform, at: e.at };
  switch (e.kind) {
    case 'follow': return ['follow', base];
    case 'sub': return ['sub', { ...base, m: Number(e.months) || 1, v: Number(e.months) || 1 }];
    case 'gift': return ['gift', { ...base, v: Number(e.count) || 1 }];
    case 'bits': return ['bits', { ...base, v: Number(e.value) || 0 }];
    case 'raid': return ['raid', { ...base, v: Number(e.count) || 0 }];
    case 'member': case 'milestone': return ['member', { ...base, m: Number(e.months) || 1, v: Number(e.months) || 1 }];
    case 'superchat': case 'supersticker': return ['superchat', { ...base, v: Number(e.value) || 0, a: String(e.amount || '') }];
    default: return [null, null];
  }
}

function capNames(map) {
  const keys = Object.keys(map);
  if (keys.length <= MAX_NAMES) return map;
  return Object.fromEntries(Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, MAX_NAMES));
}

export class Stats {
  constructor(core) {
    this.core = core;
    this.s = null;
    this.savedAt = 0;
    this.dirty = false;
    this.pushTimer = null;
    this.lastPush = 0;
    this.viewers = { twitch: null, youtube: null, at: 0, ytAt: 0, sim: false };
  }

  async load() {
    if (this.s) return this.s;
    const s = (await this.core.ctx.storage.get('stats')) || {};
    this.s = {
      session: s.session || { since: this.core.now(), counts: emptyCounts() },
      last: s.last || {},
      best: s.best || {},
      day: s.day || { key: '', by: {} },
      week: s.week || { key: '', by: {} },
    };
    this.s.session.counts = { ...emptyCounts(), ...(this.s.session.counts || {}) };
    return this.s;
  }

  rollPeriods(now) {
    const d = dayKey(now);
    const w = weekKey(now);
    if (this.s.day.key !== d) this.s.day = { key: d, by: {} };
    if (this.s.week.key !== w) this.s.week = { key: w, by: {} };
  }

  /** Eventos já moderados (os bloqueados e os de teste não chegam aqui). */
  async onEvents(events) {
    const list = events.filter((e) => e && !e.test && !e.blocked && !e.old && e.kind !== 'deleted');
    if (!list.length) return;
    await this.load();
    const now = this.core.now();
    this.rollPeriods(now);
    let important = false;
    for (const e of list) {
      const add = amounts(e);
      for (const [k, v] of Object.entries(add)) this.s.session.counts[k] = round2((this.s.session.counts[k] || 0) + v);
      const [lk, lv] = lastOf(e);
      if (lk) {
        this.s.last[lk] = lv;
        important = true;
        if ((lk === 'bits' || lk === 'superchat') && (!this.s.best[lk] || lv.v > this.s.best[lk].v)) this.s.best[lk] = lv;
      }
      const name = e.user && e.user.name;
      if (name && e.user.id !== '') {
        for (const m of TOP_METRICS) {
          const v = add[m];
          if (!v) continue;
          for (const per of [this.s.day, this.s.week]) {
            per.by[m] = per.by[m] || {};
            per.by[m][name] = round2((per.by[m][name] || 0) + v);
            per.by[m] = capNames(per.by[m]);
          }
        }
      }
    }
    this.dirty = true;
    if (important || now - this.savedAt > SAVE_MS) await this.save();
    this.schedulePush();
  }

  async save() {
    if (!this.s || !this.dirty) return;
    this.dirty = false;
    this.savedAt = this.core.now();
    await this.core.ctx.storage.put('stats', this.s);
  }

  /** Zera: 'session' (contadores e maiores), 'last' (últimos), 'top' (dia e semana) ou 'all'. */
  async reset(what = 'session') {
    await this.load();
    if (what === 'session' || what === 'all') {
      this.s.session = { since: this.core.now(), counts: emptyCounts() };
      this.s.best = {};
    }
    if (what === 'last' || what === 'all') this.s.last = {};
    if (what === 'top' || what === 'all') {
      this.s.day = { key: '', by: {} };
      this.s.week = { key: '', by: {} };
    }
    this.dirty = true;
    await this.save();
    await this.push();
    return { ok: true };
  }

  topList(period, metric) {
    const map = ((this.s[period] || {}).by || {})[metric] || {};
    return Object.entries(map).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_N).map(([n, v]) => ({ n, v }));
  }

  async view() {
    await this.load();
    this.rollPeriods(this.core.now());
    const top = {};
    for (const period of ['day', 'week']) {
      top[period] = Object.fromEntries(TOP_METRICS.map((m) => [m, this.topList(period, m)]));
    }
    const v = this.viewers;
    return {
      since: this.s.session.since,
      counts: this.s.session.counts,
      last: this.s.last,
      best: this.s.best,
      top,
      viewers: { twitch: v.twitch, youtube: v.youtube, at: v.at, sim: v.sim },
    };
  }

  schedulePush() {
    if (this.pushTimer) return;
    const wait = Math.max(0, PUSH_MS - (this.core.now() - this.lastPush));
    if (!wait || typeof setTimeout !== 'function') { this.push(); return; }
    this.pushTimer = setTimeout(() => { this.pushTimer = null; this.push(); }, wait);
  }

  async push() {
    this.lastPush = this.core.now();
    this.core.broadcast({ t: 'stats', stats: await this.view() });
  }

  async sendTo(ws) {
    this.core.send(ws, { t: 'stats', stats: await this.view() });
  }

  // -------------------------------------------------------------- espectadores ao vivo
  async ensureViewers() {
    // só quando há o que contar (Twitch ao vivo ou leitura do YouTube ligada) e alguém conectado
    const lv = await this.core.liveState();
    const yt = await this.core.ytState();
    if (!(lv.twitch || (yt.running && yt.videoId)) || !this.core.sockets().length) return;
    const tasks = (await this.core.ctx.storage.get('tasks')) || {};
    if (!tasks.viewers) await this.core.schedule('viewers', this.core.now() + 2000);
  }

  async pollViewers() {
    const core = this.core;
    const now = core.now();
    const live = await core.isLive();
    if (this.viewers.sim && now - this.viewers.at < 60_000) {
      await core.schedule('viewers', this.viewers.at + 60_000);
      return;
    }
    if (!live || !core.sockets().length) {
      if (this.viewers.twitch !== null || this.viewers.youtube !== null) {
        this.viewers = { twitch: null, youtube: null, at: now, ytAt: 0, sim: false };
        await this.push();
      }
      return;
    }
    const uid = await core.uid();
    const lv = await core.liveState();
    let tw = null;
    if (lv.twitch && core.deps.twitchViewers && uid) tw = await core.deps.twitchViewers(uid).catch(() => null);
    let yt = this.viewers.youtube;
    const ytState = await core.ytState();
    if (ytState.running && ytState.videoId) {
      if (now - (this.viewers.ytAt || 0) >= VIEWERS_YT_MS - 1000) {
        const usage = await core.usage();
        // deixa folga para a leitura do chat: só usa se sobrar mais de 10% do teto do dia
        if (usage.units + COST.viewers <= core.deps.budget * 0.9) {
          yt = await this.youtubeViewers(ytState.videoId, uid);
          this.viewers.ytAt = now;
        }
      }
    } else yt = null;
    this.viewers = { ...this.viewers, twitch: tw, youtube: yt, at: now, sim: false };
    await this.push();
    await core.schedule('viewers', now + VIEWERS_TW_MS);
  }

  async youtubeViewers(videoId, uid) {
    const core = this.core;
    try {
      const token = await core.deps.youtubeToken(uid);
      const res = await core.deps.fetchFn(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: 'liveStreamingDetails', id: videoId })}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      await core.addUsage(COST.viewers);
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      const d = ((data.items || [])[0] || {}).liveStreamingDetails || {};
      return d.concurrentViewers === undefined ? null : Number(d.concurrentViewers) || 0;
    } catch (e) {
      return null;
    }
  }

  /** Simulador: números falsos por 1 minuto (para ajustar o widget). */
  async simulateViewers(tw, yt) {
    this.viewers = { twitch: Math.max(0, Math.round(tw)), youtube: Math.max(0, Math.round(yt)), at: this.core.now(), ytAt: 0, sim: true };
    await this.push();
    await this.core.schedule('viewers', this.core.now() + 60_000); // depois de 1 minuto volta aos números de verdade
  }
}
