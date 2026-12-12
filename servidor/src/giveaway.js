/**
 * Sorteio e minigames (Fase 4), dentro do Durable Object do canal.
 *
 *  - Inscrições pelo chat (palavra-chave), com filtros (seguidores, subs/membros, plataforma), custo em pontos e peso.
 *  - Semente sorteada pelo servidor ao abrir; o painel e o OBS veem só o SHA-256 dela até o sorteio (compromisso).
 *  - Sorteio comum: drawClassic(semente, inscritos). Minigame: o servidor roda a simulação (games/logic.js) e decide;
 *    o OBS roda a mesma simulação só para desenhar. Comandos do chat entram numa rodada futura, iguais para todos.
 *  - Histórico com semente, lista de inscritos e comandos: dá para refazer e conferir o resultado.
 *
 * Storage: gw (sorteio atual), game (jogo atual), gwh:<hora> (histórico, um por sorteio).
 * Mensagens: gw, game, gameInput, gameEnd.
 */
import { randomToken, sha256Hex } from './crypto.js';
import { viewerKey, messageText } from './points.js';
import {
  ALGO, ALGOS, GAME_MODES, GAME_BONUS, SHOOTER_WIN, SHOOTER_TIME, COMMANDS, CMD_COOLDOWN, CMD_LEAD, INTRO_MS, ROUND_MS,
  drawClassic, preselect, reelNames, pickNames, simulate, roundAt,
} from '../../assets/js/games/logic.js';
import { cleanGiveaway, classFromText, MAX_ENTRIES, HISTORY_MAX, REVEAL_NAMES, revealMs } from '../../assets/js/games/giveaway-spec.js';

const PUSH_MS = 800;
const ANNOUNCE_EXTRA_MS = 1500; // anúncio no chat: logo depois que a animação mostra o vencedor
const GAME_KEEP_MS = 60_000; // jogo terminado ainda vai para quem conecta
const MAX_INPUTS = 3000;
const CMD_WORDS = { '!atacar': 'atk', '!attack': 'atk', '!defender': 'def', '!defend': 'def', '!turbo': 'turbo' };

const BOT_A = ['Lobo', 'Dragão', 'Pixel', 'Corvo', 'Raio', 'Tigre', 'Fênix', 'Ninja', 'Viking', 'Mago', 'Pirata', 'Robô', 'Cometa', 'Golem', 'Falcão', 'Samurai'];
const BOT_B = ['Roxo', 'Veloz', 'Feroz', 'Sombrio', 'Dourado', 'Rubro', 'Gelado', 'Brabo', 'Zen', 'Turbo', 'Lunar', 'Solar'];

const fill = (s, vars) => String(s || '').replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const lower = (s) => String(s || '').toLowerCase();

export class Giveaways {
  constructor(core) {
    this.core = core;
    this.gw = undefined;
    this.game = undefined;
    this.lastPush = 0;
    this.pushTimer = null;
    this.follows = new Map();
  }

  get storage() { return this.core.ctx.storage; }
  now() { return this.core.now(); }

  async load() {
    if (this.gw === undefined) this.gw = (await this.storage.get('gw')) || null;
    if (this.game === undefined) this.game = (await this.storage.get('game')) || null;
  }

  async saveGw() { await this.storage.put('gw', this.gw); }
  async saveGame() { await this.storage.put('game', this.game); }

  // -------------------------------------------------------------- o que cada um vê
  publicGw() {
    const g = this.gw;
    if (!g) return null;
    const last = g.winners[g.winners.length - 1];
    return {
      id: g.id, status: g.status, title: g.opts.title, keyword: g.opts.keyword, mode: g.opts.mode, style: g.opts.style,
      cost: g.opts.cost, onlyFollowers: g.opts.onlyFollowers, onlySubs: g.opts.onlySubs, platforms: g.opts.platforms,
      chatCommands: g.opts.chatCommands, count: g.entries.length,
      recent: g.entries.slice(-14).map((e) => ({ n: e.n, p: e.p })),
      endsAt: g.endsAt || 0, seedHash: g.seedHash, seed: g.revealed ? g.seed : '',
      winner: last ? { n: last.n, p: last.p, drawNo: last.drawNo } : null,
      winners: g.winners.length, draw: g.draw || null, test: Boolean(g.test),
      confirm: this.publicConfirm(), noShows: g.noShows || 0,
    };
  }

