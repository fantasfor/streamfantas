/**
 * Durable Object "Canal": um por streamer (nome = uid). É o "dono" do tempo real daquele canal.
 *
 *  - WebSockets do painel e dos overlays no OBS, com a API de hibernação (conexão parada não gasta CPU);
 *  - recebe eventos (chat e avisos da Twitch pelo webhook, eventos de teste), aplica a moderação,
 *    conta metas e pontos, responde comandos do chat e manda tudo para os conectados;
 *  - lê o chat do YouTube com um alarme, só enquanto alguém está conectado, com teto de cota por dia;
 *  - controla a fila de alertas (pausar, pular) e derruba overlays cuja chave foi trocada.
 *
 * Um alarme só por Durable Object: as tarefas ("yt", "tick") guardam a próxima hora em "tasks" e o alarme
 * dispara na mais próxima.
 *
 * Rotas internas (só o Worker chama): /ws, /event, /overlay, /revoke, /config, /alertctl, /goal, /live,
 *   /points/top, /points/adjust, /points/merge, /points/unmerge, /yt/start, /yt/stop, /yt/send, /status, /clear
 *   /gw, /gw/open|close|draw|cancel|reset|bots|remove|test-game|test-input, /gw/history?id= (Fase 4, ver giveaway.js)
 * Mensagens para o navegador: hello, history, event, overlay, status, revoked, config, goals, top, alertctl, celebrate,
 *   gw, game, gameInput, gameEnd
 * 0.8.0: /sim, /stats, /stats/reset, /poll, /poll/start|end|clear, /shop, /shop/public|decide|restock|clear-log;
 *   mensagens stats (labels e espectadores), poll (enquete) e shop (só painel: estoque e fila)
 */
import { fromYouTube, simEvent, SIM_TYPES } from './events.js';
import { quotaDay, nextDelay, findLiveChat, listMessages, sendMessage, COST, YouTubeError } from './youtube.js';
import { Points, viewerKey } from './points.js';
import { Giveaways } from './giveaway.js';
import { Commands } from './commands.js';
import { Media } from './media.js';
import { Stats } from './stats.js';
import { Polls } from './poll.js';
import { Shop } from './shop.js';
import { TtsCmd } from './tts.js';
import { piperVoicesIn } from '../../assets/js/tts.js';
import { ThirdPartyEmotes } from './emotes3p.js';
import { sanitizeSettings, censor, VIT_LOOK_KEYS } from '../../assets/js/widgets/settings.js';

const CHAT_HISTORY = 60;
const EVENT_HISTORY = 30;
const IDLE_STOP_MS = 2 * 60_000;
const RETRY_MS = 30_000;
const TICK_MS = 60_000;
const BACKUP_MS = 10 * 60_000;
const CHATTERS_MS = 5 * 60_000;
// 0.10.7: procura sozinha a live do YouTube (1 unidade de cota por procura) só enquanto o painel ou o OBS estão abertos
export const YT_WATCH_MS = 3 * 60_000;      // sem live: procura de novo a cada 3 min (no máximo 20 unidades por hora)
const YT_WATCH_SLOW_MS = 30 * 60_000;       // YouTube não vinculado, sem permissão ou sem cota: tenta de novo em 30 min
const TOP_THROTTLE_MS = 10_000;
const REPLY_WINDOW_MS = 30_000;
const REPLY_MAX = 15;
const TOP_SEND = 20;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const lower = (s) => String(s || '').toLowerCase();

// tipo de meta -> quanto cada evento soma
function goalDelta(type, e) {
  switch (type) {
    case 'follow': return e.kind === 'follow' ? 1 : 0;
    case 'sub':
      if (e.kind === 'sub') return 1;
      return e.kind === 'gift' && e.platform === 'twitch' ? Number(e.count) || 1 : 0;
    case 'bits': return e.kind === 'bits' ? Number(e.value) || 0 : 0;
    case 'superchat': return e.kind === 'superchat' || e.kind === 'supersticker' ? Number(e.value) || 0 : 0;
    case 'member':
      if (e.kind === 'member') return 1;
      return e.kind === 'gift' && e.platform === 'youtube' ? Number(e.count) || 1 : 0;
    default: return 0;
  }
}

export class CanalCore {
  /**
   * deps: { youtubeToken(uid), fetchFn, now(), budget, WebSocketPair?, makeResponse?,
   *         twitchSend?(uid, text), twitchChatters?(uid), saveViewers?(uid, rows), loadViewers?(uid) }
   */
  constructor(ctx, deps) {
    this.ctx = ctx;
    this.deps = deps;
    this.chat = [];          // histórico do chat: só na memória (pode ser muito)
    this.seen = new Set();   // ids já recebidos (o webhook da Twitch pode repetir)
    this.seenOrder = [];
    this.config = null;
    this.points = new Points({
      storage: ctx.storage,
      now: () => this.now(),
      loadBackup: async () => {
        const uid = await this.uid();
        return uid && deps.loadViewers ? deps.loadViewers(uid) : [];
      },
    });
    this.lastTopAt = 0;
    this.replies = [];
    this.chatters = { at: 0, list: [] };
    this.gw = new Giveaways(this);
    this.commands = new Commands(this);
    this.media = new Media(ctx.storage, () => this.now());
    this.makeExtras();
  }

  /** 0.8.0: labels/espectadores, enquete, loja e emotes de 7TV/BTTV/FFZ. */
  makeExtras() {
    this.stats = new Stats(this);
    this.polls = new Polls(this);
    this.shop = new Shop(this);
    this.tts = new TtsCmd(this); // 0.10.0: !tts pago com pontos
    this.emotes = new ThirdPartyEmotes(this);
    this.simReplies = null;
  }

