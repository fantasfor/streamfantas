/**
 * Pontos dos espectadores (Fase 3). Roda dentro do Durable Object do canal.
 *
 * Espectador: chave "tw:<id>" ou "yt:<id do canal>", gravado no storage do Durable Object como "v:<chave>":
 *   { k, p, id, n (nome), pts, earned (total ganho), lm (último ponto por mensagem), ls (visto por último),
 *     to? (unido a outra chave), links? [chaves unidas a esta] }
 * O storage do Durable Object é gravado a cada minuto (só quem mudou); o Firestore (ovl_viewers) recebe uma
 * cópia em lote a cada 10 minutos, como está na ARQUITETURA.md, para não gastar a cota grátis de gravações.
 *
 * Comandos no chat: !pontos, !top, !loja, !resgatar N, !unir [código] (o !dar saiu na 0.10.1)
 */
const ACTIVE_MS = 10 * 60_000;
const CODE_MS = 10 * 60_000;
const TOP_SIZE = 5;

const lower = (s) => String(s || '').toLowerCase();
const fmt = (n) => Math.floor(n).toLocaleString('pt-BR');

/** Espectadores do simulador (0.8.0): "tw:sim-ana", "yt:sim-ana". */
export const isSimKey = (k) => /^(tw|yt):sim-/.test(String(k || ''));

export function viewerKey(e) {
  if (!e || !e.user || !e.user.id || e.test || e.user.id === 'test') return null;
  return `${e.platform === 'youtube' ? 'yt' : 'tw'}:${e.user.id}`;
}

export function messageText(e) {
  if (e.kind !== 'chat') return '';
  return (e.parts || []).map((p) => p.v || '').join('').trim();
}

// ------------------------------------------------------------------ 0.11.1: quem não ganha pontos
/** Bots conhecidos (nomes em minúsculas). Além desta lista, nomes que terminam em "bot" contam como bot. */
export const KNOWN_BOTS = [
  'nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'wizebot', 'soundalerts', 'commanderroot',
  'sery_bot', 'botisimo', 'deepbot', 'coebot', 'phantombot', 'pretzelrocks', 'kofistreambot', 'creatisbot',
  'streamstickers', 'tangiabot', 'blerp', 'frostytoolsdotcom', 'own3d', 'restreambot', 'botrixoficial', 'lolrankbot',
  'streamholics', 'anotherttvviewer', 'drapsnatt', 'lurxx', 'virgoproz', 'mixitupbot', 'streamerbot', 'pokemoncommunitygame',
];
/** Insígnias guardadas no espectador (só para as regras de quem não ganha pontos). */
const RANK_BADGES = ['broadcaster', 'moderator', 'vip', 'subscriber', 'member'];
const nameList = (s) => String(s || '').toLowerCase().split(/[\s,;]+/).map((x) => x.replace(/^@/, '')).filter(Boolean);

export function looksLikeBot(name) {
  const n = lower(name).replace(/^@/, '');
  return KNOWN_BOTS.includes(n) || /bot$/.test(n) || /^bot[_.-]/.test(n) || /[_.-]bot[_.-]/.test(n);
}

/**
 * Motivo para o espectador não ganhar pontos nem aparecer no ranking ('' = conta normal).
 * Cada opção é independente: exUsers (lista), exBroadcaster, exBots (lista + nome terminado em "bot",
 * menos os de exAllow), exMods, exVips, exSubs (subs da Twitch e membros do YouTube).
 */
export function excludedWhy(r, cfg) {
  if (!r || !cfg) return '';
  const n = lower(r.n).replace(/^@/, '');
  if (nameList(cfg.exUsers).includes(n)) return 'user';
  const b = r.b || [];
  if (cfg.exBroadcaster && b.includes('broadcaster')) return 'broadcaster';
  if (cfg.exBots && looksLikeBot(n) && !nameList(cfg.exAllow).includes(n)) return 'bot';
  if (cfg.exMods && b.includes('moderator')) return 'mod';
  if (cfg.exVips && b.includes('vip')) return 'vip';
  if (cfg.exSubs && (b.includes('subscriber') || b.includes('member'))) return 'sub';
  return '';
}

