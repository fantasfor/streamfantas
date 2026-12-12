/** Fase 6: arquivos enviados, perfis de alerta, predefinições, bônus de sub/membro, cobertura e widgets novos. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/worker.js';
import { MemoryStore } from '../src/memory-store.js';
import { sniffMedia, cleanFileName, Media, MEDIA_LIMITS } from '../src/media.js';
import { bucketFor } from '../src/ratelimit.js';
import { ENV, SITE } from './helpers.js';
import { fakeNamespace, fakeCtx } from './fakes.js';
import { simulate, ALGO } from '../../assets/js/games/logic.js';
import { sanitizeSettings, alertTypesFor, MAX_ALERT_PROFILES } from '../../assets/js/widgets/settings.js';
import { cleanGiveaway } from '../../assets/js/games/giveaway-spec.js';
import { sanitizeWidget, safeImageUrl, safeFrameUrl } from '../../assets/js/widgets/schema.js';
import { verifyRecord } from '../../assets/js/games/verify.js';

const HOST = 'http://localhost:8787';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 1, 2, 3]);

function makeApp() {
  const CANAL = fakeNamespace();
  const app = createApp({ env: { ...ENV, CANAL, DEV_LOGIN: '1' }, store: new MemoryStore(), storeKind: 'memory', fetchFn: async () => new Response('{}') });
  return { app, CANAL };
}

async function login(app) {
  const r = await app.fetch(new Request(`${HOST}/api/auth/dev-login`, { method: 'POST', headers: { Origin: SITE } }));
  return (await r.json()).token;
}

const req = (path, { method = 'GET', token, body, raw, origin = SITE } = {}) => {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = 'application/octet-stream';
  if (raw) headers['Content-Length'] = String(raw.length); // o navegador sempre manda ao enviar um arquivo
  return new Request(`${HOST}${path}`, { method, headers, body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
};

// ------------------------------------------------------------------ arquivos
test('arquivos: tipo pelos primeiros bytes; SVG/HTML/EXE recusados; nome limpo', () => {
  assert.equal(sniffMedia(PNG), 'png');
  assert.equal(sniffMedia(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpg');
  assert.equal(sniffMedia(new TextEncoder().encode('GIF89a......')), 'gif');
  assert.equal(sniffMedia(new TextEncoder().encode('RIFF....WEBPVP8 ')), 'webp');
  assert.equal(sniffMedia(new TextEncoder().encode('RIFF....WAVEfmt ')), 'wav');
  assert.equal(sniffMedia(new TextEncoder().encode('OggS........')), 'ogg');
  assert.equal(sniffMedia(new TextEncoder().encode('ID3.........')), 'mp3');
  assert.equal(sniffMedia(new TextEncoder().encode('<svg onload=alert(1)>')), '');
  assert.equal(sniffMedia(new TextEncoder().encode('<!doctype html><script>')), '');
  assert.equal(sniffMedia(new TextEncoder().encode('MZ..........')), '');
  assert.equal(cleanFileName('C:\\fotos\\<b>meu "gif".gif'), 'bmeu gif.gif');
  assert.equal(cleanFileName(''), 'arquivo');
});

test('arquivos: pedaços no storage, limites de tamanho e de quantidade, apagar', async () => {
  const ctx = fakeCtx();
  const m = new Media(ctx.storage, () => 1000);
  const big = new Uint8Array(300 * 1024);
  big.set(PNG);
  const r = await m.put(big, 'grande.png');
  assert.equal(r.ok, true);
  assert.equal([...ctx.data.keys()].filter((k) => k.startsWith('mchunk:')).length, 3);
  const back = await m.get(r.file.id);
  assert.equal(back.bytes.length, big.length);
  assert.deepEqual(back.bytes.subarray(0, 8), PNG.subarray(0, 8));
  const huge = new Uint8Array(MEDIA_LIMITS.fileBytes + 1);
  huge.set(PNG);
  assert.equal((await m.put(huge, 'x.png')).error, 'file_too_big');
  assert.equal((await m.put(new Uint8Array(MEDIA_LIMITS.maxBytes + 1), 'x.mp4')).error, 'file_too_big');
  assert.equal((await m.put(new TextEncoder().encode('<html>nada de html</html>'), 'x.html')).error, 'file_type');
  assert.equal((await m.remove(r.file.id)).ok, true);
  assert.equal([...ctx.data.keys()].filter((k) => k.startsWith('mchunk:')).length, 0);
  assert.equal(await m.get(r.file.id), null);
  for (let i = 0; i < MEDIA_LIMITS.files; i += 1) assert.equal((await m.put(PNG, `p${i}.png`)).ok, true);
  assert.equal((await m.put(PNG, 'mais.png')).error, 'media_full');
});

test('arquivos: enviar pela API, listar, abrir pelo endereço público, apagar', async () => {
  const { app } = makeApp();
  const token = await login(app);
  assert.equal((await app.fetch(req('/api/media/upload?name=logo.png', { method: 'POST', raw: PNG }))).status, 401);
  const up = await app.fetch(req('/api/media/upload?name=logo.png', { method: 'POST', token, raw: PNG }));
  assert.equal(up.status, 200);
  const { file } = await up.json();
  assert.equal(file.ext, 'png');
  assert.match(file.url, /^http:\/\/localhost:8787\/m\/[A-Za-z0-9_-]+\/[a-z0-9]{12}\.png$/);
  assert.ok(!file.url.includes('twitch'), 'o endereço não mostra o dono');
  assert.equal(safeImageUrl(file.url), file.url, 'o endereço local é aceito nos campos de imagem');
  // sem Content-Length: recusado antes de ler o corpo
  const noLen = await app.fetch(new Request(`${HOST}/api/media/upload?name=x.png`, {
    method: 'POST', headers: { Origin: SITE, Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: PNG,
  }));
  assert.equal(noLen.status, 411);
  const bad = await app.fetch(req('/api/media/upload?name=a.svg', { method: 'POST', token, raw: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>') }));
  assert.equal((await bad.json()).error, 'file_type');

  const list = await (await app.fetch(req('/api/media', { token }))).json();
  assert.equal(list.files.length, 1);
  assert.equal(list.used, PNG.length);

  const pub = await app.fetch(new Request(file.url));
  assert.equal(pub.status, 200);
  assert.equal(pub.headers.get('Content-Type'), 'image/png');
  assert.equal(pub.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(pub.headers.get('Content-Security-Policy'), /sandbox/);
  assert.deepEqual(new Uint8Array(await pub.arrayBuffer()), PNG);
  // dono adulterado ou arquivo que não existe
  assert.equal((await app.fetch(new Request(file.url.replace(/\/m\/[^/]+\//, '/m/aaaaaaaaaaaaaaaaaaaaaaaaa/')))).status, 404);
  assert.equal((await app.fetch(new Request(file.url.replace(/[a-z0-9]{12}\.png$/, 'zzzzzzzzzzzz.png')))).status, 404);

  assert.equal((await app.fetch(req('/api/media/delete', { method: 'POST', token, body: { id: file.id } }))).status, 200);
  assert.equal((await app.fetch(new Request(file.url))).status, 404);
  assert.equal(bucketFor('/api/media/upload'), 'upload');
  assert.equal(bucketFor('/m/abc/def.png'), 'media');
});

// ------------------------------------------------------------------ alertas e predefinições
test('perfis de alerta: limpos, com nome, no máximo 8; o widget escolhe o perfil', async () => {
  const raw = { alerts: { profiles: Array.from({ length: 12 }, (_, i) => ({ id: `perf${i}`, name: i ? ` Dota ${i}\n` : '', types: { follow: { text: `oi ${i}`, image: 'javascript:alert(1)' } } })) } };
  const s = sanitizeSettings(raw);
  assert.equal(s.alerts.profiles.length, MAX_ALERT_PROFILES);
  assert.equal(s.alerts.profiles[0].name, 'Perfil 2');
  assert.equal(s.alerts.profiles[1].name, 'Dota 1');
  assert.equal(s.alerts.profiles[1].types.follow.image, '');
  assert.equal(alertTypesFor(s.alerts, 'perf1').follow.text, 'oi 1');
  assert.equal(alertTypesFor(s.alerts, '').follow.text, s.alerts.types.follow.text);
  assert.equal(alertTypesFor(s.alerts, 'naoexiste').follow.text, s.alerts.types.follow.text);
  const w = sanitizeWidget({ id: 'al01', type: 'alert', props: { profile: 'perf1' } });
  assert.equal(w.props.profile, 'perf1');

  const { app } = makeApp();
  const token = await login(app);
  const r = await app.fetch(req('/api/settings/presets', { method: 'POST', token, body: { giveaway: [{ id: 'gwp1', name: 'Sorteio GW2', opts: { title: 'Gema', gameBonus: 'big', mode: 'shooter', cost: -5 } }] } }));
  const saved = (await r.json()).presets;
  assert.equal(saved.giveaway[0].name, 'Sorteio GW2');
  assert.equal(saved.giveaway[0].opts.gameBonus, 'big');
  assert.equal(saved.giveaway[0].opts.cost, 0);
});

// ------------------------------------------------------------------ minigames
test('bônus de sub/membro: opcional; quem tem bônus começa com mais vida; registro confere', () => {
  const players = Array.from({ length: 12 }, (_, i) => ({ n: `p${i}`, w: 1, s: i < 3 ? 1 : 0 }));
  // vida base 100 = arena da Fase 6 (fo-games-2); na 0.7.0 a vida depende da classe (fase7.test.js)
  const off = simulate({ mode: 'arena', seed: 's1', players, inputs: [], bonus: 0, algo: 'fo-games-2' });
  const big = simulate({ mode: 'arena', seed: 's1', players, inputs: [], bonus: 3, algo: 'fo-games-2' });
  assert.equal(off.maxHp[0], 100);
  assert.equal(big.maxHp[0], 135);
  assert.equal(big.maxHp[5], 100);
  assert.equal(cleanGiveaway({}).gameBonus, 'off', 'sem bônus até a pessoa ligar');
  // registro novo (fo-games-2) e antigo (sem algo = Fase 4) continuam conferindo
  for (const algo of [ALGO, undefined]) {
    const entries = players.map((p) => [p.n, 'twitch', 1, p.s]);
    const res = simulate({ mode: 'shooter', seed: 'abc:0', players: entries.map(([n, , w, s]) => ({ n, w, s })), inputs: [], algo: algo || 'fo-games-1', bonus: 2 }, { lite: true });
    const item = { mode: 'shooter', seed: 'abc:0', entries, picked: null, inputs: [], algo, bonus: 2, winnerIdx: res.winner, winner: { n: entries[res.winner][0] } };
    assert.equal(verifyRecord(item), true);
    assert.equal(verifyRecord({ ...item, winnerIdx: (res.winner + 1) % 12, winner: { n: entries[(res.winner + 1) % 12][0] } }), false);
  }
});

test('arena de tiro: muros e caixotes; jogadores se escondem; tiros batem na cobertura; mesmo resultado', () => {
  const players = Array.from({ length: 40 }, (_, i) => ({ n: `p${i}`, w: 1 }));
  const a = simulate({ mode: 'shooter', seed: 'cob', players, inputs: [] });
  const b = simulate({ mode: 'shooter', seed: 'cob', players, inputs: [] });
  assert.equal(a.winner, b.winner);
  assert.equal(a.rounds, b.rounds);
  assert.ok(a.covers.some((c) => c.kind === 2), 'tem muro');
  assert.ok(a.covers.some((c) => c.kind === 1), 'tem caixote');
  let covered = 0;
  let total = 0;
  for (const f of a.frames) for (let i = 0; i < players.length; i += 1) if (f.hp[i] > 0) { total += 1; covered += f.c[i]; }
  assert.ok(covered / total > 0.3, `se escondem (${covered}/${total})`);
  assert.ok(a.events.some((ev) => ev.some((e) => e.t === 'shot' && e.blk)), 'tiro na cobertura');
  const lite = simulate({ mode: 'shooter', seed: 'cob', players, inputs: [] }, { lite: true });
  assert.equal(lite.winner, a.winner);
});

// ------------------------------------------------------------------ widgets novos
test('widgets novos: página web só https; vídeo; forma; texto rolante', () => {
  assert.equal(safeFrameUrl('https://exemplo.com/widget?a=1'), 'https://exemplo.com/widget?a=1');
  assert.equal(safeFrameUrl('http://exemplo.com'), '');
  assert.equal(safeFrameUrl('javascript:alert(1)'), '');
  assert.equal(safeFrameUrl('data:text/html,<script>'), '');
  const web = sanitizeWidget({ id: 'web1', type: 'web', props: { url: 'javascript:alert(1)' } });
  assert.equal(web.props.url, '');
  assert.equal(sanitizeWidget({ id: 'vid1', type: 'video', props: { url: 'https://x.com/a.mp4', loop: 'true' } }).props.loop, true);
  assert.equal(sanitizeWidget({ id: 'shp1', type: 'shape', props: { color: 'red' } }).props.color, '#a970ff');
  assert.equal(sanitizeWidget({ id: 'tik1', type: 'ticker', props: { speed: 9999 } }).props.speed, 400);
});