  now() {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  async uid() {
    if (!this.uidCache) this.uidCache = (await this.ctx.storage.get('uid')) || null;
    return this.uidCache;
  }

  async rememberUid(uid) {
    if (uid && uid !== this.uidCache) {
      this.uidCache = uid;
      await this.ctx.storage.put('uid', uid);
    }
  }

  sockets(tag) {
    return this.ctx.getWebSockets(tag);
  }

  send(ws, msg) {
    try { ws.send(JSON.stringify(msg)); } catch (e) { /* conexão já fechada */ }
  }

  broadcast(msg, tag) {
    const text = JSON.stringify(msg);
    for (const ws of this.sockets(tag)) {
      try { ws.send(text); } catch (e) { /* ignora */ }
    }
  }

  // -------------------------------------------------------------- configurações
  async getConfig() {
    if (!this.config) this.config = sanitizeSettings((await this.ctx.storage.get('config')) || {});
    return this.config;
  }

  /** Parte das configurações que o OBS pode ver (sem a lista de bloqueados). */
  async publicConfig() {
    const c = await this.getConfig();
    // 0.10.0: voz, volume e tamanho do TTS vão para o OBS (nada de preço/comando)
    return { alerts: c.alerts, points: { name: c.points.name }, tts: { voice: c.tts.voice, volume: c.tts.volume, maxChars: c.tts.maxChars, showText: c.tts.showText, rate: c.tts.rate, effect: c.tts.effect }, localVoices: [...piperVoicesIn(c)] }; // 0.10.4: velocidade e efeito. 0.10.6: vozes locais em uso (o OBS baixa ao abrir)
  }

  async setConfig(raw) {
    this.config = sanitizeSettings(raw);
    await this.ctx.storage.put('config', this.config);
    this.commands.armed = false;
    await this.commands.ensureTimers();
    this.broadcast({ t: 'config', config: await this.publicConfig() });
    this.broadcast({ t: 'goals', goals: await this.goalsView() });
    this.broadcast({ t: 'top', top: await this.topList() });
    await this.shop.push(); // estoque dos itens novos
  }

  // -------------------------------------------------------------- agendador (um alarme para tudo)
  async schedule(task, at) {
    const tasks = (await this.ctx.storage.get('tasks')) || {};
    tasks[task] = at;
    await this.ctx.storage.put('tasks', tasks);
    await this.armAlarm(tasks);
  }

  async unschedule(task) {
    const tasks = (await this.ctx.storage.get('tasks')) || {};
    delete tasks[task];
    await this.ctx.storage.put('tasks', tasks);
    await this.armAlarm(tasks);
  }

  async armAlarm(tasks) {
    const times = Object.values(tasks).filter(Number.isFinite);
    if (!times.length) return this.ctx.storage.deleteAlarm();
    const next = Math.min(...times);
    const current = await this.ctx.storage.getAlarm();
    if (current !== next) await this.ctx.storage.setAlarm(next);
  }

  async alarm() {
    const now = this.now();
    const tasks = (await this.ctx.storage.get('tasks')) || {};
    // o alarme foi marcado para a tarefa mais próxima: ela sempre roda (mesmo se o relógio adiantou um pouco)
    const earliest = Math.min(...Object.values(tasks).filter(Number.isFinite));
    const due = Object.entries(tasks).filter(([, at]) => at <= Math.max(now, earliest) + 50).map(([k]) => k);
    for (const k of due) delete tasks[k];
    await this.ctx.storage.put('tasks', tasks);
    for (const k of due) {
      try {
        if (k === 'yt') await this.ytPoll();
        if (k === 'ytWatch') await this.ytWatch();
        if (k === 'tick') await this.tick();
        if (k === 'gwClose') await this.gw.close();
        if (k === 'gwAnnounce') await this.gw.sendAnnounce();
        if (k === 'gwConfirm') await this.gw.onConfirmAlarm(); // 0.10.4: confirmação de presença
        if (k === 'game') await this.gw.onGameAlarm();
        if (k === 'timers') await this.commands.runTimers();
        if (k === 'viewers') await this.stats.pollViewers();
        if (k === 'pollEnd') await this.polls.end();
      } catch (e) {
        console.error('OVL_ALARM', k, e && e.message);
      }
    }
    await this.armAlarm((await this.ctx.storage.get('tasks')) || {});
  }

  // -------------------------------------------------------------- live (para os pontos por tempo assistindo)
  async liveState() {
    return (await this.ctx.storage.get('live')) || { twitch: false, manual: false };
  }

  async isLive() {
    const l = await this.liveState();
    return Boolean(l.twitch || l.manual || (await this.ytState()).running);
  }

  async setLive(patch) {
    const was = await this.isLive();
    const l = { ...(await this.liveState()), ...patch };
    await this.ctx.storage.put('live', l);
    const on = await this.isLive();
    // 0.7.0: hora em que a live começou (para o !uptime quando a API da Twitch não responde)
    if (on !== was || (on && !l.since)) {
      l.since = on ? this.now() : 0;
      if (!on) l.offAt = this.now();
      await this.ctx.storage.put('live', l);
    }
    // 0.8.0: live nova (mais de 30 min depois da anterior) = contadores da sessão zerados
    if (on && !was && this.now() - (l.offAt || 0) > 30 * 60_000) await this.stats.reset('session');
    if (on) {
      await this.ensureTick();
      await this.commands.ensureTimers();
      await this.stats.ensureViewers();
    }
    await this.pushStatus();
    return l;
  }

  async ensureTick() {
    const tasks = (await this.ctx.storage.get('tasks')) || {};
    if (!tasks.tick) await this.schedule('tick', this.now() + TICK_MS);
  }

  /** A cada minuto: pontos por tempo assistindo (só com live), grava pontos, cópia no Firestore a cada 10 min. */
  async tick() {
    const cfg = (await this.getConfig()).points;
    await this.points.load();
    const live = await this.isLive();
    if (live && cfg.enabled) { // 0.11.1: conta o tempo assistido (ranking) mesmo sem pontos por minuto
      const uid = await this.uid();
      if (this.deps.twitchChatters && uid && this.now() - this.chatters.at > CHATTERS_MS) {
        this.chatters = { at: this.now(), list: (await this.deps.twitchChatters(uid).catch(() => null)) || [] };
      }
      const blocked = new Set((await this.getConfig()).moderation.blockedUsers);
      this.points.tickWatch(cfg, this.chatters.list.filter((c) => !blocked.has(lower(c.name))));
      this.pushTop(true);
    }
    await this.points.save();
    const last = (await this.ctx.storage.get('backupAt')) || 0;
    if (this.now() - last >= BACKUP_MS || !live) await this.backup();
    if (live || this.points.dirty.size || this.points.backupDirty.size) await this.schedule('tick', this.now() + TICK_MS);
  }

  async backup() {
    const uid = await this.uid();
    const rows = this.points.takeBackup();
    await this.ctx.storage.put('backupAt', this.now());
    if (!rows.length || !uid || !this.deps.saveViewers) return 0;
    try {
      await this.deps.saveViewers(uid, rows);
    } catch (e) {
      for (const r of rows) this.points.backupDirty.add(r.k); // tenta de novo na próxima
      console.error('OVL_BACKUP', e && e.message);
    }
    return rows.length;
  }

  // -------------------------------------------------------------- YouTube: estado e cota
  async ytState() {
    return (await this.ctx.storage.get('yt')) || { running: false };
  }

  async usage() {
    const u = (await this.ctx.storage.get('usage')) || {};
    const day = quotaDay(this.now());
    return u.day === day ? u : { day, units: 0 };
  }

  async addUsage(units) {
    const u = await this.usage();
    u.units += units;
    await this.ctx.storage.put('usage', u);
    return u;
  }

  async status() {
    const yt = await this.ytState();
    const usage = await this.usage();
    const live = await this.liveState();
    return {
      youtube: { running: Boolean(yt.running), title: yt.title || '', reason: yt.reason || '', units: usage.units, budget: this.deps.budget, auto: !((await this.ctx.storage.get('ytAuto')) || {}).off },
      live: { twitch: Boolean(live.twitch), manual: Boolean(live.manual), youtube: Boolean(yt.running) },
      alerts: { paused: Boolean((await this.ctx.storage.get('alertctl') || {}).paused) },
      connected: { dash: this.sockets('dash').length, overlay: this.sockets('overlay').length },
    };
  }

  async pushStatus() {
    this.broadcast({ t: 'status', status: await this.status() }, 'dash');
  }

  // -------------------------------------------------------------- metas
  async goalState() {
    return (await this.ctx.storage.get('goals')) || {};
  }

  async goalsView() {
    const cfg = (await this.getConfig()).goals;
    const st = await this.goalState();
    return cfg.map((g) => {
      const s = st[g.id] || {};
      return { id: g.id, title: g.title, type: g.type, target: g.target, current: g.start + (s.acc || 0), endsAt: g.endsAt, endsAtTs: g.endsAtTs || 0, sound: g.sound, reached: Boolean(s.reached) };
    });
  }

  async applyGoals(events) {
    const cfg = (await this.getConfig()).goals;
    if (!cfg.length) return;
    const st = await this.goalState();
    const now = this.now();
    let changed = false;
    const celebrate = [];
    for (const g of cfg) {
      if (g.type === 'manual' || (g.endsAtTs && now > g.endsAtTs)) continue;
      let d = 0;
      for (const e of events) d += goalDelta(g.type, e);
      if (!d) continue;
      const s = st[g.id] || { acc: 0, reached: false };
      s.acc = Math.round((s.acc + d) * 100) / 100;
      if (!s.reached && g.start + s.acc >= g.target) {
        s.reached = true;
        celebrate.push(g.id);
      }
      st[g.id] = s;
      changed = true;
    }
    if (!changed) return;
    await this.ctx.storage.put('goals', st);
    this.broadcast({ t: 'goals', goals: await this.goalsView() });
    for (const id of celebrate) this.broadcast({ t: 'celebrate', id });
  }

  /** Painel: somar/tirar, definir valor, zerar ou comemorar (teste). */
  async adjustGoal({ id, delta, set, reset, celebrate }) {
    const g = (await this.getConfig()).goals.find((x) => x.id === id);
    if (!g) return { ok: false, error: 'not_found' };
    const st = await this.goalState();
    const s = st[id] || { acc: 0, reached: false };
    if (celebrate) {
      this.broadcast({ t: 'celebrate', id, test: true });
      return { ok: true };
    }
    if (reset) Object.assign(s, { acc: 0, reached: false });
    if (Number.isFinite(Number(set))) s.acc = Number(set) - g.start;
    if (Number.isFinite(Number(delta))) s.acc += Number(delta);
    s.acc = Math.max(-g.start, Math.round(s.acc * 100) / 100);
    const crossed = !s.reached && g.start + s.acc >= g.target;
    if (crossed) s.reached = true;
    if (g.start + s.acc < g.target) s.reached = false;
    st[id] = s;
    await this.ctx.storage.put('goals', st);
    this.broadcast({ t: 'goals', goals: await this.goalsView() });
    if (crossed) this.broadcast({ t: 'celebrate', id });
    return { ok: true };
  }

  // -------------------------------------------------------------- pontos: top e respostas no chat
  async topList() {
    await this.points.load();
    const c = await this.getConfig();
    return this.points.top(TOP_SEND, c.moderation.blockedUsers, c.points);
  }

  async pushTop(force = false) {
    if (!force && this.now() - this.lastTopAt < TOP_THROTTLE_MS) return;
    this.lastTopAt = this.now();
    this.broadcast({ t: 'top', top: await this.topList() });
  }

  /** ytAllowed: null = segue a opção dos pontos; true/false = decide quem chamou (comandos, temporizadores). */
  async reply(platform, text, ytAllowed = null) {
    if (!text) return false;
    const now = this.now();
    this.replies = this.replies.filter((t) => now - t < REPLY_WINDOW_MS);
    if (this.replies.length >= REPLY_MAX) return false;
    this.replies.push(now);
    const uid = await this.uid();
    if (platform === 'twitch' && this.deps.twitchSend && uid) return this.deps.twitchSend(uid, text.slice(0, 450)).catch(() => false);
    const yt = ytAllowed === null ? (await this.getConfig()).points.replyYouTube : ytAllowed;
    if (platform === 'youtube' && yt) return (await this.ytSend(text.slice(0, 190))).ok;
    return false;
  }

  // -------------------------------------------------------------- eventos
  remember(id) {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    this.seenOrder.push(id);
    if (this.seenOrder.length > 500) this.seen.delete(this.seenOrder.shift());
    return true;
  }

  /** Moderação: bloqueados somem do chat (opcional) e não geram alerta nem pontos; palavras proibidas viram ***. */
  moderate(e, mod) {
    const blocked = e.user && mod.blockedUsers.includes(lower(e.user.name));
    if (blocked) {
      if (e.kind === 'chat' && mod.hideBlockedChat) return null;
      e.blocked = true;
      e.noAlert = true;
    }
    if (e.text) e.text = censor(e.text, mod.bannedWords);
    if (e.kind === 'chat' && mod.censorChat) {
      e.parts = (e.parts || []).map((p) => (p.t === 'text' ? { ...p, v: censor(p.v, mod.bannedWords) } : p));
    }
    return e;
  }

  async publish(events) {
    const fresh = events.filter((e) => e && e.id && this.remember(e.id));
    if (!fresh.length) return 0;
    const cfg = await this.getConfig();

    // avisos de live (stream.online/offline) não vão para a tela
    const liveEv = fresh.filter((e) => e.kind === 'live');
    for (const e of liveEv) await this.setLive({ twitch: Boolean(e.on) });

    const out = [];
    for (const raw of fresh) {
      if (raw.kind === 'live') continue;
      const e = this.moderate({ ...raw }, cfg.moderation);
      if (e) out.push(e);
    }
    if (!out.length) return 0;
    // 0.8.0: palavras que são emotes de 7TV/BTTV/FFZ viram imagem
    await this.emotes.annotate(out).catch(() => {});

    // 0.5.9: as mensagens do chat vão para a tela na hora; pontos, comandos, sorteio e respostas do bot vêm depois
    const shownNow = new Set();
    for (const e of out) {
      if (e.kind !== 'chat') continue;
      this.chat.push(e);
      if (this.chat.length > CHAT_HISTORY) this.chat.shift();
      this.broadcast({ t: 'event', e });
      shownNow.add(e);
    }

    // pontos e comandos (eventos reais e do simulador; o botão "Testar" não mexe em pontos nem metas)
    const real = out.filter((e) => !e.test);
    const extra = [];
    const pointsCmd = new Set();
    // simulador: a resposta do bot volta para o painel em vez de ir para o chat
    const say = (e, text, yt) => {
      if (!e.sim) return this.reply(e.platform, text, yt);
      if (this.simReplies && text) this.simReplies.push(text);
      return false;
    };
    if (real.length && cfg.points.enabled) {
      await this.points.load();
      let gave = false;
      for (const e of real) {
        if (e.blocked || e.kind === 'deleted') continue;
        if (this.points.onEvent(e, cfg.points) > 0) gave = true;
        if (e.kind === 'chat') {
          // 0.10.7: regra de conflito: o comando da aba TTS (ligada) tem prioridade sobre os comandos da loja
          const r = this.points.command(e, cfg.points, cfg.moderation.blockedUsers, cfg.tts && cfg.tts.enabled ? [cfg.tts.command] : []);
          if (r) pointsCmd.add(e.id);
          if (r && r.shop) {
            const s = await this.shop.redeem(e, r.shop);
            r.reply = s.reply;
            if (s.redeem) extra.push(s.redeem);
          }
          if (r && r.reply) await say(e, r.reply, null);
          if (r) gave = true;
        }
      }
      if (gave) {
        await this.ensureTick();
        this.pushTop();
      }
    }
    if (real.length) await this.applyGoals(real);

    // sorteio: palavra-chave e comandos do minigame (só chat de verdade, sem bloqueados)
    // 0.7.0: comandos personalizados e prontos (depois dos de pontos) e contagem para os temporizadores
    // 0.8.0: voto da enquete (!votar N) antes dos comandos
    for (const e of real) {
      if (e.kind !== 'chat' || e.blocked || e.old) continue;
      this.commands.countLine();
      // 0.10.0: !tts (aba TTS) antes da enquete e dos comandos
      const tts = pointsCmd.has(e.id) ? null : await this.tts.handle(e, cfg).catch((err) => { console.error('OVL_TTS', err && err.message); return null; });
      if (tts) {
        pointsCmd.add(e.id);
        if (tts.event) {
          extra.push(tts.event);
          await this.ensureTick();
          this.pushTop();
        }
        if (tts.reply) await say(e, tts.reply, cfg.commands.replyYouTube);
      }
      if (!pointsCmd.has(e.id) && !(await this.polls.onChat(e))) {
        const r = await this.commands.handle(e, cfg).catch((err) => { console.error('OVL_CMD', err && err.message); return null; });
        if (r && r.reply) await say(e, r.reply, cfg.commands.replyYouTube);
      }
      await this.gw.onChat(e, cfg);
    }
    if (real.some((e) => e.kind === 'chat')) await this.commands.ensureTimers();
    await this.stats.onEvents([...real, ...extra]);

    const all = [...out, ...extra];
    const others = [];
    for (const e of all) {
      if (shownNow.has(e)) continue;
      if (e.kind === 'chat') {
        this.chat.push(e);
        if (this.chat.length > CHAT_HISTORY) this.chat.shift();
      } else if (e.kind !== 'deleted') {
        others.push(e);
      }
    }
    if (others.length) {
      const saved = ((await this.ctx.storage.get('events')) || []).concat(others).slice(-EVENT_HISTORY);
      await this.ctx.storage.put('events', saved);
    }
    for (const e of all) if (!shownNow.has(e)) this.broadcast({ t: 'event', e });
    return all.length;
  }

  /** Eventos criados pelo próprio servidor (ex.: resgate aprovado na fila): histórico, labels e tela. */
  async publishExtra(list) {
    if (!list.length) return;
    const saved = ((await this.ctx.storage.get('events')) || []).concat(list).slice(-EVENT_HISTORY);
    await this.ctx.storage.put('events', saved);
    await this.stats.onEvents(list);
    for (const e of list) this.broadcast({ t: 'event', e });
  }

  /** 0.8.0: simulador (painel). Devolve o evento e o que o bot teria respondido no chat. */
  async simulate(body) {
    const type = String(body.type || '');
    const platform = body.platform === 'youtube' ? 'youtube' : body.platform === 'twitch' ? 'twitch' : '';
    const base = { platform: platform || 'twitch', name: body.name, value: body.value, text: body.text, badge: body.badge };
    if (type === 'viewers') {
      const tw = Number.isFinite(Number(body.twitch)) ? Number(body.twitch) : 20 + Math.floor(Math.random() * 300);
      const yt = Number.isFinite(Number(body.youtube)) ? Number(body.youtube) : 10 + Math.floor(Math.random() * 200);
      await this.stats.simulateViewers(tw, yt);
      return { ok: true };
    }
    if (type === 'points') {
      const e = simEvent({ ...base, type: 'chat' }, this.now());
      await this.points.load();
      const r = this.points.touchEvent(e);
      this.points.add(r.k, Math.min(1e6, Math.max(1, Math.round(Number(body.value) || 1000))));
      await this.points.save();
      await this.ensureTick();
      await this.pushTop(true);
      return { ok: true, pts: this.points.resolve(r.k).pts, name: r.n };
    }
    if (type === 'clear') {
      await this.points.load();
      const n = await this.points.removeSim();
      await this.shop.removeSim();
      await this.pushTop(true);
      await this.shop.push();
      return { ok: true, removed: n };
    }
    if (!SIM_TYPES.includes(type)) return { ok: false, error: 'bad_type' };
    let keyword = '';
    if (type === 'entry') {
      await this.gw.load();
      keyword = this.gw.gw && this.gw.gw.status === 'open' ? this.gw.gw.opts.keyword : '';
      if (!keyword) return { ok: false, error: 'no_giveaway' };
    }
    const e = simEvent({ ...base, platform, type, keyword, real: body.real !== false }, this.now());
    this.simReplies = [];
    try {
      await this.publish([e]);
      return { ok: true, event: e, replies: this.simReplies };
    } finally {
      this.simReplies = null;
    }
  }

  async history() {
    const events = (await this.ctx.storage.get('events')) || [];
    return [...events, ...this.chat].sort((a, b) => a.at - b.at);
  }

  // -------------------------------------------------------------- fila de alertas (o OBS toca; aqui só o comando)
  async alertControl(action) {
    const st = (await this.ctx.storage.get('alertctl')) || { paused: false };
    if (action === 'pause') st.paused = true;
    if (action === 'resume') st.paused = false;
    await this.ctx.storage.put('alertctl', st);
    this.broadcast({ t: 'alertctl', paused: st.paused, skip: action === 'skip' ? this.now() : 0 });
    await this.pushStatus();
    return { ok: true, paused: st.paused };
  }

  // -------------------------------------------------------------- WebSocket
  async connect(attach) {
    const Pair = this.deps.WebSocketPair || globalThis.WebSocketPair;
    const pair = new Pair();
    const [client, server] = Object.values(pair);
    const tags = [attach.role];
    if (attach.overlayId) tags.push(`ov:${attach.overlayId}`);
    this.ctx.acceptWebSocket(server, tags);
    server.serializeAttachment(attach);
    this.send(server, { t: 'hello', role: attach.role });
    this.send(server, { t: 'config', config: await this.publicConfig() });
    this.send(server, { t: 'goals', goals: await this.goalsView() });
    this.send(server, { t: 'top', top: await this.topList() });
    this.send(server, { t: 'alertctl', paused: Boolean(((await this.ctx.storage.get('alertctl')) || {}).paused), skip: 0 });
    this.send(server, { t: 'history', events: await this.history() });
    if (attach.role === 'dash') this.send(server, { t: 'status', status: await this.status() });
    await this.gw.onConnect(server);
    // 0.8.0: labels, contador de espectadores, enquete e (painel) loja
    await this.stats.sendTo(server);
    await this.polls.sendTo(server);
    if (attach.role === 'dash') this.send(server, { t: 'shop', shop: await this.shop.view() });
    await this.stats.ensureViewers();
    const yt = await this.ytState();
    if (yt.running) {
      const tasks = (await this.ctx.storage.get('tasks')) || {};
      if (!tasks.yt) await this.schedule('yt', this.now() + 1000);
    } else {
      await this.ensureYtWatch(); // 0.10.7
    }
    const make = this.deps.makeResponse || ((ws) => new Response(null, { status: 101, webSocket: ws }));
    return make(client);
  }

  async revoke(overlayId, keyVersion) {
    for (const ws of this.sockets(`ov:${overlayId}`)) {
      const a = ws.deserializeAttachment() || {};
      if (keyVersion == null || (a.keyVersion || 0) < keyVersion) {
        this.send(ws, { t: 'revoked' });
        try { ws.close(4001, 'revoked'); } catch (e) { /* ignora */ }
      }
    }
  }

  // -------------------------------------------------------------- YouTube
  /** 0.10.7: liga a procura automática da live (se não foi desligada à mão e ainda não está marcada). */
  async ensureYtWatch(delay = 3000) {
    const auto = (await this.ctx.storage.get('ytAuto')) || {};
    if (auto.off) return;
    const tasks = (await this.ctx.storage.get('tasks')) || {};
    if (!tasks.ytWatch && !tasks.yt) await this.schedule('ytWatch', this.now() + delay);
  }

  /** 0.10.7: procura a live ativa do canal vinculado; achou = começa a ler o chat. Só com alguém conectado. */
  async ytWatch() {
    if (!this.sockets().length) return; // ninguém olhando: para (volta quando o painel ou o OBS abrir)
    if (((await this.ctx.storage.get('ytAuto')) || {}).off) return;
    if ((await this.ytState()).running) return;
    const uid = await this.uid();
    if (!uid) return;
    const r = await this.ytStart(uid, { auto: true });
    if (r.ok) return;
    const slow = ['not_linked', 'reauth_needed', 'forbidden', 'quota_budget', 'quota', 'no_channel'].includes(r.error);
    await this.schedule('ytWatch', this.now() + (slow ? YT_WATCH_SLOW_MS : YT_WATCH_MS));
  }

  async ytStart(uid, opts = {}) {
    await this.rememberUid(uid);
    if (!opts.auto) await this.ctx.storage.put('ytAuto', { off: false }); // 0.10.7: ligou à mão = automático de volta
    const usage = await this.usage();
    if (usage.units + COST.findLive > this.deps.budget) return { ok: false, error: 'quota_budget' };
    let token;
    try {
      token = await this.deps.youtubeToken(uid);
    } catch (e) {
      if (opts.auto) await this.ctx.storage.put('yt', { ...(await this.ytState()), running: false, reason: e.code || 'reauth_needed' });
      return { ok: false, error: e.code || 'reauth_needed' };
    }
    let live;
    try {
      live = await findLiveChat(this.deps.fetchFn, token);
      await this.addUsage(COST.findLive);
    } catch (e) {
      return { ok: false, error: e instanceof YouTubeError ? e.code : 'youtube_error' };
    }
    if (!live) {
      await this.ctx.storage.put('yt', { running: false, reason: 'no_live' });
      await this.pushStatus();
      return { ok: false, error: 'no_live' };
    }
    await this.ctx.storage.put('yt', { running: true, liveChatId: live.liveChatId, title: live.title, startedAt: live.startedAt || this.now(), videoId: live.videoId || '', pageToken: '', first: true, errors: 0, lastViewerAt: this.now() });
    await this.unschedule('ytWatch');
    await this.schedule('yt', this.now() + 500);
    await this.ensureTick();
    await this.commands.ensureTimers();
    await this.stats.ensureViewers();
    await this.pushStatus();
    return { ok: true, title: live.title };
  }

  async ytStop(reason = 'stopped') {
    const yt = await this.ytState();
    await this.ctx.storage.put('yt', { running: false, reason, title: yt.title || '' });
    await this.unschedule('yt');
    // 0.10.7: parou à mão = não procura sozinho até ligar de novo; live acabou ou erro = volta a procurar
    if (reason === 'stopped') {
      await this.ctx.storage.put('ytAuto', { off: true });
      await this.unschedule('ytWatch');
    } else {
      await this.ensureYtWatch(reason === 'chat_ended' ? YT_WATCH_MS : 5000);
    }
    await this.pushStatus();
  }

  async ytPoll() {
    const yt = await this.ytState();
    if (!yt.running) return;
    const now = this.now();
    if (this.sockets().length > 0) yt.lastViewerAt = now;
    if (now - (yt.lastViewerAt || 0) > IDLE_STOP_MS) return this.ytStop('idle');
    const usage = await this.usage();
    if (usage.units + COST.poll > this.deps.budget) return this.ytStop('quota_budget');

    const uid = await this.uid();
    try {
      const token = await this.deps.youtubeToken(uid);
      const page = await listMessages(this.deps.fetchFn, token, yt.liveChatId, yt.pageToken);
      const used = await this.addUsage(COST.poll);
      let events = page.items.map((i) => fromYouTube(i, now)).filter(Boolean);
      // primeira leitura traz mensagens antigas: mostra o chat, mas não repete Super Chats/membros velhos
      if (yt.first) events = events.filter((e) => e.kind === 'chat').map((e) => ({ ...e, old: true }));
      await this.ctx.storage.put('yt', { ...yt, pageToken: page.nextPageToken, first: false, errors: 0 });
      await this.publishYouTube(events);
      const delay = nextDelay({ pollingIntervalMillis: page.pollingIntervalMillis, count: page.items.length, used: used.units, budget: this.deps.budget });
      await this.schedule('yt', now + delay);
      if (used.units % 100 < COST.poll) await this.pushStatus();
    } catch (e) {
      const code = e && e.code;
      if (['chat_ended', 'quota', 'reauth_needed', 'forbidden', 'chat_disabled', 'not_linked'].includes(code)) return this.ytStop(code);
      const errors = (yt.errors || 0) + 1;
      if (errors >= 4) return this.ytStop('youtube_error');
      await this.ctx.storage.put('yt', { ...yt, errors });
      await this.schedule('yt', now + RETRY_MS);
    }
  }

  /** Mensagens antigas da primeira leitura não dão pontos nem disparam comandos. */
  async publishYouTube(events) {
    const old = events.filter((e) => e.old);
    const fresh = events.filter((e) => !e.old);
    if (old.length) {
      const save = this.config;
      const cfg = await this.getConfig();
      this.config = { ...cfg, points: { ...cfg.points, enabled: false } };
      try { await this.publish(old); } finally { this.config = save || cfg; }
    }
    if (fresh.length) await this.publish(fresh);
  }

  /** Envia mensagem ao chat da live em andamento (50 unidades). */
  async ytSend(text) {
    const yt = await this.ytState();
    if (!yt.running || !yt.liveChatId) return { ok: false, error: 'youtube_not_running' };
    const usage = await this.usage();
    if (usage.units + COST.send > this.deps.budget) return { ok: false, error: 'quota_budget' };
    try {
      const uid = await this.uid();
      const token = await this.deps.youtubeToken(uid);
      await sendMessage(this.deps.fetchFn, token, yt.liveChatId, text);
      await this.addUsage(COST.send);
      await this.pushStatus();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.code) || 'youtube_error' };
    }
  }

  // -------------------------------------------------------------- rotas internas
  async fetch(request) {
    const url = new URL(request.url);
    await this.rememberUid(request.headers.get('X-Ovl-Uid'));
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected_websocket' }, 426);
      const attach = JSON.parse(request.headers.get('X-Ovl-Attach') || '{}');
      return this.connect(attach);
    }
    // Fase 6: arquivos (corpo em bytes, não JSON)
    if (url.pathname === '/media/put' && request.method === 'POST') {
      return json(await this.media.put(new Uint8Array(await request.arrayBuffer()), url.searchParams.get('name') || ''));
    }
    if (url.pathname === '/media/get') {
      const f = await this.media.get(String(url.searchParams.get('id') || ''));
      if (!f) return json({ ok: false, error: 'not_found' }, 404);
      return new Response(f.bytes, { headers: { 'Content-Type': f.file.type, 'Content-Length': String(f.file.size) } });
    }
    const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
    switch (url.pathname) {
      case '/media/list': return json({ ok: true, ...(await this.media.list()) });
      case '/media/delete': return json(await this.media.remove(String(body.id || '')));
      case '/event': return json({ ok: true, sent: await this.publish(Array.isArray(body.events) ? body.events : []) });
      case '/overlay':
        this.broadcast({ t: 'overlay', overlay: body.overlay }, `ov:${body.overlay && body.overlay.id}`);
        return json({ ok: true });
      case '/revoke':
        await this.revoke(body.overlayId, body.keyVersion ?? null);
        return json({ ok: true });
      case '/config':
        await this.setConfig(body.config || {});
        return json({ ok: true });
      case '/alertctl': return json(await this.alertControl(String(body.action || '')));
      case '/goal': return json(await this.adjustGoal(body));
      case '/goals': return json({ ok: true, goals: await this.goalsView() });
      case '/live': return json({ ok: true, live: await this.setLive({ manual: Boolean(body.manual) }) });
      case '/points/top': {
        await this.points.load();
        const q = lower(url.searchParams.get('q'));
        const limit = Math.min(500, Number(url.searchParams.get('limit')) || 100);
        const pc = await this.getConfig();
        const blocked = pc.moderation.blockedUsers;
        const all = this.points.ranking(blocked, pc.points);
        const rows = all
          .map((r, i) => ({ rank: i + 1, k: r.k, n: r.n, p: r.p, pts: Math.floor(r.pts), earned: Math.floor(r.earned), links: (r.links || []).map((k) => ({ k, n: (this.points.get(k) || {}).n || '?' })) }))
          .filter((r) => !q || lower(r.n).includes(q) || r.links.some((l) => lower(l.n).includes(q)))
          .slice(0, limit);
        return json({ ok: true, total: all.length, rows });
      }
      // 0.11.1: aba Ranking
      case '/points/ranking': {
        await this.points.load();
        const pc = await this.getConfig();
        const sp = url.searchParams;
        const pick = (v, list, def) => (list.includes(v) ? v : def);
        return json({ ok: true, ...this.points.rankingBy({
          metric: pick(sp.get('metric'), ['points', 'messages', 'watch', 'subs', 'bits', 'superchat'], 'points'),
          period: pick(sp.get('period'), ['day', 'week', 'month', 'all'], 'all'),
          platform: pick(sp.get('platform'), ['all', 'twitch', 'youtube'], 'all'),
          blocked: pc.moderation.blockedUsers,
          cfg: pc.points,
          limit: Math.min(200, Math.max(1, Number(sp.get('limit')) || 50)),
        }) });
      }
      case '/points/adjust': {
        await this.points.load();
        const r = this.points.resolve(String(body.key || ''));
        if (!r) return json({ ok: false, error: 'not_found' }, 404);
        if (Number.isFinite(Number(body.set))) { r.pts = Math.max(0, Math.floor(Number(body.set))); this.points.mark(r); } else this.points.add(r.k, Math.floor(Number(body.delta) || 0));
        await this.points.save();
        await this.ensureTick();
        await this.pushTop(true);
        return json({ ok: true, pts: r.pts });
      }
      case '/points/merge': {
        await this.points.load();
        const ok = this.points.merge(String(body.a || ''), String(body.b || ''));
        await this.points.save();
        await this.ensureTick();
        await this.pushTop(true);
        return json({ ok }, ok ? 200 : 400);
      }
      case '/points/unmerge': {
        await this.points.load();
        const ok = this.points.unmerge(String(body.key || ''));
        await this.points.save();
        await this.ensureTick();
        await this.pushTop(true);
        return json({ ok }, ok ? 200 : 400);
      }
      // ---- Fase 4: sorteio e minigames
      case '/gw': return json(await this.gw.view());
      case '/gw/open': return json(await this.gw.open(body.opts || {}));
      case '/gw/close': return json(await this.gw.close());
      case '/gw/draw': return json(await this.gw.draw());
      case '/gw/cancel': return json(await this.gw.cancel(Boolean(body.onlyGame)));
      case '/gw/reset': return json(await this.gw.reset());
      case '/gw/bots': return json(await this.gw.addBots(body.n));
      case '/gw/remove': return json(await this.gw.remove(String(body.k || '')));
      case '/gw/test-game': return json(await this.gw.testGame(String(body.mode || ''), body.bots, String(body.bonus || 'normal'), String(body.win || 'survivor'), Number(body.time) || 0));
      case '/gw/test-input': return json(await this.gw.testInput());
      case '/gw/confirm-test': return json(await this.gw.confirmTest()); // 0.10.4
      // ---- 0.7.0: aba Comandos (testar sem mandar no chat)
      case '/cmd/test': return json(await this.testCommand(body));
      // ---- 0.8.0: simulador, labels, enquete e loja
      case '/sim': return json(await this.simulate(body));
      case '/stats': return json({ ok: true, stats: await this.stats.view() });
      case '/stats/reset': return json(await this.stats.reset(['session', 'last', 'top', 'all'].includes(body.what) ? body.what : 'session'));
      case '/poll': {
        await this.polls.load();
        return json({ ok: true, poll: this.polls.publicView(), history: await this.polls.history() });
      }
      case '/poll/start': return json(await this.polls.start(body.poll || {}));
      case '/poll/end': return json(await this.polls.end());
      case '/poll/clear': return json(await this.polls.clear());
      case '/shop': return json({ ok: true, shop: await this.shop.view() });
      case '/shop/public': {
        const pts = (await this.getConfig()).points;
        // 0.10.1: visual da vitrine (só os campos de aparência; null = cores do site)
        const look = pts.vitCustom ? Object.fromEntries(VIT_LOOK_KEYS.map((k) => [k, pts[k]])) : null;
        return json({ ok: true, items: await this.shop.publicItems(), unit: pts.name, look });
      }
      case '/shop/decide': return json(await this.shop.decide(String(body.id || ''), body.approve === true));
      case '/shop/restock': return json(await this.shop.restock(String(body.itemId || '')));
      case '/shop/clear-log': return json(await this.shop.clearLog());
      case '/gw/history': {
        const item = await this.gw.historyItem(String(url.searchParams.get('id') || ''));
        return json(item ? { ok: true, item } : { ok: false, error: 'not_found' }, item ? 200 : 404);
      }
      case '/yt/start': return json(await this.ytStart(body.uid));
      case '/yt/send': return json(await this.ytSend(String(body.text || '').slice(0, 200)));
      case '/yt/stop':
        await this.ytStop('stopped');
        return json({ ok: true });
      case '/status': return json({ ok: true, status: await this.status() });
      case '/clear':
        for (const ws of this.sockets()) {
          this.send(ws, { t: 'revoked' });
          try { ws.close(4001, 'deleted'); } catch (e) { /* ignora */ }
        }
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.chat = [];
        this.config = null;
        await this.points.clearAll();
        this.points.v = null;
        this.gw = new Giveaways(this);
        this.commands = new Commands(this);
        this.makeExtras();
        return json({ ok: true });
      default: return json({ error: 'not_found' }, 404);
    }
  }

  /** Painel: o que o bot responderia (como dono do canal), sem mandar nada. */
  async testCommand(body) {
    const text = String(body.text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
    const platform = body.platform === 'youtube' ? 'youtube' : 'twitch';
    const level = ['all', 'sub', 'mod'].indexOf(body.as);
    const badges = [[], ['subscriber', 'member'], ['broadcaster']][level < 0 ? 2 : level];
    const e = { id: 'panel-test', at: this.now(), platform, kind: 'chat', user: { id: 'panel', name: String(body.name || 'Teste').slice(0, 40), badges }, parts: [{ t: 'text', v: text }] };
    const cfg = await this.getConfig();
    const r = await this.commands.handle(e, cfg, { dry: true });
    if (!r) return { ok: true, found: false, reply: '' };
    return { ok: true, found: true, denied: Boolean(r.denied), reply: r.reply || '' };
  }

  async webSocketMessage(ws, message) {
    if (message === 'ping' || message === '{"t":"ping"}') this.send(ws, { t: 'pong' });
  }

  async webSocketClose(ws, code) {
    try { ws.close(code, 'bye'); } catch (e) { /* ignora */ }
  }
}

export { viewerKey };