// ------------------------------------------------------------------ 0.11.1: números do ranking por período
const TZ_MS = -3 * 3600_000; // dias, semanas e meses no horário de Brasília
/** Chaves do dia (AAAA-MM-DD), da semana (a segunda-feira dela) e do mês (AAAA-MM). */
export function periodKeys(now) {
  const d = new Date(now + TZ_MS);
  const day = d.toISOString().slice(0, 10);
  const wd = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - wd)).toISOString().slice(0, 10);
  return { d: day, w: monday, m: day.slice(0, 7) };
}
export const RANK_METRICS = { points: 'p', messages: 'm', watch: 'w', subs: 's', bits: 'b', superchat: 'c' };
const PERIOD_BUCKET = { day: 'd', week: 'w', month: 'm' };

/** Pontos ganhos por um evento (sem contar mensagem de chat). */
export function eventPoints(e, cfg) {
  switch (e.kind) {
    case 'follow': return cfg.follow;
    case 'sub': return cfg.sub;
    case 'gift': return cfg.sub * (Number(e.count) || 1);
    case 'member': return cfg.member;
    case 'bits': return Math.floor(((Number(e.value) || 0) / 100) * cfg.bitsPer100);
    case 'superchat':
    case 'supersticker': return Math.round((Number(e.value) || 0) * cfg.superchatPerUnit);
    default: return 0;
  }
}

export class Points {
  /** storage: { get, put, delete, list } (storage do Durable Object). */
  constructor({ storage, now = () => Date.now(), loadBackup = null }) {
    this.storage = storage;
    this.now = now;
    this.loadBackup = loadBackup;
    this.v = null;          // Map chave -> espectador
    this.dirty = new Set(); // mudou desde a última gravação no storage
    this.backupDirty = new Set(); // mudou desde a última cópia no Firestore
    this.codes = new Map(); // código do !unir -> { k, exp }
    this.cmdUsed = new Map();
  }

  async load() {
    if (this.v) return;
    this.v = new Map();
    const rows = await this.storage.list({ prefix: 'v:' });
    for (const [, r] of rows) this.v.set(r.k, r);
    if (!this.v.size && this.loadBackup && !(await this.storage.get('pointsInit'))) {
      // Durable Object novo (ou apagado): recupera a cópia do Firestore
      for (const r of (await this.loadBackup().catch(() => [])) || []) {
        if (r && r.k) {
          this.v.set(r.k, r);
          this.dirty.add(r.k);
        }
      }
    }
    await this.storage.put('pointsInit', true);
  }

  get(k) {
    return this.v.get(k) || null;
  }

  /** Segue a união: a chave "dona" dos pontos. */
  resolve(k) {
    let r = this.get(k);
    for (let i = 0; r && r.to && i < 3; i += 1) r = this.get(r.to) || r;
    return r;
  }

  mark(r) {
    this.dirty.add(r.k);
    this.backupDirty.add(r.k);
  }

  touch(k, platform, id, name) {
    let r = this.get(k);
    if (!r) {
      r = { k, p: platform, id: String(id), n: String(name || '?').slice(0, 60), pts: 0, earned: 0, lm: 0, ls: 0 };
      this.v.set(k, r);
    }
    if (name && r.n !== name) r.n = String(name).slice(0, 60);
    r.ls = this.now();
    this.mark(r);
    return r;
  }

  touchEvent(e) {
    const k = viewerKey(e);
    if (!k) return null;
    const r = this.touch(k, e.platform === 'youtube' ? 'youtube' : 'twitch', e.user.id, e.user.name);
    // 0.11.1: insígnias da última mensagem (moderador, VIP, sub...) para as regras de quem não ganha pontos
    if (e.kind === 'chat' && Array.isArray(e.user.badges)) {
      const b = e.user.badges.filter((x) => RANK_BADGES.includes(x));
      if (b.length) r.b = b; else delete r.b;
    }
    return r;
  }

  excluded(r, cfg) {
    return Boolean(excludedWhy(r, cfg));
  }

  /** 0.11.1: soma n no campo f (p, m, w, s, b, c) do dono da conta: total e dia/semana/mês atuais. */
  bump(k, f, n) {
    if (!n || !Number.isFinite(n)) return;
    const r = this.resolve(k);
    if (!r) return;
    const keys = periodKeys(this.now());
    const st = r.st || (r.st = {});
    for (const per of ['a', 'd', 'w', 'm']) {
      const key = per === 'a' ? '' : keys[per];
      if (!st[per] || (per !== 'a' && st[per].k !== key)) st[per] = per === 'a' ? {} : { k: key };
      st[per][f] = Math.round(((st[per][f] || 0) + n) * 100) / 100;
    }
    this.mark(r);
  }

