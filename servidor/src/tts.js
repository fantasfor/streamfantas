/**
 * 0.10.0: TTS pago com pontos pelo chat ("!tts texto" ou "!tts brian hello").
 *
 * Confere a configuração (aba TTS), quem pode usar, as esperas e o saldo; desconta os pontos e devolve um
 * evento { kind: 'tts', text, voice } que o widget de alertas do OBS fala (na fila, depois dos outros alertas).
 * O texto passa pela moderação (palavrões viram ***) antes de chegar aqui.
 */
import { randomToken } from './crypto.js';
import { viewerKey, messageText } from './points.js';
import { voiceFromWord } from '../../assets/js/tts.js';

const fmt = (n) => Math.floor(n).toLocaleString('pt-BR');
const LINK_RE = /(https?:\/\/|www\.)\S+/gi;

export class TtsCmd {
  constructor(core) {
    this.core = core;
    this.last = 0;
    this.ulast = new Map();
  }

  /** -> null (não é o comando) ou { reply?, event? } */
  async handle(e, cfg) {
    const t = cfg.tts;
    if (!t || !t.enabled || e.kind !== 'chat') return null;
    const text = messageText(e);
    const [cmd, ...rest] = text.split(/\s+/);
    if (String(cmd || '').toLowerCase() !== t.command) return null;
    const name = (e.user && e.user.name) || '?';
    const k = viewerKey(e);
    if (!k) return null;
    const badges = (e.user && e.user.badges) || [];
    if (t.who === 'sub' && !badges.some((b) => ['subscriber', 'member', 'moderator', 'broadcaster', 'vip'].includes(b))) {
      return { reply: `@${name} o TTS é só para subs e membros.` };
    }
    let voice = t.voice;
    let words = rest;
    if (t.viewerVoice && rest.length > 1) {
      const v = voiceFromWord(rest[0]);
      if (v) { voice = v; words = rest.slice(1); }
    }
    const say = words.join(' ').replace(LINK_RE, '').replace(/\s+/g, ' ').trim().slice(0, t.maxChars);
    if (!say) return { reply: `@${name} escreva o texto: ${t.command} sua mensagem` };
    const now = this.core.now();
    if (now - this.last < t.cooldown * 1000) {
      return { reply: `@${name} o TTS foi usado agora há pouco. Tente em ${Math.ceil((t.cooldown * 1000 - (now - this.last)) / 1000)} s.` };
    }
    const ul = this.ulast.get(k) || 0;
    if (now - ul < t.userCooldown * 1000) {
      return { reply: `@${name} você poderá usar o TTS de novo em ${Math.ceil((t.userCooldown * 1000 - (now - ul)) / 1000)} s.` };
    }
    const unit = cfg.points.name;
    if (t.cost > 0) {
      if (!cfg.points.enabled) return { reply: `@${name} os ${unit} estão desligados.` };
      const points = this.core.points;
      await points.load();
      const me = points.resolve(k) || points.touchEvent(e);
      if (!me || me.pts < t.cost) return { reply: `@${name} faltam ${fmt(t.cost - ((me && me.pts) || 0))} ${unit} para o TTS.` };
      me.pts -= t.cost;
      points.mark(me);
    }
    this.last = now;
    this.ulast.set(k, now);
    if (this.ulast.size > 2000) this.ulast.delete(this.ulast.keys().next().value);
    return {
      reply: t.cost > 0 ? `@${name} TTS enviado (-${fmt(t.cost)} ${unit}).` : '',
      event: {
        id: `tts-${randomToken(8)}`, at: now, platform: e.platform, kind: 'tts', user: e.user, text: say, voice,
        ...(e.sim ? { sim: true } : {}),
      },
    };
  }
}
