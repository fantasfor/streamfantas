/**
 * 0.8.0: loja de pontos (resgates pelo chat com !resgatar).
 *
 * Os itens ficam nas configurações (points.store: nome, preço, imagem, estoque, limite por pessoa, esperas,
 * fila de aprovação, texto obrigatório, som/alerta/mensagem). Aqui fica o que muda com o uso:
 *   storage "shop": { sold: { item: n }, per: { item: { chave: n } }, last: { item: hora }, ulast: { item: { chave: hora } } }
 *   storage "redemptions": os 100 últimos resgates { id, at, itemId, item, k, n, p, cost, text, status }
 *     status: pending (na fila) | done (automático) | approved | refused (pontos devolvidos)
 * Mensagem para o painel: { t: 'shop', shop } (estoque e fila).
 */
import { randomToken } from './crypto.js';

const MAX_LOG = 100;
const fmt = (n) => Math.floor(n).toLocaleString('pt-BR');

export class Shop {
  constructor(core) {
    this.core = core;
    this.st = null;
    this.log = null;
  }

  async load() {
    if (!this.st) {
      const s = (await this.core.ctx.storage.get('shop')) || {};
      this.st = { sold: s.sold || {}, per: s.per || {}, last: s.last || {}, ulast: s.ulast || {} };
    }
    if (!this.log) this.log = (await this.core.ctx.storage.get('redemptions')) || [];
  }

  async save() {
    await this.core.ctx.storage.put('shop', this.st);
    await this.core.ctx.storage.put('redemptions', this.log.slice(0, MAX_LOG));
  }

  left(item) {
    return item.stock > 0 ? Math.max(0, item.stock - (this.st.sold[item.id] || 0)) : null;
  }

  /** Estoque e fila para o painel. */
  async view() {
    await this.load();
    const cfg = await this.core.getConfig();
    return {
      items: cfg.points.store.map((i) => ({ id: i.id, sold: this.st.sold[i.id] || 0, left: this.left(i) })),
      queue: this.log.filter((r) => r.status === 'pending'),
      recent: this.log.filter((r) => r.status !== 'pending').slice(0, 30),
    };
  }

  async push() {
    this.core.broadcast({ t: 'shop', shop: await this.view() }, 'dash');
  }

  /** Vitrine pública: o que os espectadores podem ver. */
  async publicItems() {
    await this.load();
    const cfg = await this.core.getConfig();
    return cfg.points.store.filter((i) => i.enabled).map((i, n) => ({
      n: n + 1, name: i.name, description: i.description, image: i.image, cost: i.cost, command: i.command, action: i.action,
      left: this.left(i), perUser: i.perUser, cooldown: i.cooldown, approval: i.approval, needText: i.needText,
    }));
  }

  redeemEvent(r, item, platform, user, tts = null) {
    const text = (item.text || '').replace(/\{nome\}/g, r.n).replace(/\{texto\}/g, r.text || '');
    // 0.10.0: item "TTS": o OBS fala o texto de quem comprou (na voz do item ou na voz padrão da aba TTS)
    if (item.action === 'tts') {
      return {
        id: `tts-${r.id}`, at: this.core.now(), platform, kind: 'tts', user, item: item.name, text: r.text || '',
        voice: item.voice && item.voice !== 'default' ? item.voice : ((tts && tts.voice) || ''), ...(r.sim ? { sim: true } : {}),
        rate: Number(item.rate) || 100, // 0.10.4: velocidade da fala do item
        effect: item.effect && item.effect !== 'default' ? item.effect : ((tts && tts.effect) || 'none'), // 0.10.4
      };
    }
    return {
      id: `redeem-${r.id}`, at: this.core.now(), platform, kind: 'redeem', user,
      item: item.name, mode: item.action, sound: item.sound, image: item.image, text: text || r.text || '',
      ...(r.sim ? { sim: true } : {}),
    };
  }