  /** Valor de um campo no período ('day' | 'week' | 'month' | 'all'). Pontos em "sempre" = total ganho. */
  statOf(r, period, f, keys = periodKeys(this.now())) {
    const st = r.st || {};
    if (period === 'all') return f === 'p' ? Math.floor(r.earned || 0) : (st.a && st.a[f]) || 0;
    const per = PERIOD_BUCKET[period] || 'd';
    const b = st[per];
    return b && b.k === keys[per] ? b[f] || 0 : 0;
  }

  add(k, n) {
    const r = this.resolve(k);
    if (!r || !n) return r;
    r.pts = Math.max(0, r.pts + n);
    if (n > 0) {
      r.earned += n;
      this.bump(r.k, 'p', n);
    }
    this.mark(r);
    return r;
  }

  /** Pontos de um evento (seguir, sub, bits...) e de mensagem (com limite contra flood). Devolve os pontos dados. */
  onEvent(e, cfg) {
    if (!cfg.enabled) return 0;
    const r = this.touchEvent(e);
    if (!r) return 0;
    if (this.excluded(r, cfg)) return 0; // 0.11.1: bots, moderadores, lista... não ganham nem contam no ranking
    // 0.11.1: números do ranking
    if (e.kind === 'chat') this.bump(r.k, 'm', 1);
    else if (e.kind === 'sub' || e.kind === 'member') this.bump(r.k, 's', 1);
    else if (e.kind === 'gift') this.bump(r.k, 's', Number(e.count) || 1);
    else if (e.kind === 'bits') this.bump(r.k, 'b', Number(e.value) || 0);
    else if (e.kind === 'superchat' || e.kind === 'supersticker') this.bump(r.k, 'c', Number(e.value) || 0);
    let n = eventPoints(e, cfg);
    if (e.kind === 'chat' && cfg.perMessage > 0) {
      if (this.now() - (r.lm || 0) >= cfg.messageCooldown * 1000) {
        r.lm = this.now();
        n += cfg.perMessage;
      }
    }
    if (n > 0) this.add(r.k, n);
    return n;
  }

  /** Um minuto de live: pontos para quem falou nos últimos 10 min + a lista de chatters da Twitch (se houver). */
  tickWatch(cfg, chatters = []) {
    // 0.11.1: com os pontos ligados, conta o minuto assistido (ranking) mesmo com "por minuto" = 0
    if (!cfg.enabled) return 0;
    const now = this.now();
    const owners = new Set();
    const take = (r) => {
      if (this.excluded(r, cfg)) return;
      const o = this.resolve(r.k);
      if (o && !this.excluded(o, cfg)) owners.add(o.k);
    };
    for (const c of chatters) {
      if (!c || !c.id) continue;
      take(this.touch(`tw:${c.id}`, 'twitch', c.id, c.name));
    }
    for (const r of this.v.values()) {
      if (now - (r.ls || 0) <= ACTIVE_MS) take(r);
    }
    for (const k of owners) {
      this.bump(k, 'w', 1);
      if (cfg.perMinute > 0) this.add(k, cfg.perMinute);
    }
    return owners.size;
  }

  /** Ranking por pontos (saldo). cfg = configuração dos pontos (tira bots, moderadores... se marcado). */
  ranking(blocked = [], cfg = null) {
    const bad = new Set(blocked);
    return [...this.v.values()]
      .filter((r) => !r.to && !bad.has(lower(r.n)) && !this.excluded(r, cfg))
      .sort((a, b) => b.pts - a.pts || a.n.localeCompare(b.n));
  }

  top(n = 10, blocked = [], cfg = null) {
    return this.ranking(blocked, cfg).slice(0, n).map((r) => ({
      k: r.k, n: r.n, p: r.links && r.links.length ? 'both' : r.p, pts: Math.floor(r.pts),
    }));
  }

  rank(k, blocked, cfg = null) {
    return this.ranking(blocked, cfg).findIndex((r) => r.k === k) + 1;
  }

