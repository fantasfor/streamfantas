/**
 * Pontos dos espectadores (Fase 3). Roda dentro do Durable Object do canal.
 *
 * Espectador: chave "tw:<id>" ou "yt:<id do canal>", gravado no storage do Durable Object como "v:<chave>":
 *   { k, p, id, n (nome), pts, earned (total ganho), lm (último ponto por mensagem), ls (visto por último),
 *     to? (unido a outra chave), links? [chaves unidas a esta] }
 * O storage do Durable Object é gravado a cada minuto (só quem mudou); o Firestore (ovl_viewers) recebe uma
 * cópia em lote a cada 10 minutos, como está na ARQUITETURA.md, para não gastar a cota grátis de gravações.
 *
 * Comandos no chat: !pontos, !top, !dar @nome N, !loja, !resgatar N, !unir [código]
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
    return this.touch(k, e.platform === 'youtube' ? 'youtube' : 'twitch', e.user.id, e.user.name);
  }

  add(k, n) {
    const r = this.resolve(k);
    if (!r || !n) return r;
    r.pts = Math.max(0, r.pts + n);
    if (n > 0) r.earned += n;
    this.mark(r);
    return r;
  }

  /** Pontos de um evento (seguir, sub, bits...) e de mensagem (com limite contra flood). Devolve os pontos dados. */
  onEvent(e, cfg) {
    if (!cfg.enabled) return 0;
    const r = this.touchEvent(e);
    if (!r) return 0;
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
    if (!cfg.enabled || cfg.perMinute <= 0) return 0;
    const now = this.now();
    const owners = new Set();
    for (const c of chatters) {
      if (!c || !c.id) continue;
      const r = this.touch(`tw:${c.id}`, 'twitch', c.id, c.name);
      owners.add(this.resolve(r.k).k);
    }
    for (const r of this.v.values()) {
      if (!r.to && now - (r.ls || 0) <= ACTIVE_MS) owners.add(r.k);
      else if (r.to && now - (r.ls || 0) <= ACTIVE_MS) owners.add(this.resolve(r.k).k);
    }
    for (const k of owners) this.add(k, cfg.perMinute);
    return owners.size;
  }

  ranking(blocked = []) {
    const bad = new Set(blocked);
    return [...this.v.values()]
      .filter((r) => !r.to && !bad.has(lower(r.n)))
      .sort((a, b) => b.pts - a.pts || a.n.localeCompare(b.n));
  }

  top(n = 10, blocked = []) {
    return this.ranking(blocked).slice(0, n).map((r) => ({
      k: r.k, n: r.n, p: r.links && r.links.length ? 'both' : r.p, pts: Math.floor(r.pts),
    }));
  }

  rank(k, blocked) {
    return this.ranking(blocked).findIndex((r) => r.k === k) + 1;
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
  command(e, cfg, blocked = []) {
    const text = messageText(e);
    if (!cfg.enabled || !text.startsWith('!')) return null;
    const k = viewerKey(e);
    if (!k) return null;
    const [cmd, ...args] = text.split(/\s+/);
    const c = lower(cmd);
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
      return { reply: `@${name} tem ${fmt(me.pts)} ${unit} (${this.rank(me.k, blocked) || '-'}º lugar)` };
    }
    if (cfg.cmdTop && c === '!top') {
      if (throttled('top', 20_000)) return {};
      const list = this.top(TOP_SIZE, blocked);
      if (!list.length) return { reply: `Ninguém tem ${unit} ainda.` };
      return { reply: `Top ${unit}: ${list.map((r, i) => `${i + 1}. ${r.n} (${fmt(r.pts)})`).join(' · ')}` };
    }
    if (cfg.cmdDar && (c === '!dar' || c === '!give')) {
      const target = this.findByName(args[0], e.platform);
      const n = Math.floor(Number(args[1]));
      if (!target || !(n > 0)) return { reply: `@${name} use: !dar @nome quantidade` };
      const to = this.resolve(target.k);
      if (to.k === me.k) return { reply: `@${name} não dá para dar ${unit} para você mesmo.` };
      if (me.pts < n) return { reply: `@${name} você só tem ${fmt(me.pts)} ${unit}.` };
      me.pts -= n;
      to.pts += n;
      this.mark(me);
      this.mark(to);
      return { reply: `@${name} deu ${fmt(n)} ${unit} para ${to.n}.` };
    }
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
