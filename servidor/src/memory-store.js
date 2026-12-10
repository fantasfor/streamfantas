/**
 * Banco em memória com a mesma "cara" do Firestore (src/firestore.js). Usado nos testes e no modo local
 * (`DEV_MEMORY_STORE = "1"` no .dev.vars), quando não há conta de serviço do Firebase.
 * Some quando o Worker reinicia: nunca usar em produção.
 *
 * Interface comum dos bancos:
 *   get(caminho)                         -> objeto ou null
 *   commit([{ op, path, data, mustExist }]) tudo ou nada; op = create | set | merge | delete
 *       create: falha (StoreConflict) se já existe;  set: substitui;  merge: junta campos de 1º nível;
 *       delete: com mustExist, falha se não existe (serve para "usar uma vez só")
 *   queryEq(coleção, campo, valor, limite) -> [{ id, data }]
 */
export class StoreConflict extends Error {
  constructor(message = 'conflito no banco') {
    super(message);
    this.name = 'StoreConflict';
  }
}

const clone = (value) => (value === undefined ? undefined : structuredClone(value));

export class MemoryStore {
  constructor() {
    this.docs = new Map();
  }

  async get(path) {
    return this.docs.has(path) ? clone(this.docs.get(path)) : null;
  }

  async commit(writes) {
    for (const w of writes) {
      const exists = this.docs.has(w.path);
      if (w.op === 'create' && exists) throw new StoreConflict(`já existe: ${w.path}`);
      if (w.op === 'delete' && w.mustExist && !exists) throw new StoreConflict(`não existe: ${w.path}`);
    }
    for (const w of writes) {
      if (w.op === 'delete') this.docs.delete(w.path);
      else if (w.op === 'merge') this.docs.set(w.path, { ...(this.docs.get(w.path) || {}), ...clone(w.data) });
      else this.docs.set(w.path, clone(w.data));
    }
  }

  async queryEq(collection, field, value, limit = 100) {
    const out = [];
    for (const [path, data] of this.docs) {
      const [col, id, extra] = path.split('/');
      if (col === collection && extra === undefined && data[field] === value) out.push({ id, data: clone(data) });
      if (out.length >= limit) break;
    }
    return out;
  }
}