  /**
   * 0.11.1: aba Ranking. metric: points | messages | watch | subs | bits | superchat;
   * period: day | week | month | all; platform: all | twitch | youtube. Só quem tem valor > 0.
   */
  rankingBy({ metric = 'points', period = 'all', platform = 'all', blocked = [], cfg = null, limit = 100 } = {}) {
    const f = RANK_METRICS[metric] || 'p';
    const keys = periodKeys(this.now());
    const bad = new Set(blocked);
    const rows = [];
    for (const r of this.v.values()) {
      if (r.to || bad.has(lower(r.n)) || this.excluded(r, cfg)) continue;
      const plats = new Set([r.p, ...(r.links || []).map((k) => (k.startsWith('yt:') ? 'youtube' : 'twitch'))]);
      if (platform !== 'all' && !plats.has(platform)) continue;
      const v = this.statOf(r, period, f, keys);
      if (v > 0) rows.push({ k: r.k, n: r.n, p: plats.size > 1 ? 'both' : r.p, v, pts: Math.floor(r.pts) });
    }
    rows.sort((a, b) => b.v - a.v || a.n.localeCompare(b.n));
    return { total: rows.length, rows: rows.slice(0, limit).map((x, i) => ({ rank: i + 1, ...x })) };
  }

  findByName(name, platform) {
    const want = lower(name).replace(/^@/, '');
    if (!want) return null;
    let other = null;
    for (const r of this.v.values()) {
      if (lower(r.n) !== want) continue;
      if (r.p === platform) return r;
      other = other || r;
    }
    return other;
  }

  merge(a, b) {
    const A = this.resolve(a);
    const B = this.resolve(b);
    if (!A || !B || A.k === B.k) return false;
    A.pts += B.pts;
    A.earned += B.earned;
    B.pts = 0;
    B.to = A.k;
    A.links = [...new Set([...(A.links || []), B.k, ...(B.links || [])])];
    for (const k of B.links || []) {
      const x = this.get(k);
      if (x) { x.to = A.k; this.mark(x); }
    }
    delete B.links;
    this.mark(A);
    this.mark(B);
    return true;
  }

  /** Separa uma conta unida: os pontos ficam com a principal; a separada recomeça do zero. */
  unmerge(k) {
    const r = this.get(k);
    if (!r || !r.to) return false;
    const owner = this.get(r.to);
    if (owner) {
      owner.links = (owner.links || []).filter((x) => x !== k);
      if (!owner.links.length) delete owner.links;
      this.mark(owner);
    }
    delete r.to;
    this.mark(r);
    return true;
  }

