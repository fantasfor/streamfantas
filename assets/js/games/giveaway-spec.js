// Opções de um sorteio (Fase 4): UMA fonte para o painel (formulário) e o servidor (validação).
import { cleanBySpec } from '../widgets/settings.js';
import { DRAW_MODES, GAME_BONUS } from './logic.js';

const bool = (def) => ({ type: 'bool', def });
const num = (def, min, max, step = 1) => ({ type: 'number', def, min, max, step });

export const MAX_ENTRIES = 5000;
export const HISTORY_MAX = 20;

export const GIVEAWAY_SPEC = {
  title: { type: 'text', max: 80, def: 'Sorteio' },
  keyword: { type: 'text', max: 24, def: '!entrar' },
  mode: { type: 'select', options: DRAW_MODES, def: 'classic' },
  style: { type: 'select', options: ['roulette', 'boxes'], def: 'roulette' },
  platforms: { type: 'select', options: ['both', 'twitch', 'youtube'], def: 'both' },
  onlyFollowers: bool(false),
  onlySubs: bool(false),
  cost: num(0, 0, 1000000),
  subWeight: num(1, 1, 10),
  memberWeight: num(1, 1, 10),
  // Fase 6: vida/velocidade extra para sub da Twitch e membro do YouTube nos minigames
  gameBonus: { type: 'select', options: GAME_BONUS, def: 'off' },
  duration: num(0, 0, 180),
  chatCommands: bool(true),
  announce: bool(true),
  winnerMsg: { type: 'text', max: 200, def: 'Parabéns, {nome}! Você ganhou: {premio}' },
};

/** Palavra-chave: uma palavra só, minúscula ("!entrar"). */
export function cleanKeyword(v) {
  const k = String(v || '').trim().toLowerCase().split(/\s+/)[0].slice(0, 24);
  return k || '!entrar';
}

export function cleanGiveaway(raw) {
  const o = cleanBySpec(GIVEAWAY_SPEC, raw);
  o.keyword = cleanKeyword(o.keyword);
  o.title = o.title.trim() || 'Sorteio';
  return o;
}
