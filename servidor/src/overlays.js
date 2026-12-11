/**
 * Overlays do editor: ovl_overlays/{id}
 *   { uid, name, widgets: [...], keyHash, keyEnc, keyVersion, createdAt, updatedAt }
 *
 * A chave secreta da URL do OBS:
 *   - keyHash (SHA-256) serve para conferir rápido quem abre o overlay;
 *   - keyEnc (cifrada) deixa o dono ver e copiar a URL de novo no editor;
 *   - "Gerar nova chave" troca as duas e sobe keyVersion (o Durable Object derruba quem usava a antiga).
 */
import { randomToken, sha256Hex, timingSafeEqual } from './crypto.js';
import { AppError } from './accounts.js';
import { sanitizeOverlay, newWidget, MAX_OVERLAYS } from '../../assets/js/widgets/schema.js';

const OVERLAY_ID_RE = /^[A-Za-z0-9_-]{10,32}$/;
export const KEY_RE = /^[A-Za-z0-9_-]{20,64}$/;

/** Modelos prontos ao criar um overlay. */
function template(kind) {
  if (kind === 'alerts') {
    const a = newWidget('alert', 'alert1');
    return [{ ...a, x: 510, y: 120, name: 'Alertas' }];
  }
  if (kind === 'goal') return [{ ...newWidget('goal', 'goal1'), x: 600, y: 940, name: 'Meta' }];
  if (kind === 'giveaway') {
    return [
      { ...newWidget('minigame', 'game1'), x: 0, y: 0, name: 'Minigame' },
      { ...newWidget('giveaway', 'gwbox1'), x: 510, y: 280, name: 'Sorteio' },
    ];
  }
  if (kind === 'top') return [{ ...newWidget('points', 'top1'), x: 1460, y: 80, name: 'Top' }];
  if (kind === 'poll') return [{ ...newWidget('poll', 'poll1'), x: 1240, y: 60, name: 'Enquete' }]; // 0.8.0
  if (kind === 'labels') { // 0.8.0: labels de eventos e espectadores no canto
    return [
      { ...newWidget('viewers', 'views1'), x: 40, y: 30, name: 'Espectadores' },
      { ...newWidget('lastFollow', 'lfol1'), x: 40, y: 140, name: 'Último seguidor' },
      { ...newWidget('lastSub', 'lsub1'), x: 40, y: 250, name: 'Último sub' },
      { ...newWidget('lastBits', 'lbit1'), x: 40, y: 360, name: 'Últimos bits' },
      { ...newWidget('lastSuperchat', 'lsc1'), x: 40, y: 470, name: 'Último Super Chat' },
    ];
  }
  if (kind === 'emotes') return [{ ...newWidget('emotes', 'emo1'), x: 0, y: 0, name: 'Emotes na tela' }]; // 0.8.0
  if (kind === 'chat') {
    const chat = newWidget('chat', 'chat1');
    return [{ ...chat, x: 40, y: 400, name: 'Chat' }];
  }
  if (kind === 'starter') {
    return [
      { ...newWidget('chat', 'chat1'), x: 40, y: 400, name: 'Chat' },
      { ...newWidget('events', 'events1'), x: 1420, y: 40, name: 'Últimos eventos' },
      { ...newWidget('text', 'text1'), x: 610, y: 40, name: 'Título' },
    ];
  }
  return [];
}

export function makeOverlays({ store, vault, now = () => Date.now() }) {
  const path = (id) => `ovl_overlays/${id}`;
  const date = () => new Date(now());

  async function keyFields(version) {
    const key = randomToken(16);
    return { key, fields: { keyHash: await sha256Hex(key), keyEnc: await vault.seal(key, 'overlay-key'), keyVersion: version } };
  }

  async function view(id, doc, withKey) {
    const out = { id, name: doc.name, widgets: doc.widgets || [], keyVersion: doc.keyVersion, updatedAt: doc.updatedAt };
    if (withKey) out.key = await vault.open(doc.keyEnc, 'overlay-key');
    return out;
  }

  async function owned(uid, id) {
    if (!OVERLAY_ID_RE.test(String(id))) throw new AppError('not_found', 404);
    const doc = await store.get(path(id));
    if (!doc || doc.uid !== uid) throw new AppError('not_found', 404);
    return doc;
  }

  async function list(uid) {
    const rows = await store.queryEq('ovl_overlays', 'uid', uid, MAX_OVERLAYS + 5);
    return rows
      .map((r) => ({
        id: r.id, name: r.data.name, widgets: (r.data.widgets || []).length, updatedAt: r.data.updatedAt,
        types: [...new Set((r.data.widgets || []).map((w) => w.type))], // Fase 6: a página Multichat lista os overlays com chat
      }))
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }

  /** Novo overlay: de um modelo ou cópia de outro do mesmo dono (copyFrom = id). */
  async function create(uid, { name, template: kind, copyFrom } = {}) {
    const existing = await store.queryEq('ovl_overlays', 'uid', uid, MAX_OVERLAYS + 1);
    if (existing.length >= MAX_OVERLAYS) throw new AppError('too_many_overlays', 400);
    const source = copyFrom ? await owned(uid, copyFrom) : null;
    const id = randomToken(12);
    const clean = sanitizeOverlay({ name: name || (source ? source.name : 'Overlay'), widgets: source ? source.widgets || [] : template(kind) });
    const { fields } = await keyFields(1);
    const doc = { uid, ...clean, ...fields, createdAt: date(), updatedAt: date() };
    await store.commit([{ op: 'create', path: path(id), data: doc }]);
    return view(id, doc, true);
  }

  async function get(uid, id) {
    return view(id, await owned(uid, id), true);
  }

  async function save(uid, id, raw) {
    await owned(uid, id);
    const clean = sanitizeOverlay(raw);
    await store.commit([{ op: 'merge', path: path(id), data: { ...clean, updatedAt: date() } }]);
    return { id, ...clean };
  }

  async function rotateKey(uid, id) {
    const doc = await owned(uid, id);
    const { fields } = await keyFields((doc.keyVersion || 1) + 1);
    await store.commit([{ op: 'merge', path: path(id), data: { ...fields, updatedAt: date() } }]);
    return view(id, { ...doc, ...fields }, true);
  }

  async function remove(uid, id) {
    await owned(uid, id);
    await store.commit([{ op: 'delete', path: path(id) }]);
  }

  /** OBS abrindo o overlay: confere a chave. Devolve { uid, overlay, keyVersion } ou erro. */
  async function connect(id, key) {
    if (!OVERLAY_ID_RE.test(String(id)) || !KEY_RE.test(String(key))) throw new AppError('bad_overlay_key', 403);
    const doc = await store.get(path(id));
    if (!doc || !timingSafeEqual(await sha256Hex(key), doc.keyHash)) throw new AppError('bad_overlay_key', 403);
    return { uid: doc.uid, keyVersion: doc.keyVersion, overlay: { id, name: doc.name, widgets: doc.widgets || [] } };
  }

  /** Para excluir a conta: todos os overlays do perfil. */
  async function deleteAll(uid) {
    const rows = await store.queryEq('ovl_overlays', 'uid', uid, 100);
    if (rows.length) await store.commit(rows.map((r) => ({ op: 'delete', path: path(r.id) })));
    return rows.map((r) => r.id);
  }

  return { list, create, get, save, rotateKey, remove, connect, deleteAll };
}
