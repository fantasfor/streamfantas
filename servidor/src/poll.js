/**
 * 0.8.0: enquete pelo chat (Twitch e YouTube juntos).
 *
 * storage "poll": { id, question, options: [texto], counts: [n], votes: { chave: índice }, status: open|closed,
 *   platforms, startedAt, endsAt (0 = até fechar), announce, sim }
 * storage "pollHistory": as 10 últimas (pergunta, opções, votos, vencedora).
 *
 * Voto: "!votar 2" ou "!vote 2" (também "!votar opção"). Uma pessoa = um voto; votar de novo troca o voto.
 * Contas unidas (!unir) contam como uma pessoa só. Mensagem para o OBS: { t: 'poll', poll } (no máximo 2 por segundo).
 */
import { viewerKey, messageText } from './points.js';
import { randomToken } from './crypto.js';

export const POLL_LIMITS = { minOptions: 2, maxOptions: 6, question: 120, option: 60, minSecs: 10, maxSecs: 3600 };
const PUSH_MS = 500;
const HISTORY = 10;
const VOTE_WORDS = new Set(['!votar', '!vote', '!voto']);

const clean = (s, n) => String(s || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lower = (s) => String(s || '').toLowerCase();

/** Pedido do painel -> enquete limpa (ou erro). */
export function cleanPollInput(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const question = clean(src.question, POLL_LIMITS.question);
  const options = (Array.isArray(src.options) ? src.options : []).map((o) => clean(o, POLL_LIMITS.option)).filter(Boolean).slice(0, POLL_LIMITS.maxOptions);
  if (!question) return { error: 'poll_question' };
  if (options.length < POLL_LIMITS.minOptions) return { error: 'poll_options' };
  const secs = Math.round(Number(src.duration) || 0);
  const duration = secs <= 0 ? 0 : Math.min(POLL_LIMITS.maxSecs, Math.max(POLL_LIMITS.minSecs, secs));
  const platforms = ['both', 'twitch', 'youtube'].includes(src.platforms) ? src.platforms : 'both';
  return { question, options, duration, platforms, announce: src.announce !== false };
}

export class Polls {
  constructor(core) {
    this.core = core;
    this.p = undefined;
    this.pushTimer = null;
    this.lastPush = 0;
  }

  async load() {
    if (this.p === undefined) this.p = (await this.core.ctx.storage.get('poll')) || null;
    return this.p;
  }

  async save() {
    if (this.p) await this.core.ctx.storage.put('poll', this.p);
    else await this.core.ctx.storage.delete('poll');
  }

  /** O que o OBS e o painel veem (sem quem votou em quê). */
  publicView() {
    const p = this.p;
    if (!p) return null;
    const total = p.counts.reduce((a, b) => a + b, 0);
    const max = Math.max(0, ...p.counts);
    return {
      id: p.id, question: p.question, status: p.status, startedAt: p.startedAt, endsAt: p.endsAt, closedAt: p.closedAt || 0, platforms: p.platforms,
      total,
      options: p.options.map((t, i) => ({ t, v: p.counts[i], pct: total ? Math.round((p.counts[i] / total) * 1000) / 10 : 0, win: p.status === 'closed' && total > 0 && p.counts[i] === max })),
    };
  }

  schedulePush() {
    if (this.pushTimer) return;
    const wait = Math.max(0, PUSH_MS - (this.core.now() - this.lastPush));
    if (!wait || typeof setTimeout !== 'function') { this.push(); return; }
    this.pushTimer = setTimeout(() => { this.pushTimer = null; this.push(); }, wait);
  }

  push() {
    this.lastPush = this.core.now();
    this.core.broadcast({ t: 'poll', poll: this.publicView() });
  }

  async sendTo(ws) {
    await this.load();
    this.core.send(ws, { t: 'poll', poll: this.publicView() });
  }

  async announce(text) {
    const p = this.p;
    if (!p || !text) return;
    const cfg = await this.core.getConfig();
    if (p.platforms !== 'youtube') await this.core.reply('twitch', text, false);
    if (p.platforms !== 'twitch' && cfg.commands.replyYouTube) await this.core.reply('youtube', text, true);
  }

  async start(raw) {
    await this.load();
    if (this.p && this.p.status === 'open') return { ok: false, error: 'poll_running' };
    const input = cleanPollInput(raw);
    if (input.error) return { ok: false, error: input.error };
    const now = this.core.now();
    this.p = {
      id: randomToken(6), question: input.question, options: input.options, counts: input.options.map(() => 0), votes: {},
      status: 'open', platforms: input.platforms, startedAt: now, endsAt: input.duration ? now + input.duration * 1000 : 0, announce: input.announce,
    };
    await this.save();
    if (this.p.endsAt) await this.core.schedule('pollEnd', this.p.endsAt);
    this.push();
    if (input.announce) {
      const opts = input.options.map((o, i) => `${i + 1}) ${o}`).join(' · ');
      await this.announce(`Enquete: ${input.question} ${opts} — vote com !votar número${input.duration ? ` (${input.duration >= 60 ? `${Math.round(input.duration / 60)} min` : `${input.duration} s`})` : ''}`);
    }
    return { ok: true, poll: this.publicView() };
  }

  async end() {
    await this.load();
    if (!this.p || this.p.status !== 'open') return { ok: false, error: 'poll_not_running' };
    this.p.status = 'closed';
    this.p.closedAt = this.core.now();
    await this.core.unschedule('pollEnd');
    const view = this.publicView();
    const hist = ((await this.core.ctx.storage.get('pollHistory')) || []);
    hist.unshift({ id: this.p.id, at: this.p.closedAt, question: this.p.question, options: view.options.map((o) => ({ t: o.t, v: o.v })), total: view.total });
    await this.core.ctx.storage.put('pollHistory', hist.slice(0, HISTORY));
    delete this.p.votes; // não guarda quem votou depois de fechar
    await this.save();
    this.push();
    if (this.p.announce) {
      const wins = view.options.filter((o) => o.win);
      const text = !view.total
        ? `Enquete encerrada: ${view.question} — ninguém votou.`
        : `Resultado: ${view.question} ${wins.length > 1 ? 'Empate' : 'Venceu'}: ${wins.map((w) => `${w.t} (${w.pct}%)`).join(' e ')} — ${view.total} voto(s).`;
      await this.announce(text);
    }
    return { ok: true, poll: view };
  }

  /** Apaga da tela (a enquete aberta é cancelada sem resultado). */
  async clear() {
    await this.load();
    if (this.p && this.p.status === 'open') await this.core.unschedule('pollEnd');
    this.p = null;
    await this.save();
    this.push();
    return { ok: true };
  }

  async history() {
    return (await this.core.ctx.storage.get('pollHistory')) || [];
  }

  /** Voto pelo chat. Devolve true se contou. */
  async onChat(e) {
    const text = messageText(e);
    if (!text.startsWith('!')) return false;
    const [cmd, ...rest] = text.split(/\s+/);
    if (!VOTE_WORDS.has(lower(cmd))) return false;
    await this.load();
    const p = this.p;
    if (!p || p.status !== 'open') return false;
    if (p.endsAt && this.core.now() > p.endsAt) return false;
    if (p.platforms !== 'both' && p.platforms !== e.platform) return false;
    const arg = rest.join(' ').trim();
    const idx = /^\d+$/.test(arg) ? Number(arg) - 1 : p.options.findIndex((o) => arg && lower(o).startsWith(lower(arg)));
    if (!(idx >= 0 && idx < p.options.length)) return false;
    let k = viewerKey(e);
    if (!k) return false;
    await this.core.points.load();
    const owner = this.core.points.resolve(k);
    if (owner) k = owner.k;
    const prev = p.votes[k];
    if (prev === idx) return true;
    if (prev !== undefined) p.counts[prev] = Math.max(0, p.counts[prev] - 1);
    p.votes[k] = idx;
    p.counts[idx] += 1;
    await this.save();
    this.schedulePush();
    return true;
  }
}
