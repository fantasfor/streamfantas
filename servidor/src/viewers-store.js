/**
 * Cópia dos pontos dos espectadores no Firestore (Fase 3), gravada em lote pelo Durable Object a cada 10 minutos.
 *
 *   ovl_viewers/{uid}_{0..SHARDS-1}   { "tw_123": {k,p,id,n,pts,earned,...}, "yt_UCxx": {...}, ... }
 *
 * Os espectadores são espalhados em SHARDS documentos pelo id: cada cópia grava no máximo SHARDS documentos
 * (só os campos de quem mudou), não importa quantos espectadores mudaram. Assim uma live de 4 horas gasta
 * umas 24 x SHARDS gravações por dia no pior caso, longe do limite grátis de 20 mil.
 */
export const SHARDS = 10;

const fieldKey = (k) => String(k).replace(/[^A-Za-z0-9_-]/g, '_');
const docPath = (uid, n) => `ovl_viewers/${uid}_${n}`;

export function shardOf(k) {
  let h = 0;
  for (const ch of String(k)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % SHARDS;
}

const slim = (r) => {
  const out = { k: r.k, p: r.p, id: r.id, n: r.n, pts: Math.floor(r.pts), earned: Math.floor(r.earned || 0), ls: r.ls || 0 };
  if (r.to) out.to = r.to;
  if (r.links && r.links.length) out.links = r.links;
  return out;
};

export function makeViewersStore(store) {
  return {
    async save(uid, rows) {
      const byShard = new Map();
      for (const r of rows) {
        const n = shardOf(r.k);
        if (!byShard.has(n)) byShard.set(n, {});
        byShard.get(n)[fieldKey(r.k)] = slim(r);
      }
      const writes = [...byShard].map(([n, data]) => ({ op: 'merge', path: docPath(uid, n), data }));
      if (writes.length) await store.commit(writes);
      return writes.length;
    },
    async load(uid) {
      const out = [];
      for (let n = 0; n < SHARDS; n += 1) {
        const doc = await store.get(docPath(uid, n));
        for (const r of Object.values(doc || {})) if (r && r.k) out.push({ ...r, lm: 0 });
      }
      return out;
    },
    async deleteAll(uid) {
      await store.commit(Array.from({ length: SHARDS }, (_, n) => ({ op: 'delete', path: docPath(uid, n) })));
    },
  };
}
