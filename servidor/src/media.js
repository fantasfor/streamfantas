/**
 * Arquivos enviados do computador (Fase 6): imagem, GIF e som para alertas, metas, loja e o editor.
 *
 * Onde ficam: no próprio Durable Object do canal (armazenamento SQLite, já incluso no plano grátis da
 * Cloudflare). Não precisa criar bucket R2 nem cadastrar cartão.
 *  - cada arquivo vira pedaços de 120 KB (mchunk:<id>:<nnn>), abaixo do limite de um valor do storage;
 *  - o índice (media:index) guarda nome, tipo, tamanho e data;
 *  - limites: 5 MB por imagem ou som, 20 MB por vídeo (0.10.0), 100 MB e 60 arquivos por conta;
 *  - o tipo vem dos primeiros bytes do arquivo ("número mágico"), não do nome nem do navegador:
 *    só PNG, JPG, GIF, WEBP, MP3, OGG, WAV e (0.10.0) vídeo MP4 e WEBM. Nada de SVG/HTML (poderiam rodar código).
 *
 * Endereço público (para o OBS): /m/<dono cifrado>/<id>.<ext>. O dono vai cifrado pelo cofre (src/crypto.js),
 * então o endereço não mostra o uid e não dá para "chutar" arquivos de outra pessoa.
 */
export const MEDIA_LIMITS = {
  fileBytes: 5 * 1024 * 1024,
  videoBytes: 20 * 1024 * 1024, // 0.10.0: vídeo nos alertas
  maxBytes: 20 * 1024 * 1024,   // o maior dos dois (conferido antes de ler o envio)
  totalBytes: 100 * 1024 * 1024,
  files: 60,
  chunk: 120 * 1024,
};

export const MEDIA_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

export const VIDEO_EXT = ['mp4', 'webm'];

export const MEDIA_ID_RE = /^[a-z0-9]{12}$/;

const ascii = (b, from, len) => String.fromCharCode(...b.subarray(from, from + len));

/** Tipo do arquivo pelos primeiros bytes ('' = não aceito). */
export function sniffMedia(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 12) return '';
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'wav';
  if (ascii(b, 0, 4) === 'OggS') return 'ogg';
  // 0.10.0: vídeo. MP4: caixa 'ftyp' no byte 4 (marcas comuns de vídeo); WEBM: cabeçalho EBML + 'webm'
  if (ascii(b, 4, 4) === 'ftyp' && /^(isom|iso2|iso4|iso5|iso6|mp41|mp42|avc1|dash|M4V |MSNV)$/.test(ascii(b, 8, 4))) return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 && ascii(b, 0, Math.min(b.length, 64)).includes('webm')) return 'webm';
  if (ascii(b, 0, 3) === 'ID3') return 'mp3';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return 'mp3'; // quadro MPEG sem etiqueta ID3
  return '';
}

/** Nome para mostrar na lista (sem caminho, sem caracteres de controle). */
export function cleanFileName(name) {
  const base = String(name || '').split(/[\\/]/).pop();
  const s = base.replace(/[\u0000-\u001F\u007F<>"]/g, '').trim().slice(0, 80);
  return s || 'arquivo';
}

function newId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), (x) => abc[x % 36]).join('');
}

/** Biblioteca de arquivos de um canal (dentro do Durable Object). */
export class Media {
  constructor(storage, now = () => Date.now()) {
    this.storage = storage;
    this.now = now;
  }

  async index() {
    return (await this.storage.get('media:index')) || [];
  }

  async list() {
    const files = await this.index();
    return { files, used: files.reduce((s, f) => s + f.size, 0), limits: MEDIA_LIMITS };
  }

  /** Guarda um arquivo. -> { ok, file } ou { ok:false, error } */
  async put(bytes, name) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!b.length) return { ok: false, error: 'empty_file' };
    if (b.length > MEDIA_LIMITS.maxBytes) return { ok: false, error: 'file_too_big' };
    const ext = sniffMedia(b);
    if (!ext) return { ok: false, error: 'file_type' };
    if (b.length > (VIDEO_EXT.includes(ext) ? MEDIA_LIMITS.videoBytes : MEDIA_LIMITS.fileBytes)) return { ok: false, error: 'file_too_big' };
    const files = await this.index();
    if (files.length >= MEDIA_LIMITS.files) return { ok: false, error: 'media_full' };
    const used = files.reduce((s, f) => s + f.size, 0);
    if (used + b.length > MEDIA_LIMITS.totalBytes) return { ok: false, error: 'media_full' };
    const id = newId();
    const chunks = {};
    let n = 0;
    for (let i = 0; i < b.length; i += MEDIA_LIMITS.chunk) {
      chunks[`mchunk:${id}:${String(n).padStart(3, '0')}`] = b.slice(i, i + MEDIA_LIMITS.chunk);
      n += 1;
    }
    // até 128 chaves por vez (um vídeo de 20 MB tem 171 pedaços): grava em lotes
    const keys = Object.keys(chunks);
    for (let i = 0; i < keys.length; i += 100) {
      await this.storage.put(Object.fromEntries(keys.slice(i, i + 100).map((k) => [k, chunks[k]])));
    }
    const file = { id, ext, type: MEDIA_TYPES[ext], name: cleanFileName(name), size: b.length, at: this.now() };
    files.unshift(file);
    await this.storage.put('media:index', files);
    return { ok: true, file };
  }

  /** -> { file, bytes } ou null */
  async get(id) {
    if (!MEDIA_ID_RE.test(String(id))) return null;
    const file = (await this.index()).find((f) => f.id === id);
    if (!file) return null;
    const parts = await this.storage.list({ prefix: `mchunk:${id}:` });
    const out = new Uint8Array(file.size);
    let at = 0;
    for (const v of parts.values()) {
      const c = v instanceof Uint8Array ? v : new Uint8Array(v);
      out.set(c.subarray(0, Math.min(c.length, file.size - at)), at);
      at += c.length;
    }
    if (at < file.size) return null;
    return { file, bytes: out };
  }

  async remove(id) {
    if (!MEDIA_ID_RE.test(String(id))) return { ok: false, error: 'not_found' };
    const files = await this.index();
    const i = files.findIndex((f) => f.id === id);
    if (i < 0) return { ok: false, error: 'not_found' };
    files.splice(i, 1);
    const parts = await this.storage.list({ prefix: `mchunk:${id}:` });
    for (const k of parts.keys()) await this.storage.delete(k);
    await this.storage.put('media:index', files);
    return { ok: true };
  }
}
