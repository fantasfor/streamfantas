/** Durable Object de mentira: contexto (storage, alarmes, WebSockets com tags) e namespace CANAL. */
import { CanalCore } from '../src/canal.js';

export class FakeSocket {
  constructor() {
    this.sent = [];
    this.closed = null;
    this.attachment = null;
  }
  send(text) {
    if (this.closed) throw new Error('closed');
    this.sent.push(JSON.parse(text));
  }
  close(code, reason) { this.closed = { code, reason }; }
  serializeAttachment(a) { this.attachment = structuredClone(a); }
  deserializeAttachment() { return this.attachment; }
  messages(t) { return this.sent.filter((m) => m.t === t); }
}

export class FakePair {
  // o mesmo objeto nas duas pontas: o que o servidor manda fica visível para o teste pelo "cliente"
  constructor() {
    const ws = new FakeSocket();
    this[0] = ws;
    this[1] = ws;
  }
}

export function fakeCtx() {
  const data = new Map();
  const sockets = [];
  let alarm = null;
  return {
    data,
    sockets,
    get alarmAt() { return alarm; },
    acceptWebSocket(ws, tags) { sockets.push({ ws, tags }); },
    getWebSockets(tag) {
      return sockets.filter((s) => !s.ws.closed && (!tag || s.tags.includes(tag))).map((s) => s.ws);
    },
    storage: {
      async get(k) { return data.has(k) ? structuredClone(data.get(k)) : undefined; },
      async put(k, v) {
        if (typeof k === 'object') {
          if (Object.keys(k).length > 128) throw new Error('mais de 128 chaves');
          for (const [kk, vv] of Object.entries(k)) data.set(kk, structuredClone(vv));
        } else data.set(k, structuredClone(v));
      },
      async list({ prefix = '' } = {}) {
        return new Map([...data].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, structuredClone(v)]));
      },
      async delete(k) { data.delete(k); },
      async deleteAll() { data.clear(); },
      async getAlarm() { return alarm; },
      async setAlarm(t) { alarm = t; },
      async deleteAlarm() { alarm = null; },
    },
  };
}

export function makeCore(deps = {}) {
  const ctx = fakeCtx();
  const core = new CanalCore(ctx, {
    youtubeToken: async () => 'yt-token',
    fetchFn: async () => { throw new Error('sem rede'); },
    budget: 4000,
    WebSocketPair: FakePair,
    makeResponse: (ws) => ({ status: 101, webSocket: ws }),
    ...deps,
  });
  return { ctx, core };
}

/** Namespace CANAL: um CanalCore por nome (uid). */
export function fakeNamespace(deps = {}) {
  const cores = new Map();
  return {
    cores,
    idFromName: (name) => name,
    get(id) {
      if (!cores.has(id)) cores.set(id, makeCore(deps));
      const { core } = cores.get(id);
      return { fetch: (input, init) => core.fetch(input instanceof Request ? input : new Request(input, init)) };
    },
  };
}
