// Opções de um sorteio (Fase 4): UMA fonte para o painel (formulário) e o servidor (validação).
import { cleanBySpec } from '../widgets/settings.js';
import { DRAW_MODES, GAME_BONUS, SHOOTER_WIN, SHOOTER_TIME } from './logic.js';

const bool = (def) => ({ type: 'bool', def });
const num = (def, min, max, step = 1) => ({ type: 'number', def, min, max, step });

export const MAX_ENTRIES = 5000;
export const REVEAL_STYLES = ['roulette', 'boxes', 'wheel', 'fade', 'instant'];
/** Quantos nomes aparecem na roda e no "nomes desaparecendo". */
export const REVEAL_NAMES = { wheel: 16, fade: 24 };
/** Tempo da animação do sorteio comum em ms (o servidor espera isso antes de anunciar o ganhador no chat). */
export const revealMs = (draw) => (!draw || draw.style === 'instant' ? 0 : (Number(draw.secs) || 6) * 1000);
export const HISTORY_MAX = 20;

export const GIVEAWAY_SPEC = {
  title: { type: 'text', max: 80, def: 'Sorteio' },
  keyword: { type: 'text', max: 24, def: '!entrar' },
  mode: { type: 'select', options: DRAW_MODES, def: 'classic' },
  // 0.7.0: roda girando, nomes desaparecendo e mostrar de uma vez; duração da animação em segundos
  style: { type: 'select', options: REVEAL_STYLES, def: 'roulette' },
  revealTime: num(6, 2, 30),
  platforms: { type: 'select', options: ['both', 'twitch', 'youtube'], def: 'both' },
  onlyFollowers: bool(false),
  onlySubs: bool(false),
  cost: num(0, 0, 1000000),
  subWeight: num(1, 1, 10),
  memberWeight: num(1, 1, 10),
  // Fase 6: vida/velocidade extra para sub da Twitch e membro do YouTube nos minigames
  gameBonus: { type: 'select', options: GAME_BONUS, def: 'off' },
  // 0.7.0: arena de tiro por "último sobrevivente" ou "mais abates" em um tempo (segundos)
  shooterWin: { type: 'select', options: SHOOTER_WIN, def: 'survivor' },
  shooterTime: num(SHOOTER_TIME.def, SHOOTER_TIME.min, SHOOTER_TIME.max, 10),
  duration: num(0, 0, 180),
  chatCommands: bool(true),
  announce: bool(true),
  winnerMsg: { type: 'text', max: 200, def: 'Parabéns, {nome}! Você ganhou: {premio}' },
  // 0.10.4: confirmação de presença. Quem ganha digita a palavra no chat dentro do tempo; se não, sorteia outro.
  confirm: bool(false),
  // 0.10.5: 'any' = qualquer mensagem do ganhador confirma (padrão); 'word' = só a palavra abaixo
  confirmMode: { type: 'select', options: ['any', 'word'], def: 'any' },
  confirmWord: { type: 'text', max: 24, def: '!presente' },
  confirmSecs: num(60, 10, 600, 5),
};

/**
 * Classe da arena escolhida na entrada ("!sorteio guerreiro"): 1 = guerreiro, 2 = arqueiro, 0 = sorteada.
 * Aceita português e inglês, com ou sem acento.
 */
export const CLASS_WORDS = {
  guerreiro: 1, guerreira: 1, warrior: 1, espada: 1, sword: 1,
  arqueiro: 2, arqueira: 2, archer: 2, arco: 2, bow: 2,
};
export function classFromText(text) {
  const w = String(text || '').trim().toLowerCase().split(/\s+/)[1] || '';
  return CLASS_WORDS[w.normalize('NFD').replace(/[̀-ͯ]/g, '')] || 0;
}

/** Palavra-chave: uma palavra só, minúscula ("!entrar"). */
export function cleanKeyword(v) {
  const k = String(v || '').trim().toLowerCase().split(/\s+/)[0].slice(0, 24);
  return k || '!entrar';
}

export function cleanGiveaway(raw) {
  const o = cleanBySpec(GIVEAWAY_SPEC, raw);
  o.keyword = cleanKeyword(o.keyword);
  o.confirmWord = String(o.confirmWord || '').trim().toLowerCase().split(/\s+/)[0].slice(0, 24) || '!presente';
  o.title = o.title.trim() || 'Sorteio';
  return o;
}