  /** 0.10.4: confirmação de presença. left/startIn em ms a partir do envio (o relógio de quem recebe pode estar errado). */
  publicConfirm() {
    const c = this.gw && this.gw.confirm;
    if (!c) return null;
    const now = this.now();
    return {
      n: c.n, p: c.p, word: this.gw.opts.confirmMode === 'word' ? this.gw.opts.confirmWord : '', // '' = qualquer mensagem (0.10.5)
      secs: this.gw.opts.confirmSecs, state: c.state,
      left: Math.max(0, c.until - now), startIn: Math.max(0, c.startAt - now),
    };
  }

  ownerGw() {
    const pub = this.publicGw();
    if (!pub) return null;
    return {
      ...pub, opts: this.gw.opts, warn: this.gw.warn || '',
      entries: this.gw.entries.map((e) => ({ k: e.k, n: e.n, p: e.p, w: e.w, s: e.s ? 1 : 0, c: e.c || 0, bot: Boolean(e.bot), paid: e.paid || 0 })),
      winnersList: this.gw.winners.map((w) => ({ n: w.n, p: w.p, drawNo: w.drawNo, mode: w.mode, at: w.at })),
    };
  }

  publicGame() {
    const g = this.game;
    if (!g) return null;
    return {
      id: g.id, gwId: g.gwId || '', mode: g.mode, seed: g.seed, title: g.title, test: Boolean(g.test),
      players: g.players.map((p) => ({ n: p.n, p: p.p, w: p.w, s: p.s ? 1 : 0, c: p.c || 0 })), inputs: g.inputs, startAt: g.startAt,
      algo: g.algo || ALGO, bonus: g.bonus || 0, win: g.win || 'survivor', time: g.time || 0,
      status: g.status, result: g.result || null, chatCommands: g.chatCommands !== false,
    };
  }

  pushGw(force = false) {
    const send = () => {
      this.pushTimer = null;
      this.lastPush = this.now();
      this.core.broadcast({ t: 'gw', gw: this.publicGw() });
    };
    const wait = PUSH_MS - (this.now() - this.lastPush);
    if (force || wait <= 0) {
      if (this.pushTimer) clearTimeout(this.pushTimer);
      send();
    } else if (!this.pushTimer) {
      this.pushTimer = setTimeout(send, wait);
    }
  }

  pushGame() {
    this.core.broadcast({ t: 'game', game: this.publicGame(), now: this.now() });
  }

  /** O que vai para quem acabou de conectar. */
  async onConnect(ws) {
    await this.load();
    if (this.gw) this.core.send(ws, { t: 'gw', gw: this.publicGw() });
    const g = this.game;
    if (g && (g.status === 'running' || this.now() - (g.endedAt || 0) < GAME_KEEP_MS)) {
      this.core.send(ws, { t: 'game', game: this.publicGame(), now: this.now() });
    }
  }

  async announce(text) {
    if (!text) return;
    await this.core.reply('twitch', text);
    await this.core.reply('youtube', text);
  }

  // -------------------------------------------------------------- abrir, fechar, cancelar
  async open(raw) {
    await this.load();
    if (this.gw && ['open', 'closed', 'game'].includes(this.gw.status)) return { ok: false, error: 'busy' };
    if (this.game && this.game.status === 'running') return { ok: false, error: 'game_running' };
    const opts = cleanGiveaway(raw);
    const seed = randomToken(16);
    const now = this.now();
    this.gw = {
      id: randomToken(6), status: 'open', opts, seed, seedHash: await sha256Hex(seed), revealed: false,
      createdAt: now, endsAt: opts.duration ? now + opts.duration * 60_000 : 0, entries: [], winners: [], draw: null, test: false, warn: '',
    };
    await this.saveGw();
    if (this.gw.endsAt) await this.core.schedule('gwClose', this.gw.endsAt);
    this.pushGw(true);
    if (opts.announce) {
      const pts = (await this.core.getConfig()).points.name;
      const cls = opts.mode === 'arena' ? ` Escolha a classe: ${opts.keyword} guerreiro ou ${opts.keyword} arqueiro.` : '';
      await this.announce(`${opts.title}: digite ${opts.keyword} no chat para participar!${opts.cost ? ` (custa ${opts.cost} ${pts})` : ''}${cls}`);
    }
    return { ok: true, gw: this.ownerGw() };
  }

