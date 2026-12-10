/**
 * Aba Comandos (0.7.0), dentro do Durable Object do canal.
 *
 *  - Comandos personalizados: "!discord" -> resposta com variáveis, tempo de espera geral e por pessoa, permissão.
 *  - Comandos prontos: !uptime, !followage, !accountage, !so, !game, !title, !comandos (ligar/desligar na página).
 *  - Temporizadores: mensagem a cada X minutos, só ao vivo e só se o chat teve N mensagens desde a última vez.
 * Os comandos de pontos continuam em points.js (respondidos antes destes). As respostas passam pelo mesmo
 * limite do canal (15 a cada 30 s) e no YouTube só saem com a opção ligada (cada envio gasta 50 de cota).
 *
 * Variáveis da resposta: {usuario} {alvo} {1} {2} {3} {todos} {pontos} {nomepontos} {contador} {uptime}
 *   {aleatorio 1 100}
 * Storage: cmdCount (contadores), timers ({ lines, last: { id: { at, lines } } }).
 */
import { messageText, viewerKey } from './points.js';
import { BUILTIN, BUILTIN_KEYS, POINTS_NAMES, safeReply, userLevel, permLevel } from '../../assets/js/commands-spec.js';

const TIMER_TICK_MS = 60_000;
const lower = (s) => String(s || '').toLowerCase();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "2 h 05 min", "12 min". */
export function durationText(ms) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : plural(m, 'minuto', 'minutos');
}

/** "1 ano e 3 meses", "5 meses e 2 dias", "12 dias". */
export function ageText(ms) {
  const days = Math.max(0, Math.floor(ms / 86_400_000));
  const y = Math.floor(days / 365);
  const mo = Math.floor((days % 365) / 30);
  const d = days - y * 365 - mo * 30;
  if (y) return mo ? `${plural(y, 'ano', 'anos')} e ${plural(mo, 'mês', 'meses')}` : plural(y, 'ano', 'anos');
  if (mo) return d ? `${plural(mo, 'mês', 'meses')} e ${plural(d, 'dia', 'dias')}` : plural(mo, 'mês', 'meses');
  return plural(d, 'dia', 'dias');
}

export class Commands {
  constructor(core) {
    this.core = core;
    this.used = new Map();   // "id" e "id:pessoa" -> última vez
    this.lines = null;       // mensagens no chat (para os temporizadores)
    this.armed = false;
  }

  get storage() { return this.core.ctx.storage; }
  now() { return this.core.now(); }
  get deps() { return this.core.deps; }

  // -------------------------------------------------------------- chat
  /**
   * Mensagem de chat. Devolve { reply } ou null quando não é comando daqui.
   * dry: teste do painel (não marca tempo de espera nem soma contador).
   */
  async handle(e, cfg, { dry = false } = {}) {
    const c = cfg.commands;
    if (!c || !c.enabled) return null;
    const text = messageText(e);
    if (!text.startsWith('!')) return null;
    const [first, ...args] = text.split(/\s+/);
    const word = lower(first);
    if (POINTS_NAMES.includes(word)) return null;
    const level = userLevel(e);
    const custom = c.custom.find((x) => x.enabled && (x.name === word || x.aliases.split(' ').includes(word)));
    if (custom) {
      if (custom.platforms !== 'both' && custom.platforms !== e.platform) return null;
      if (level < permLevel(custom.perm)) return dry ? { reply: '', denied: true } : null;
      if (!dry && level < 2 && this.cooling(custom.id, e, custom.cooldown, custom.userCooldown)) return null;
      return { reply: safeReply(await this.fill(custom.response, e, args, cfg, custom.id, dry)) };
    }
    const key = BUILTIN_KEYS.find((k) => BUILTIN[k].names.includes(word));
    if (!key || !c.builtin[key].enabled) return null;
    const info = BUILTIN[key];
    if (info.platform !== 'both' && info.platform !== e.platform) return null;
    if (level < permLevel(info.perm)) return dry ? { reply: '', denied: true } : null;
    if (!dry && level < 2 && this.cooling(`b:${key}`, e, c.builtin[key].cooldown, 0)) return null;
    return { reply: safeReply(await this.builtin(key, e, args, cfg)) };
  }

