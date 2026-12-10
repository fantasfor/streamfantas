// Peças comuns das simulações dos minigames (logic.js e sim3.js). Sem nada do navegador.

export function inputsByRound(inputs) {
  const m = new Map();
  for (const inp of inputs || []) {
    if (!inp || !Number.isInteger(inp.r) || !Number.isInteger(inp.i)) continue;
    if (!m.has(inp.r)) m.set(inp.r, []);
    m.get(inp.r).push(inp);
  }
  return m;
}

export function aliveList(hp) {
  const out = [];
  for (let i = 0; i < hp.length; i += 1) if (hp[i] > 0) out.push(i);
  return out;
}

export function finish(order, hp, extraKey) {
  // order = eliminados do primeiro ao último; quem sobrou vem antes (mais vida primeiro)
  const alive = aliveList(hp).sort((a, b) => (hp[b] - hp[a]) || ((extraKey ? extraKey(b) - extraKey(a) : 0)) || (a - b));
  const placements = [...alive, ...order.slice().reverse()];
  return { winner: placements[0], placements };
}