  async close() {
    await this.load();
    if (!this.gw || this.gw.status !== 'open') return { ok: false, error: 'not_open' };
    this.gw.status = 'closed';
    this.gw.closedAt = this.now();
    await this.saveGw();
    await this.core.unschedule('gwClose');
    this.pushGw(true);
    if (this.gw.opts.announce && !this.gw.test) await this.announce(`Inscrições encerradas: ${this.gw.entries.length} participante(s).`);
    // 0.10.0: minigame comprado na loja começa sozinho quando acaba o tempo de entrada
    if (this.gw.shop) return this.autoDraw();
    return { ok: true, gw: this.ownerGw() };
  }

  /** 0.10.0: nada rodando (sorteio aberto ou minigame) = a loja pode abrir um minigame. */
  async isFree() {
    await this.load();
    return !(this.gw && ['open', 'closed', 'game'].includes(this.gw.status)) && !(this.game && this.game.status === 'running');
  }

  /**
   * 0.10.0: item da loja com ação "minigame" (ex.: !arena). Abre as inscrições por alguns minutos, já com quem
   * comprou dentro, e depois começa o jogo sozinho. rid = resgate da loja (devolve os pontos se ninguém mais entrar).
   */
  async openFromShop(item, buyer, rid) {
    const r = await this.open({
      title: item.name, keyword: item.gameKeyword, mode: item.game, duration: item.gameMinutes,
      announce: true, cost: 0, chatCommands: true, gameBonus: 'off', winnerMsg: 'Parabéns, {nome}! Você venceu: {premio}',
    });
    if (!r.ok) return r;
    this.gw.shop = { rid: rid || '', by: buyer ? buyer.user.name : '' };
    if (buyer) await this.enter(buyer, await this.core.getConfig(), 0);
    await this.saveGw();
    return { ok: true };
  }

  async autoDraw() {
    const r = await this.draw();
    if (r.ok) return r;
    // menos de 2 pessoas: cancela e devolve os pontos de quem comprou
    const rid = this.gw.shop.rid;
    await this.cancel();
    if (rid) await this.core.shop.refundId(rid).catch(() => {});
    await this.announce(`"${this.gw.opts.title}" cancelado: precisa de pelo menos 2 participantes.${rid ? ' Os pontos foram devolvidos.' : ''}`);
    return r;
  }

  async refund(entries) {
    const paid = entries.filter((e) => e.paid > 0 && !e.bot);
    if (!paid.length) return;
    await this.core.points.load();
    for (const e of paid) {
      const r = this.core.points.resolve(e.k);
      if (r) {
        r.pts += e.paid;
        this.core.points.mark(r);
      }
    }
    await this.core.points.save();
    await this.core.ensureTick();
  }

  /** onlyGame: só o jogo de teste (página Minigames), sem mexer no sorteio aberto. */
  async cancel(onlyGame = false) {
    await this.load();
    let changed = false;
    if (this.game && this.game.status === 'running') {
      this.game.status = 'cancelled';
      this.game.endedAt = this.now();
      await this.saveGame();
      await this.core.unschedule('game');
      this.core.broadcast({ t: 'gameEnd', id: this.game.id, cancelled: true });
      changed = true;
    }
    if (!onlyGame && this.gw && ['open', 'closed', 'game'].includes(this.gw.status)) {
      if (!this.gw.test && !this.gw.winners.length) await this.refund(this.gw.entries);
      this.gw.status = 'cancelled';
      await this.saveGw();
      await this.core.unschedule('gwClose');
      await this.core.unschedule('gwAnnounce');
      changed = true;
    }
    // 0.10.4: cancelar também para a espera da confirmação
    if (!onlyGame && this.gw && this.gw.confirm && this.gw.confirm.state === 'wait') {
      this.gw.confirm = null;
      await this.saveGw();
      await this.core.unschedule('gwConfirm');
      changed = true;
    }
    if (changed && !onlyGame) this.pushGw(true);
    return changed ? { ok: true, gw: this.ownerGw() } : { ok: false, error: 'nothing_running' };
  }

