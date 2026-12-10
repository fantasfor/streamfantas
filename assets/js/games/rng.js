// Gerador aleatório com semente (Fase 4). O MESMO número sai no servidor (Cloudflare) e no OBS (navegador):
// só usa contas de inteiros de 32 bits (Math.imul, >>>, ^), que são iguais em qualquer motor JavaScript.
// As simulações também só usam + - * / e Math.sqrt (resultado exato pelo padrão IEEE), nunca sin/cos/exp,
// para o mesmo sorteio dar o mesmo vencedor em qualquer computador.

/** Texto -> 4 números de 32 bits (cyrb128). */
export function hashSeed(str) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    const k = s.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Gerador sfc32: next() em [0, 1). */
export function makeRng(seed) {
  let [a, b, c, d] = hashSeed(seed);
  function next() {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  }
  for (let i = 0; i < 12; i += 1) next(); // descarta o começo
  return {
    next,
    int: (n) => Math.floor(next() * n),
    range: (lo, hi) => lo + next() * (hi - lo),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

// 16 direções (passos de 22,5 graus) escritas à mão: sem Math.cos/Math.sin na simulação
const C = [1, 0.9238795325112867, 0.7071067811865476, 0.3826834323650898, 0];
export const DIRS = [];
for (let i = 0; i < 16; i += 1) {
  const q = i % 8;
  const x = q <= 4 ? C[q] : -C[8 - q];
  const y = q <= 4 ? C[4 - q] : C[q - 4];
  DIRS.push(i < 8 ? [x, y] : [-x, -y]);
}

/** Embaralha (Fisher-Yates) com o gerador da simulação. */
export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}