  /** Comandos do chat. Devolve { reply?, redeem? } ou null quando não é comando. */
  command(e, cfg, blocked = [], reserved = []) {
    const text = messageText(e);
    if (!cfg.enabled || !text.startsWith('!')) return null;
    const k = viewerKey(e);
    if (!k) return null;
    const [cmd, ...args] = text.split(/\s+/);
    const c = lower(cmd);
    if (reserved.includes(c)) return null; // 0.10.7: ex.: o !tts da aba TTS (ligada) vence um item da loja com o mesmo comando
    const me = this.resolve(k) || this.touchEvent(e);
    const name = e.user.name;
    const unit = cfg.name;
    const now = this.now();
    const throttled = (key, ms) => {
      if (now - (this.cmdUsed.get(key) || 0) < ms) return true;
      this.cmdUsed.set(key, now);
      return false;
    };

    if (cfg.cmdPontos && (c === '!pontos' || c === '!points' || c === `!${lower(unit)}`)) {
      if (throttled(`p:${k}`, 10_000)) return {};
      return { reply: `@${name} tem ${fmt(me.pts)} ${unit} (${this.rank(me.k, blocked, cfg) || '-'}º lugar)` };
    }
    if (cfg.cmdTop && c === '!top') {
      if (throttled('top', 20_000)) return {};
      const list = this.top(TOP_SIZE, blocked, cfg);
      if (!list.length) return { reply: `Ninguém tem ${unit} ainda.` };
      return { reply: `Top ${unit}: ${list.map((r, i) => `${i + 1}. ${r.n} (${fmt(r.pts)})`).join(' · ')}` };
    }
    // 0.10.1: o !dar (passar pontos para outra pessoa) foi removido a pedido do streamer
    if (cfg.cmdLoja && c === '!loja') {
      if (throttled('loja', 20_000)) return {};
      const items = cfg.store.filter((i) => i.enabled);
      if (!items.length) return { reply: 'A loja está vazia.' };
      return { reply: `Loja (${unit}): ${items.map((i, n) => `${n + 1}. ${i.name} (${fmt(i.cost)})`).join(' · ')} — use !resgatar número` };
    }
    if (cfg.cmdLoja && (c === '!resgatar' || c === '!comprar' || c === '!redeem')) {
      const items = cfg.store.filter((i) => i.enabled);
      const arg = args.join(' ').trim();
      const idx = Number(args[0]);
      // "!resgatar 2 texto" (número + texto opcional) ou "!resgatar nome do item"
      const byNumber = Number.isInteger(idx) && idx >= 1;
      const item = byNumber ? items[idx - 1] : items.find((i) => lower(i.name).startsWith(lower(arg)) && arg);
      if (!item) return { reply: `@${name} item não encontrado. Veja a !loja` };
      // 0.8.0: estoque, limite por pessoa, fila de aprovação etc. ficam em shop.js (precisa do storage)
      return { shop: { item, k: me.k, name, n: items.indexOf(item) + 1, text: byNumber ? args.slice(1).join(' ').slice(0, 200) : '' } };
    }
    // 0.10.0: comando de compra do próprio item (ex.: !arena, !grito texto). Vale mesmo com !loja desligado.
    const direct = c.length > 1 ? cfg.store.find((i) => i.enabled && i.command && i.command === c) : null;
    if (direct) {
      const items = cfg.store.filter((i) => i.enabled);
      return { shop: { item: direct, k: me.k, name, n: items.indexOf(direct) + 1, cmd: direct.command, text: args.join(' ').slice(0, 200) } };
    }
    if (cfg.allowUnite && (c === '!unir' || c === '!link')) {
      for (const [code, v] of this.codes) if (v.exp < now) this.codes.delete(code);
      if (!args[0]) {
        const code = String(1000 + Math.floor(Math.random() * 9000));
        this.codes.set(code, { k: me.k, p: e.platform, exp: now + CODE_MS });
        const other = e.platform === 'youtube' ? 'Twitch' : 'YouTube';
        return { reply: `@${name} digite !unir ${code} no chat do ${other} em até 10 minutos para juntar seus ${unit}.` };
      }
      const v = this.codes.get(args[0]);
      if (!v || v.exp < now) return { reply: `@${name} código inválido ou vencido.` };
      if (v.p === e.platform) return { reply: `@${name} use o código no chat da outra plataforma.` };
      this.codes.delete(args[0]);
      this.merge(v.k, me.k);
      return { reply: `@${name} contas unidas! Agora são ${fmt(this.resolve(v.k).pts)} ${unit}.` };
    }
    return null;
  }

  /** Grava no storage do Durable Object quem mudou. */
  async save() {
    if (!this.dirty.size) return 0;
    const batch = {};
    for (const k of this.dirty) {
      const r = this.get(k);
      if (r) batch[`v:${k}`] = r;
    }
    this.dirty.clear();
    const entries = Object.entries(batch);
    for (let i = 0; i < entries.length; i += 128) await this.storage.put(Object.fromEntries(entries.slice(i, i + 128)));
    return entries.length;
  }

  /** Quem mudou desde a última cópia no Firestore (e limpa a lista). */
  takeBackup() {
    // espectadores do simulador não vão para o Firestore
    const rows = [...this.backupDirty].filter((k) => !isSimKey(k)).map((k) => this.get(k)).filter(Boolean);
    this.backupDirty.clear();
    return rows;
  }

  /** Apaga os espectadores do simulador (e o que foi unido a eles). Devolve quantos. */
  async removeSim() {
    let n = 0;
    for (const r of [...this.v.values()]) {
      if (!isSimKey(r.k)) continue;
      if (r.to) this.unmerge(r.k);
      for (const k of r.links || []) { const x = this.get(k); if (x) { delete x.to; this.mark(x); } }
      this.v.delete(r.k);
      this.dirty.delete(r.k);
      this.backupDirty.delete(r.k);
      await this.storage.delete(`v:${r.k}`);
      n += 1;
    }
    return n;
  }

  async clearAll() {
    this.v = new Map();
    this.dirty.clear();
    this.backupDirty.clear();
  }
}