  /** Limpa o sorteio terminado (o histórico continua). */
  async reset() {
    await this.load();
    if (this.gw && ['open', 'closed', 'game'].includes(this.gw.status)) return { ok: false, error: 'busy' };
    this.gw = null;
    await this.storage.delete('gw');
    await this.core.unschedule('gwConfirm'); // 0.10.4
    this.core.broadcast({ t: 'gw', gw: null });
    return { ok: true, gw: null };
  }

  // -------------------------------------------------------------- inscrições
  async isFollower(userId) {
    if (this.follows.has(userId)) return this.follows.get(userId);
    const uid = await this.core.uid();
    const r = this.core.deps.twitchFollows && uid ? await this.core.deps.twitchFollows(uid, userId).catch(() => null) : null;
    if (r !== null) this.follows.set(userId, r);
    return r;
  }

  /** Mensagem de chat: entrada no sorteio ou comando do minigame. */
  async onChat(e, cfg) {
    await this.load();
    const text = lower(messageText(e));
    if (!text) return;
    const word = text.split(/\s+/)[0];
    if (this.gw && this.gw.status === 'open' && word === this.gw.opts.keyword) await this.enter(e, cfg, classFromText(text));
    const c = this.gw && this.gw.confirm;
    // 0.10.5: por padrão qualquer mensagem do ganhador confirma; com 'word', só a palavra escolhida
    const anyMsg = this.gw && this.gw.opts.confirmMode !== 'word';
    if (c && c.state === 'wait' && (anyMsg || word === this.gw.opts.confirmWord) && viewerKey(e) === c.k) await this.confirmed();
    if (this.game && this.game.status === 'running' && CMD_WORDS[word]) await this.chatCommand(e, CMD_WORDS[word]);
  }

  /** c = classe da arena escolhida na mensagem (0 = sorteada). Quem já entrou pode trocar a classe sem pagar de novo. */
  async enter(e, cfg, c = 0) {
    const g = this.gw;
    const o = g.opts;
    const k = viewerKey(e);
    if (!k || e.blocked) return false;
    if (o.platforms !== 'both' && o.platforms !== e.platform) return false;
    const already = g.entries.find((x) => x.k === k);
    if (already) {
      if (!c || already.c === c) return false;
      already.c = c;
      await this.saveGw();
      this.pushGw();
      return true;
    }
    if (g.entries.length >= MAX_ENTRIES) return false;
    const badges = (e.user && e.user.badges) || [];
    const isSub = badges.includes('subscriber') || badges.includes('broadcaster');
    const isMember = badges.includes('member') || (e.platform === 'youtube' && badges.includes('broadcaster'));
    if (o.onlySubs && !isSub && !isMember) return false;
    if (o.onlyFollowers && e.platform === 'twitch' && !badges.includes('broadcaster')) {
      const f = await this.isFollower(e.user.id);
      if (f === null && !g.warn) {
        g.warn = 'follow_check_failed';
        await this.saveGw();
        this.core.pushStatus();
      }
      if (f !== true) return false;
    }
    let paid = 0;
    if (o.cost > 0) {
      if (!cfg.points.enabled) return false;
      await this.core.points.load();
      const r = this.core.points.resolve(k);
      if (!r || r.pts < o.cost) return false;
      this.core.points.add(r.k, -o.cost);
      paid = o.cost;
      await this.core.ensureTick();
      this.core.pushTop();
    }
    let w = 1;
    const sub = badges.includes('subscriber');
    const member = badges.includes('member');
    if (sub) w = Math.max(w, o.subWeight);
    if (member) w = Math.max(w, o.memberWeight);
    g.entries.push({ k, n: e.user.name, p: e.platform, w, s: sub || member ? 1 : 0, c, at: this.now(), paid });
    await this.saveGw();
    this.pushGw();
    return true;
  }