  /**
   * Pedido do chat (já validado em points.js: item existe e está ligado).
   * Devolve { reply, redeem? } — redeem = evento do alerta (quando não precisa de aprovação).
   */
  async redeem(e, req) {
    await this.load();
    const { item, k, name } = req;
    const points = this.core.points;
    const me = points.resolve(k);
    const now = this.core.now();
    const cfg = (await this.core.getConfig()).points;
    const unit = cfg.name;
    const left = this.left(item);
    if (left === 0) return { reply: `@${name} "${item.name}" esgotou.` };
    const per = (this.st.per[item.id] || {})[me.k] || 0;
    if (item.perUser > 0 && per >= item.perUser) return { reply: `@${name} você já resgatou "${item.name}" ${item.perUser === 1 ? 'uma vez' : `${item.perUser} vezes`} (o máximo).` };
    const last = this.st.last[item.id] || 0;
    if (now - last < item.cooldown * 1000) return { reply: `@${name} "${item.name}" foi usado agora há pouco. Tente em ${Math.ceil((item.cooldown * 1000 - (now - last)) / 1000)} s.` };
    const ulast = (this.st.ulast[item.id] || {})[me.k] || 0;
    if (item.userCooldown > 0 && now - ulast < item.userCooldown * 1000) {
      const s = Math.ceil((item.userCooldown * 1000 - (now - ulast)) / 1000);
      return { reply: `@${name} você poderá resgatar "${item.name}" de novo em ${s >= 120 ? `${Math.ceil(s / 60)} min` : `${s} s`}.` };
    }
    const text = String(req.text || '').replace(/[\r\n]+/g, ' ').trim();
    if (item.needText && !text) return { reply: `@${name} escreva junto o que você quer: ${req.cmd || `!resgatar ${req.n || 'número'}`} seu texto` };
    if (me.pts < item.cost) return { reply: `@${name} faltam ${fmt(item.cost - me.pts)} ${unit} para "${item.name}".` };
    // 0.10.0: minigame só abre se não tiver sorteio nem jogo rodando (confere antes de cobrar)
    if (item.action === 'game' && !(await this.core.gw.isFree())) return { reply: `@${name} já tem um sorteio ou minigame rolando. Tente depois.` };

    me.pts -= item.cost;
    points.mark(me);
    this.st.sold[item.id] = (this.st.sold[item.id] || 0) + 1;
    this.st.per[item.id] = { ...(this.st.per[item.id] || {}), [me.k]: per + 1 };
    this.st.last[item.id] = now;
    this.st.ulast[item.id] = { ...(this.st.ulast[item.id] || {}), [me.k]: now };
    const r = {
      id: randomToken(8), at: now, itemId: item.id, item: item.name, k: me.k, n: name, p: e.platform, cost: item.cost,
      text: text.slice(0, 200), status: item.approval ? 'pending' : 'done', uid: e.user && e.user.id, ...(e.sim ? { sim: true } : {}),
    };
    this.log.unshift(r);
    this.log = this.log.slice(0, MAX_LOG);
    await this.save();
    await this.push();
    if (item.approval) return { reply: `@${name} pedido "${item.name}" enviado! O streamer vai aprovar.` };
    if (item.action === 'game') {
      const g = await this.core.gw.openFromShop(item, e, r.id);
      if (!g.ok) {
        await this.refundId(r.id);
        return { reply: `@${name} não deu para abrir "${item.name}" agora; os ${unit} voltaram.` };
      }
      return { reply: '' }; // o anúncio do minigame já vai para o chat
    }
    const ev = this.redeemEvent(r, item, e.platform, e.user, (await this.core.getConfig()).tts);
    const msg = item.action === 'message' ? (ev.text || `${name} resgatou ${item.name}!`) : `@${name} resgatou "${item.name}"!`;
    return { reply: msg, redeem: ev };
  }

  /** Painel: aprovar (toca o alerta) ou recusar (devolve os pontos). */
  async decide(id, approve) {
    await this.load();
    const r = this.log.find((x) => x.id === id);
    if (!r || r.status !== 'pending') return { ok: false, error: 'not_found' };
    const cfg = await this.core.getConfig();
    const item = cfg.points.store.find((i) => i.id === r.itemId) || { id: r.itemId, name: r.item, action: 'alert', sound: '', text: '', image: '' };
    r.status = approve ? 'approved' : 'refused';
    r.decidedAt = this.core.now();
    if (!approve) await this.refund(r);
    await this.save();
    await this.push();
    if (approve) {
      const user = { id: r.uid || '', name: r.n, color: '', badges: [] };
      if (item.action === 'game') {
        const g = await this.core.gw.openFromShop(item, null, r.id);
        if (!g.ok) {
          await this.refundId(r.id);
          return { ok: false, error: g.error || 'busy' };
        }
      } else {
        await this.core.publishExtra([this.redeemEvent(r, item, r.p, user, cfg.tts)]);
      }
      if (!r.sim) await this.core.reply(r.p, `@${r.n} seu pedido "${r.item}" foi aprovado!`, r.p === 'youtube' ? cfg.commands.replyYouTube : null);
    } else if (!r.sim) {
      await this.core.reply(r.p, `@${r.n} seu pedido "${r.item}" foi recusado; os ${cfg.points.name} voltaram.`, r.p === 'youtube' ? cfg.commands.replyYouTube : null);
    }
    return { ok: true };
  }

  /** 0.10.0: devolve um resgate já feito (minigame que não abriu ou não teve gente). */
  async refundId(id) {
    await this.load();
    const r = this.log.find((x) => x.id === id);
    if (!r || r.status === 'refused') return false;
    r.status = 'refused';
    r.decidedAt = this.core.now();
    await this.refund(r);
    await this.save();
    await this.push();
    return true;
  }

  async refund(r) {
    const points = this.core.points;
    await points.load();
    if (points.resolve(r.k)) points.add(r.k, r.cost);
    this.st.sold[r.itemId] = Math.max(0, (this.st.sold[r.itemId] || 0) - 1);
    const per = this.st.per[r.itemId] || {};
    if (per[r.k]) per[r.k] -= 1;
    await points.save();
    await this.core.pushTop(true);
  }

  /** Repor o estoque de um item (zera vendidos e o limite por pessoa). */
  async restock(itemId) {
    await this.load();
    delete this.st.sold[itemId];
    delete this.st.per[itemId];
    await this.save();
    await this.push();
    return { ok: true };
  }

  /** Limpa o histórico (a fila pendente fica). */
  async clearLog() {
    await this.load();
    this.log = this.log.filter((r) => r.status === 'pending');
    await this.save();
    await this.push();
    return { ok: true };
  }

  async removeSim() {
    await this.load();
    this.log = this.log.filter((r) => !r.sim);
    for (const per of [...Object.values(this.st.per), ...Object.values(this.st.ulast)]) {
      for (const k of Object.keys(per)) if (/^(tw|yt):sim-/.test(k)) delete per[k];
    }
    await this.save();
  }
}