  /** true = ainda esperando (não responde). Marca o uso quando responde. */
  cooling(id, e, global, perUser) {
    const now = this.now();
    const who = `${id}:${e.platform}:${e.user && e.user.id}`;
    if (global && now - (this.used.get(id) || 0) < global * 1000) return true;
    if (perUser && now - (this.used.get(who) || 0) < perUser * 1000) return true;
    this.used.set(id, now);
    if (perUser) this.used.set(who, now);
    if (this.used.size > 2000) this.used.clear();
    return false;
  }

  async fill(template, e, args, cfg, id, dry) {
    const name = (e.user && e.user.name) || '?';
    const target = String(args[0] || '').replace(/^@/, '') || name;
    const vars = {
      usuario: name, user: name, alvo: target, touser: target, todos: args.join(' '),
      1: args[0] || '', 2: args[1] || '', 3: args[2] || '', nomepontos: cfg.points.name,
    };
    let out = String(template || '').replace(/\{aleatorio\s+(-?\d+)\s+(-?\d+)\}/gi, (_, a, b) => {
      const lo = Math.min(Number(a), Number(b));
      const hi = Math.max(Number(a), Number(b));
      return String(lo + Math.floor(Math.random() * (hi - lo + 1)));
    });
    if (/\{pontos\}/i.test(out)) {
      await this.core.points.load();
      const k = viewerKey(e);
      const r = k ? this.core.points.resolve(k) : null;
      vars.pontos = Math.floor((r && r.pts) || 0).toLocaleString('pt-BR');
    }
    if (/\{contador\}/i.test(out)) {
      const counts = (await this.storage.get('cmdCount')) || {};
      counts[id] = (counts[id] || 0) + (dry ? 0 : 1);
      if (!dry) await this.storage.put('cmdCount', counts);
      vars.contador = String(counts[id] || 0);
    }
    if (/\{uptime\}/i.test(out)) {
      const since = await this.liveSince();
      vars.uptime = since ? durationText(this.now() - since) : 'offline';
    }
    out = out.replace(/\{(\w+)\}/g, (m, k) => (vars[lower(k)] !== undefined ? String(vars[lower(k)]) : m));
    return out;
  }

  /** Início da live (ms) ou 0 se está offline: Twitch pela API, YouTube pela live encontrada, ou o "estou ao vivo". */
  async liveSince() {
    const uid = await this.core.uid();
    if (this.deps.twitchStream && uid) {
      const s = await this.deps.twitchStream(uid).catch(() => null);
      if (s && Date.parse(s)) return Date.parse(s);
    }
    const yt = await this.core.ytState();
    if (yt.running && yt.startedAt) return yt.startedAt;
    if (await this.core.isLive()) return ((await this.core.liveState()).since) || 0;
    return 0;
  }

