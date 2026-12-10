// Botão "Conferir" do histórico de sorteios: refaz o sorteio com a semente e a lista gravadas.
// Arquivo sem nada do navegador (os testes do servidor também usam).
import { drawClassic, simulate } from './logic.js';

/** O ganhador refeito tem que ser o mesmo que foi gravado. */
export function verifyRecord(item) {
  if (!item) return false;
  // [nome, plataforma, peso, sub/membro, classe escolhida (0.7.0)]
  const entries = item.entries.map(([n, p, w, s, c]) => ({ n, p, w, s: s ? 1 : 0, c: c || 0 }));
  if (item.mode === 'classic') return drawClassic(item.seed, entries) === item.winnerIdx;
  const players = (item.picked || entries.map((_, i) => i)).map((i) => entries[i]);
  // registro sem "algo" = Fase 4 (fo-games-1); o bônus só existe a partir da Fase 6
  const res = simulate({
    mode: item.mode, seed: item.seed, players, inputs: item.inputs || [], algo: item.algo || 'fo-games-1', bonus: item.bonus || 0,
    win: item.win || 'survivor', time: item.time || 0,
  }, { lite: true });
  return res.winner === item.winnerIdx && Boolean(players[res.winner]) && players[res.winner].n === item.winner.n;
}