  /** Painel: tira alguém da lista (devolve os pontos). */
  async remove(k) {
    await this.load();
    if (!this.gw || !['open', 'closed'].includes(this.gw.status)) return { ok: false, error: 'not_open' };
    const i = this.gw.entries.findIndex((x) => x.k === k);
    if (i < 0) return { ok: false, error: 'not_found' };
    const [e] = this.gw.entries.splice(i, 1);
    await this.refund([e]);
    await this.saveGw();
    this.pushGw(true);
    return { ok: true, gw: this.ownerGw() };
  }

  /** Bots para testar (o sorteio vira "teste": não anuncia no chat nem cobra pontos). */
  makeBots(n, startAt = 0, opts = {}) {
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const num = startAt + i + 1;
      const name = `${BOT_A[num % BOT_A.length]}${BOT_B[Math.floor(num / BOT_A.length) % BOT_B.length]}${num}`;
      const p = num % 3 === 0 ? 'youtube' : 'twitch';
      const s = Math.random() < 0.2;
      const extra = s ? (p === 'twitch' ? opts.subWeight || 1 : opts.memberWeight || 1) : 1;
      out.push({ k: `bot:${num}`, n: name, p, w: extra, s: s ? 1 : 0, c: num % 3, at: this.now(), paid: 0, bot: true });
    }
    return out;
  }

  async addBots(n) {
    await this.load();
    if (!this.gw || this.gw.status !== 'open') return { ok: false, error: 'not_open' };
    const count = Math.max(1, Math.min(200, Math.floor(Number(n) || 10)));
    const already = this.gw.entries.filter((e) => e.bot).length;
    const room = MAX_ENTRIES - this.gw.entries.length;
    this.gw.entries.push(...this.makeBots(Math.min(count, room), already, this.gw.opts));
    this.gw.test = true;
    await this.saveGw();
    this.pushGw(true);
    return { ok: true, gw: this.ownerGw() };
  }

  // -------------------------------------------------------------- sortear
  eligible() {
    const won = new Set(this.gw.winners.map((w) => w.k));
    return this.gw.entries.filter((e) => !won.has(e.k));
  }

  async draw() {
    await this.load();
    const g = this.gw;
    if (!g || !['open', 'closed', 'done'].includes(g.status)) return { ok: false, error: 'not_ready' };
    if (this.game && this.game.status === 'running') return { ok: false, error: 'game_running' };
    if (g.status === 'open') {
      g.status = 'closed';
      await this.core.unschedule('gwClose');
    }
    const list = this.eligible();
    const mode = g.opts.mode;
    const drawNo = g.winners.length;
    const seed = `${g.seed}:${drawNo}`;
    const now = this.now();
    if (mode === 'classic') {
      if (!list.length) return { ok: false, error: 'no_entries' };
      const idx = drawClassic(seed, list);
      const win = list[idx];
      g.revealed = true;
      g.status = 'done';
      g.winners.push({ k: win.k, n: win.n, p: win.p, at: now, drawNo, mode });
      // 0.7.0: a animação (roleta, caixas, roda, nomes sumindo ou direto) só mostra o vencedor já sorteado acima
      const style = g.opts.style;
      g.draw = {
        at: now, drawNo, style, secs: style === 'instant' ? 0 : g.opts.revealTime, winner: { n: win.n, p: win.p },
        reel: style === 'roulette' || style === 'boxes' ? reelNames(seed, list, win).map((e) => ({ n: e.n, p: e.p })) : [],
      };
      if (REVEAL_NAMES[style]) g.draw.names = pickNames(seed, list, win, REVEAL_NAMES[style]).map((e) => ({ n: e.n, p: e.p, win: e === win ? 1 : 0 }));
      // 0.10.4: a contagem da confirmação começa quando a animação mostra o vencedor
      const confirming = await this.startConfirm(win, revealMs(g.draw) + ANNOUNCE_EXTRA_MS);
      await this.saveGw();
      await this.record({ mode, seed, entries: list, winnerIdx: idx, winner: win });
      this.pushGw(true);
      if ((g.opts.announce || confirming) && !g.test) {
        g.pending = [g.opts.announce ? fill(g.opts.winnerMsg, { nome: win.n, premio: g.opts.title }) : '', confirming ? this.confirmText(win) : '']
          .filter(Boolean).join(' ');
        await this.saveGw();
        await this.core.schedule('gwAnnounce', now + revealMs(g.draw) + ANNOUNCE_EXTRA_MS);
      }
      return { ok: true, gw: this.ownerGw() };
    }
    if (list.length < 2) return { ok: false, error: 'need_two' };
    const pick = preselect(seed, list);
    g.revealed = true;
    g.status = 'game';
    g.draw = null;
    await this.saveGw();
    await this.startGame({
      mode, seed, title: g.opts.title, test: g.test, gwId: g.id, drawNo, chatCommands: g.opts.chatCommands,
      bonus: Math.max(0, GAME_BONUS.indexOf(g.opts.gameBonus)), win: g.opts.shooterWin, time: g.opts.shooterTime,
      players: pick.map((i) => list[i]), entries: list, picked: pick,
    });
    this.pushGw(true);
    return { ok: true, gw: this.ownerGw() };
  }

  async sendAnnounce() {
    await this.load();
    if (!this.gw || !this.gw.pending) return;
    const text = this.gw.pending;
    this.gw.pending = '';
    await this.saveGw();
    await this.announce(text);
  }

  // -------------------------------------------------------------- minigame
  async startGame({ mode, seed, title, test, gwId = '', drawNo = 0, chatCommands = true, bonus = 0, win = 'survivor', time = 0, players, entries = null, picked = null }) {
    const now = this.now();
    const kills = mode === 'shooter' && SHOOTER_WIN.includes(win) && win === 'kills';
    this.game = {
      id: randomToken(6), gwId, drawNo, mode, seed, title, test: Boolean(test), chatCommands, algo: ALGO, bonus,
      win: kills ? 'kills' : 'survivor',
      time: kills ? Math.max(SHOOTER_TIME.min, Math.min(SHOOTER_TIME.max, Math.round(Number(time) || SHOOTER_TIME.def))) : 0,
      players: players.map((e) => ({ k: e.k, n: e.n, p: e.p, w: e.w || 1, s: e.s ? 1 : 0, c: e.c || 0 })),
      inputs: [], used: {}, startAt: now + INTRO_MS, status: 'running', rounds: 0,
      audit: entries ? { entries: entries.map((e) => [e.n, e.p, e.w || 1, e.s ? 1 : 0, e.c || 0]), picked } : null,
    };
    await this.planEnd();
    this.pushGame();
  }

  /** Roda a simulação (sem desenho) para saber quando o jogo termina e marca o alarme. */
  async planEnd() {
    const res = simulate(this.game, { lite: true });
    this.game.rounds = res.rounds;
    this.game.endAt = this.game.startAt + res.rounds * res.roundMs;
    await this.saveGame();
    await this.core.schedule('game', this.game.endAt + 300);
    return res;
  }

  async chatCommand(e, c) {
    const g = this.game;
    if (!g.chatCommands || !COMMANDS[g.mode].includes(c)) return false;
    const k = viewerKey(e);
    const i = k ? g.players.findIndex((p) => p.k === k) : -1;
    if (i < 0) return false;
    return this.addInput(i, c);
  }

  async addInput(i, c) {
    const g = this.game;
    if (!g || g.status !== 'running' || g.inputs.length >= MAX_INPUTS) return false;
    const r = Math.max(1, roundAt(g, this.now())) + CMD_LEAD[g.mode];
    if (r > g.rounds) return false; // o jogo já estará decidido
    const last = g.used[i];
    if (last && r - last < CMD_COOLDOWN[g.mode]) return false;
    g.used[i] = r;
    const input = { r, i, c };
    g.inputs.push(input);
    await this.saveGame();
    this.core.broadcast({ t: 'gameInput', id: g.id, input });
    return true;
  }

  /** Botão de teste: um participante qualquer manda um comando. */
  async testInput() {
    await this.load();
    const g = this.game;
    if (!g || g.status !== 'running') return { ok: false, error: 'no_game' };
    const cmds = COMMANDS[g.mode];
    if (!cmds.length) return { ok: false, error: 'no_commands' };
    for (let t = 0; t < 20; t += 1) {
      const ok = await this.addInput(Math.floor(Math.random() * g.players.length), cmds[Math.floor(Math.random() * cmds.length)]);
      if (ok) return { ok: true };
    }
    return { ok: false, error: 'cooldown' };
  }

  async testGame(mode, bots, bonus = 'normal', win = 'survivor', time = 0) {
    await this.load();
    if (!GAME_MODES.includes(mode)) return { ok: false, error: 'bad_mode' };
    if (this.game && this.game.status === 'running') return { ok: false, error: 'game_running' };
    if (this.gw && this.gw.status === 'game') return { ok: false, error: 'busy' };
    const n = Math.max(2, Math.min(200, Math.floor(Number(bots) || 10)));
    const lv = Math.max(0, GAME_BONUS.indexOf(bonus));
    await this.startGame({ mode, seed: randomToken(16), title: 'Teste com bots', test: true, bonus: lv, win, time, players: this.makeBots(n, 0, { subWeight: 2, memberWeight: 2 }) });
    return { ok: true, game: this.publicGame() };
  }

  /** Alarme do fim do jogo: confere (os comandos podem ter mudado o final) e encerra. */
  async onGameAlarm() {
    await this.load();
    const g = this.game;
    if (!g || g.status !== 'running') return;
    const res = await this.planEnd();
    if (this.now() + 50 < g.endAt) return;
    await this.core.unschedule('game');
    const win = g.players[res.winner];
    g.status = 'done';
    g.endedAt = this.now();
    g.result = { winner: res.winner, n: win.n, p: win.p, top: res.placements.slice(0, 10) };
    await this.saveGame();
    this.core.broadcast({ t: 'gameEnd', id: g.id, result: g.result });
    const gw = this.gw;
    if (gw && gw.id === g.gwId && gw.status === 'game') {
      gw.status = 'done';
      gw.winners.push({ k: win.k, n: win.n, p: win.p, at: this.now(), drawNo: g.drawNo, mode: g.mode });
      const confirming = await this.startConfirm(win, 0); // 0.10.4
      await this.saveGw();
      await this.record({ mode: g.mode, seed: g.seed, entries: g.audit ? g.audit.entries : [], picked: g.audit && g.audit.picked, inputs: g.inputs, winnerIdx: res.winner, winner: win, rounds: res.rounds, algo: g.algo, bonus: g.bonus || 0, win: g.win, time: g.time });
      this.pushGw(true);
      if ((gw.opts.announce || confirming) && !gw.test) {
        await this.announce([gw.opts.announce ? fill(gw.opts.winnerMsg, { nome: win.n, premio: gw.opts.title }) : '', confirming ? this.confirmText(win) : ''].filter(Boolean).join(' '));
      }
    }
  }

  // -------------------------------------------------------------- 0.10.4: confirmação de presença
  confirmText(win) {
    const o = this.gw.opts;
    if (o.confirmMode !== 'word') return `@${win.n}, mande qualquer mensagem no chat em até ${o.confirmSecs} segundos para confirmar a presença!`;
    return `@${win.n}, digite ${o.confirmWord} no chat em até ${o.confirmSecs} segundos para confirmar a presença!`;
  }

  /** Começa a esperar o vencedor confirmar (se a opção estiver ligada). delay = até o vencedor aparecer na tela. */
  async startConfirm(win, delay) {
    const g = this.gw;
    if (!g.opts.confirm) {
      g.confirm = null;
      return false;
    }
    const startAt = this.now() + delay;
    g.confirm = { k: win.k, n: win.n, p: win.p, startAt, until: startAt + g.opts.confirmSecs * 1000, state: 'wait' };
    await this.core.schedule('gwConfirm', g.confirm.until);
    return true;
  }

  async confirmed() {
    const g = this.gw;
    const c = g.confirm;
    c.state = 'ok';
    c.at = this.now();
    await this.core.unschedule('gwConfirm');
    await this.saveGw();
    this.pushGw(true);
    if (!g.test) await this.announce(`${c.n} confirmou a presença! Parabéns!`);
  }

  /** Botão de teste da página: confirma no lugar do vencedor (sorteio com bots). */
  async confirmTest() {
    await this.load();
    const c = this.gw && this.gw.confirm;
    if (!c || c.state !== 'wait') return { ok: false, error: 'no_confirm' };
    await this.confirmed();
    return { ok: true, gw: this.ownerGw() };
  }

  /** Alarme: acabou o tempo e o vencedor não confirmou. Marca e sorteia outro. */
  async onConfirmAlarm() {
    await this.load();
    const g = this.gw;
    const c = g && g.confirm;
    if (!c || c.state !== 'wait' || g.status !== 'done') return;
    if (this.now() + 50 < c.until) {
      await this.core.schedule('gwConfirm', c.until);
      return;
    }
    c.state = 'missed';
    g.noShows = (g.noShows || 0) + 1;
    const last = g.winners[g.winners.length - 1];
    if (last && last.k === c.k) last.noShow = true;
    await this.saveGw();
    if (!g.test) await this.announce(`${c.n} não confirmou a presença a tempo. Sorteando outra pessoa...`);
    let next;
    if (g.opts.mode === 'classic') {
      next = await this.draw();
    } else {
      next = await this.nextPlaced();
    }
    if (!next.ok) {
      g.confirm = { ...c, state: 'none' };
      await this.saveGw();
      this.pushGw(true);
      if (!g.test) await this.announce('Não sobrou ninguém para sortear.');
    }
  }

  /** Minigame: quem ficou em seguida na classificação do jogo (sem rodar outro jogo). */
  async nextPlaced() {
    const g = this.gw;
    const game = this.game;
    if (!game || game.gwId !== g.id || !game.result) return { ok: false, error: 'no_game' };
    const used = new Set(g.winners.map((w) => w.k));
    const idx = (game.result.top || []).find((i) => game.players[i] && !used.has(game.players[i].k));
    if (idx === undefined) return { ok: false, error: 'no_entries' };
    const win = game.players[idx];
    g.winners.push({ k: win.k, n: win.n, p: win.p, at: this.now(), drawNo: game.drawNo, mode: game.mode, place: (game.result.top.indexOf(idx) + 1) });
    const confirming = await this.startConfirm(win, 0);
    await this.saveGw();
    this.pushGw(true);
    if (!g.test) {
      await this.announce([g.opts.announce ? fill(g.opts.winnerMsg, { nome: win.n, premio: g.opts.title }) : '', confirming ? this.confirmText(win) : ''].filter(Boolean).join(' '));
    }
    return { ok: true };
  }

  // -------------------------------------------------------------- histórico (para conferir)
  async record({ mode, seed, entries, picked = null, inputs = [], winnerIdx, winner, rounds = 0, algo = ALGO, bonus = 0, win = 'survivor', time = 0 }) {
    const g = this.gw;
    const at = this.now();
    const rec = {
      id: `${at}-${g.winners.length}`, at, algo: ALGOS.includes(algo) ? algo : ALGO, bonus, title: g.opts.title, mode, seed, seedHash: g.seedHash,
      count: entries.length, test: Boolean(g.test), winner: { n: winner.n, p: winner.p }, winnerIdx, rounds,
      entries: entries.map((e) => (Array.isArray(e) ? e : [e.n, e.p, e.w || 1, e.s ? 1 : 0, e.c || 0])), picked, inputs,
      win: win || 'survivor', time: time || 0,
    };
    await this.storage.put(`gwh:${String(at).padStart(15, '0')}`, rec);
    const all = await this.storage.list({ prefix: 'gwh:' });
    const keys = [...all.keys()].sort();
    for (const key of keys.slice(0, Math.max(0, keys.length - HISTORY_MAX))) await this.storage.delete(key);
  }

  async history() {
    const all = await this.storage.list({ prefix: 'gwh:' });
    return [...all.values()].sort((a, b) => b.at - a.at)
      .map((r) => ({ id: r.id, at: r.at, title: r.title, mode: r.mode, count: r.count, test: r.test, winner: r.winner, seedHash: r.seedHash }));
  }

  async historyItem(id) {
    const all = await this.storage.list({ prefix: 'gwh:' });
    return [...all.values()].find((r) => r.id === id) || null;
  }

  async view() {
    await this.load();
    return { ok: true, gw: this.ownerGw(), game: this.publicGame(), history: await this.history(), now: this.now(), roundMs: ROUND_MS };
  }
}