  // -------------------------------------------------------------- comandos prontos
  async builtin(key, e, args, cfg) {
    const name = (e.user && e.user.name) || '?';
    const uid = await this.core.uid();
    const d = this.deps;
    const arg = String(args[0] || '').replace(/^@/, '');
    switch (key) {
      case 'uptime': {
        const since = await this.liveSince();
        return since ? `A live está no ar há ${durationText(this.now() - since)}.` : 'A live está offline agora.';
      }
      case 'title': {
        if (e.platform === 'youtube') {
          const yt = await this.core.ytState();
          return yt.title ? `Título: ${yt.title}` : '';
        }
        const ch = d.twitchChannel && uid ? await d.twitchChannel(uid).catch(() => null) : null;
        return ch && ch.title ? `Título: ${ch.title}` : '';
      }
      case 'game': {
        const ch = d.twitchChannel && uid ? await d.twitchChannel(uid).catch(() => null) : null;
        return ch ? (ch.game ? `Categoria: ${ch.game}` : 'Sem categoria definida.') : '';
      }
      case 'followage': {
        let who = { id: e.user.id, name };
        if (arg && lower(arg) !== lower(name)) {
          const u = d.twitchUser ? await d.twitchUser(arg).catch(() => null) : null;
          if (!u) return `@${name} não achei "${arg}".`;
          who = { id: u.id, name: u.name };
        }
        if ((e.user.badges || []).includes('broadcaster') && who.id === e.user.id) return `@${name} é o dono do canal!`;
        const at = d.twitchFollowedAt && uid ? await d.twitchFollowedAt(uid, who.id).catch(() => null) : null;
        if (at === null) return '';
        if (!at) return `${who.name} não segue o canal.`;
        return `${who.name} segue o canal há ${ageText(this.now() - Date.parse(at))}.`;
      }
      case 'accountage': {
        const u = d.twitchUser ? await d.twitchUser(arg || e.user.name).catch(() => null) : null;
        if (!u || !u.createdAt) return arg ? `@${name} não achei "${arg}".` : '';
        return `A conta de ${u.name} tem ${ageText(this.now() - Date.parse(u.createdAt))}.`;
      }
      case 'so': {
        if (!arg) return `@${name} use: !so nome`;
        if (e.platform !== 'twitch') return `Conheçam ${arg}! Vale a pena seguir.`;
        const u = d.twitchUser ? await d.twitchUser(arg).catch(() => null) : null;
        if (!u) return `Conheçam ${arg}! Vale a pena seguir.`;
        const ch = d.twitchChannelOf ? await d.twitchChannelOf(u.id).catch(() => null) : null;
        return `Conheçam ${u.name}: twitch.tv/${u.login}${ch && ch.game ? ` (última categoria: ${ch.game})` : ''}. Vale a pena seguir!`;
      }
      case 'comandos': {
        const c = cfg.commands;
        const list = [
          ...c.custom.filter((x) => x.enabled && (x.platforms === 'both' || x.platforms === e.platform) && userLevel(e) >= permLevel(x.perm)).map((x) => x.name),
          ...BUILTIN_KEYS.filter((k) => c.builtin[k].enabled && (BUILTIN[k].platform === 'both' || BUILTIN[k].platform === e.platform) && userLevel(e) >= permLevel(BUILTIN[k].perm)).map((k) => BUILTIN[k].names[0]),
        ];
        const p = cfg.points;
        if (p.enabled) {
          if (p.cmdPontos) list.push('!pontos');
          if (p.cmdTop) list.push('!top');
          if (p.cmdDar) list.push('!dar');
          if (p.cmdLoja) list.push('!loja', '!resgatar');
          if (p.allowUnite) list.push('!unir');
        }
        return `Comandos: ${[...new Set(list)].join(' ')}`;
      }
      default: return '';
    }
  }

  // -------------------------------------------------------------- temporizadores
  countLine() {
    if (this.lines === null) this.lines = 0;
    this.lines += 1;
  }

  /** Marca o alarme dos temporizadores se há algum ligado e a live está no ar. */
  async ensureTimers() {
    if (this.armed) return;
    const cfg = (await this.core.getConfig()).commands;
    if (!cfg.enabled || !cfg.timers.some((x) => x.enabled && x.message)) return;
    if (!(await this.core.isLive())) return;
    const tasks = (await this.storage.get('tasks')) || {};
    if (!tasks.timers) await this.core.schedule('timers', this.now() + TIMER_TICK_MS);
    this.armed = true;
  }

  async loadState() {
    const st = (await this.storage.get('timers')) || { lines: 0, last: {} };
    if (this.lines === null) this.lines = st.lines || 0;
    else this.lines = Math.max(this.lines, st.lines || 0);
    return st;
  }

  /** Alarme: manda no máximo um temporizador por minuto (o que está esperando há mais tempo). */
  async runTimers() {
    this.armed = false;
    const cfg = await this.core.getConfig();
    const c = cfg.commands;
    const on = c.enabled ? c.timers.filter((x) => x.enabled && x.message) : [];
    if (!on.length || !(await this.core.isLive())) return { sent: '' };
    const st = await this.loadState();
    const now = this.now();
    let pick = null;
    for (const tm of on) {
      const last = st.last[tm.id];
      if (!last) { st.last[tm.id] = { at: now, lines: this.lines }; continue; }
      if (now - last.at < tm.interval * 60_000 - 1000 || this.lines - last.lines < tm.minLines) continue;
      if (!pick || last.at < st.last[pick.id].at) pick = tm;
    }
    let sent = '';
    if (pick) {
      const text = safeReply(await this.fill(pick.message, { platform: 'twitch', user: { id: '', name: '', badges: [] } }, [], cfg, pick.id, false));
      if (text) {
        if (pick.platforms !== 'youtube') await this.core.reply('twitch', text);
        if (pick.platforms !== 'twitch') await this.core.reply('youtube', text, true);
        sent = pick.id;
      }
      st.last[pick.id] = { at: now, lines: this.lines };
    }
    for (const id of Object.keys(st.last)) if (!on.some((x) => x.id === id)) delete st.last[id];
    st.lines = this.lines;
    await this.storage.put('timers', st);
    await this.core.schedule('timers', now + TIMER_TICK_MS);
    this.armed = true;
    return { sent };
  }
}
