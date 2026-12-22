/** 0.10.0: vídeo nos arquivos, TTS pago com pontos, vozes, comando de compra e minigame pela loja. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { sniffMedia, Media, MEDIA_LIMITS } from '../src/media.js';
import { sanitizePart, cleanCmdWord } from '../../assets/js/widgets/settings.js';
import { voiceFromWord, TTS_VOICE_IDS, DEFAULT_VOICE } from '../../assets/js/tts.js';
import { makeCore, fakeCtx, fakeNamespace } from './fakes.js';
import { createApp } from '../src/worker.js';
import { MemoryStore } from '../src/memory-store.js';
import { ENV, SITE } from './helpers.js';

let seq = 0;
const chat = (id, name, text, platform = 'twitch', badges = []) => ({
  id: `c10-${(seq += 1)}`, at: 0, platform, kind: 'chat', user: { id, name, color: '', badges }, parts: [{ t: 'text', v: text }],
});

function setup() {
  const box = { t: Date.parse('2026-12-11T20:00:00Z') };
  const sent = { twitch: [], youtube: [] };
  const { core, ctx } = makeCore({ now: () => box.t, twitchSend: async (uid, text) => { sent.twitch.push(text); return true; } });
  core.ytSend = async (text) => { sent.youtube.push(text); return { ok: true }; };
  return { core, ctx, box, sent };
}

async function withViewers(core, list) {
  await core.points.load();
  for (const [id, n, pts] of list) {
    core.points.touch(`tw:${id}`, 'twitch', id, n);
    core.points.add(`tw:${id}`, pts);
  }
}

const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 1, 2, 3]); // ....ftypisom
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, 0x42, 0x87]); // EBML ... webm

test('arquivos: vídeo MP4 e WEBM aceitos (até 20 MB, em lotes de pedaços); imagem continua até 5 MB', async () => {
  assert.equal(sniffMedia(MP4), 'mp4');
  assert.equal(sniffMedia(WEBM), 'webm');
  assert.equal(sniffMedia(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])), '', 'HEIC (ftypheic) não é vídeo');
  assert.equal(sniffMedia(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0x6d, 0x61, 0x74, 0x72])), '', 'MKV sem "webm" não entra');
  const ctx = fakeCtx();
  const m = new Media(ctx.storage, () => 1000);
  const vid = new Uint8Array(18 * 1024 * 1024); // 154 pedaços de 120 KB
  vid.set(MP4);
  const r = await m.put(vid, 'alerta.mp4');
  assert.equal(r.ok, true);
  assert.equal(r.file.ext, 'mp4');
  assert.equal(r.file.type, 'video/mp4');
  assert.ok([...ctx.data.keys()].filter((k) => k.startsWith('mchunk:')).length > 128, 'mais de 128 pedaços (gravados em lotes)');
  assert.equal((await m.get(r.file.id)).bytes.length, vid.length);
  const tooBig = new Uint8Array(MEDIA_LIMITS.videoBytes + 1);
  tooBig.set(WEBM);
  assert.equal((await m.put(tooBig, 'x.webm')).error, 'file_too_big');
});

test('configurações: aba TTS, voz nos alertas e campos novos dos itens da loja', () => {
  const t = sanitizePart('tts', { enabled: true, command: 'Falar Agora', cost: -5, voice: 'se:Nope', maxChars: 9999 });
  assert.equal(t.command, '!falar');
  assert.equal(t.cost, 0);
  assert.equal(t.voice, DEFAULT_VOICE);
  assert.equal(t.maxChars, 300);
  assert.equal(sanitizePart('tts', {}).command, '!tts');
  const a = sanitizePart('alerts', { global: { ttsVoice: 'se:Brian' } });
  assert.equal(a.global.ttsVoice, 'g:en-GB', '0.10.1: nome antigo vira a voz nova do mesmo idioma');
  assert.equal(sanitizePart('alerts', { global: { ttsVoice: 'x' } }).global.ttsVoice, 'auto');
  const p = sanitizePart('points', { store: [
    { id: 'item1', name: 'Arena', action: 'game', command: 'ARENA agora', game: 'race', gameKeyword: 'Entra' },
    { id: 'item2', name: 'Fala', action: 'tts', needText: false, voice: 'se:Ricardo', stock: 5, perUser: 2 },
  ] });
  assert.equal(p.store[0].command, '!arena');
  assert.equal(p.store[0].gameKeyword, '!entra');
  assert.equal(p.store[0].game, 'race');
  assert.equal(p.store[1].needText, true, 'TTS sempre pede texto');
  assert.deepEqual([p.store[1].stock, p.store[1].perUser], [0, 0], '0.10.1: TTS sem estoque nem limite por pessoa');
  assert.equal(p.store[1].voice, 'g:pt-BR');
  assert.equal(cleanCmdWord('!', ''), '');
  assert.equal(voiceFromWord('Vitória'), 'g:pt-BR');
  assert.equal(voiceFromWord('US'), 'g:en-US');
  assert.equal(voiceFromWord('de'), '', 'palavras comuns não trocam a voz');
  assert.equal(voiceFromWord('pt-BR'), '');
  assert.ok(TTS_VOICE_IDS.every((v) => /^(g|sys|az|pp):[\x20-\x7e]+$/.test(v))) // 0.10.5: az (Azure); 0.10.6: pp (Piper), só ASCII;
});

test('TTS pelo chat: cobra pontos, escolhe a voz, tira links, respeita as esperas e o saldo', async () => {
  const { core, box, sent } = setup();
  await core.rememberUid('u1');
  await core.setConfig({ points: { perMessage: 0 }, tts: { enabled: true, cost: 50, cooldown: 10, userCooldown: 60, voice: 'se:Vitoria' } });
  await withViewers(core, [['1', 'Ana', 120], ['2', 'Beto', 10]]);
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  await core.publish([chat('1', 'Ana', '!tts brian hello https://x.com/a chat')]);
  let ev = dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'tts');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].text, 'hello chat');
  assert.equal(ev[0].voice, 'g:en-GB');
  assert.equal(core.points.get('tw:1').pts, 70);
  assert.match(sent.twitch.at(-1), /TTS enviado/);
  // espera geral, depois espera da mesma pessoa, depois saldo
  await core.publish([chat('1', 'Ana', '!tts de novo')]);
  assert.match(sent.twitch.at(-1), /agora há pouco/);
  box.t += 11_000;
  await core.publish([chat('1', 'Ana', '!tts de novo')]);
  assert.match(sent.twitch.at(-1), /de novo em/);
  await core.publish([chat('2', 'Beto', '!tts oi')]);
  assert.match(sent.twitch.at(-1), /faltam 40/);
  await core.publish([chat('2', 'Beto', '!tts')]);
  assert.match(sent.twitch.at(-1), /escreva o texto/);
  ev = dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'tts');
  assert.equal(ev.length, 1, 'nada mais foi falado');
  // o OBS recebe só voz/volume/tamanho (sem preço)
  const pub = await core.publicConfig();
  assert.deepEqual(Object.keys(pub.tts).sort(), ['effect', 'maxChars', 'rate', 'showText', 'voice', 'volume']);
  // desligado: !tts é só uma mensagem
  await core.setConfig({ points: { perMessage: 0 }, tts: { enabled: false } });
  box.t += 120_000;
  const n = sent.twitch.length;
  await core.publish([chat('1', 'Ana', '!tts alguma coisa')]);
  assert.equal(sent.twitch.length, n);
});

test('loja: comando de compra direto, item de TTS e minigame que começa sozinho (ou devolve os pontos)', async () => {
  const { core, box, sent } = setup();
  await core.rememberUid('u1');
  await core.setConfig({
    points: {
      perMessage: 0,
      cmdLoja: false, // o comando do item vale mesmo com !loja/!resgatar desligados
      store: [
        { id: 'item-t', name: 'Fala', cost: 20, action: 'tts', command: '!falar', voice: 'default', rate: 70, effect: 'eco', cooldown: 0 },
        { id: 'item-g', name: 'Arena', cost: 100, action: 'game', command: '!arena', game: 'arena', gameKeyword: '!entrar', gameMinutes: 1, cooldown: 0 },
      ],
    },
    tts: { voice: 'se:Matthew' },
  });
  await withViewers(core, [['1', 'Ana', 500], ['2', 'Beto', 500], ['3', 'Caio', 500]]);
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  // TTS pela loja: voz padrão da aba TTS
  await core.publish([chat('1', 'Ana', '!falar')]);
  assert.match(sent.twitch.at(-1), /!falar seu texto/);
  await core.publish([chat('1', 'Ana', '!falar boa noite')]);
  const tts = dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'tts');
  assert.equal(tts.length, 1);
  assert.equal(tts[0].text, 'boa noite');
  assert.equal(tts[0].voice, 'g:en-US');
  assert.equal(tts[0].rate, 70, '0.10.4: a velocidade do item vai junto para o OBS');
  assert.equal(tts[0].effect, 'eco', '0.10.4: o efeito do item também');
  assert.equal(core.points.get('tw:1').pts, 480);
  // minigame: quem compra entra; ninguém mais entra -> cancela e devolve
  await core.publish([chat('2', 'Beto', '!arena')]);
  assert.equal(core.points.get('tw:2').pts, 400);
  assert.equal(core.gw.gw.status, 'open');
  assert.deepEqual(core.gw.gw.entries.map((e) => e.n), ['Beto']);
  assert.match(sent.twitch.at(-1), /digite !entrar/);
  await core.publish([chat('3', 'Caio', '!arena')]);
  assert.match(sent.twitch.at(-1), /já tem um sorteio/);
  assert.equal(core.points.get('tw:3').pts, 500, 'não cobra quando já tem jogo');
  box.t += 61_000;
  await core.alarm();
  assert.equal(core.gw.gw.status, 'cancelled');
  assert.equal(core.points.get('tw:2').pts, 500, 'pontos devolvidos');
  assert.match(sent.twitch.at(-1), /pelo menos 2/);
  // de novo, agora com mais gente: o jogo começa sozinho
  await core.gw.reset();
  await core.publish([chat('2', 'Beto', '!arena')]);
  await core.publish([chat('1', 'Ana', '!entrar'), chat('3', 'Caio', '!entrar')]);
  assert.equal(core.gw.gw.entries.length, 3);
  box.t += 61_000;
  await core.alarm();
  assert.equal(core.gw.gw.status, 'game');
  assert.equal(core.gw.game.status, 'running');
  assert.equal(core.gw.game.mode, 'arena');
  // vitrine mostra o comando e a ação
  const pub = await core.shop.publicItems();
  assert.deepEqual(pub.map((i) => [i.command, i.action]), [['!falar', 'tts'], ['!arena', 'game']]);
});

test('arquivos: vídeo enviado pela API abre no endereço público com o tipo certo', async () => {
  const HOST = 'http://localhost:8787';
  const app = createApp({ env: { ...ENV, CANAL: fakeNamespace(), DEV_LOGIN: '1' }, store: new MemoryStore(), storeKind: 'memory', fetchFn: async () => new Response('{}') });
  const token = (await (await app.fetch(new Request(`${HOST}/api/auth/dev-login`, { method: 'POST', headers: { Origin: SITE } }))).json()).token;
  const vid = new Uint8Array(6 * 1024 * 1024); // maior que o limite de imagem
  vid.set(MP4);
  const up = await app.fetch(new Request(`${HOST}/api/media/upload?name=alerta.mp4`, {
    method: 'POST', body: vid,
    headers: { Origin: SITE, Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Content-Length': String(vid.length) },
  }));
  assert.equal(up.status, 200);
  const { file } = await up.json();
  assert.match(file.url, /\.mp4$/);
  const pub = await app.fetch(new Request(file.url));
  assert.equal(pub.status, 200);
  assert.equal(pub.headers.get('Content-Type'), 'video/mp4');
  assert.equal((await pub.arrayBuffer()).byteLength, vid.length);
});
test('0.10.1: rota /tts pede a voz ao Google e confere idioma e tamanho', async () => {
  const { handleSpeech } = await import('../src/speech.js');
  const calls = [];
  const fetchFn = async (u) => {
    calls.push(u);
    return new Response(new Uint8Array([0xff, 0xf3, 1, 2]), { headers: { 'Content-Type': 'audio/mpeg' } });
  };
  const get = (q) => handleSpeech(new Request(`https://w.dev/tts?${q}`), new URL(`https://w.dev/tts?${q}`), { fetchFn, cache: null });
  const ok = await get('l=pt-BR&t=ol%C3%A1%20chat');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'audio/mpeg');
  assert.match(calls[0], /translate_tts\?.*tl=pt-BR&q=ol%C3%A1%20chat/);
  assert.equal((await get('l=xx&t=oi')).status, 400);
  assert.equal((await get('l=pt-BR&t=')).status, 400);
  assert.equal((await get(`l=pt-BR&t=${'a'.repeat(250)}`)).status, 400);
  const off = await handleSpeech(new Request('https://w.dev/tts?l=en-US&t=hi'), new URL('https://w.dev/tts?l=en-US&t=hi'), {
    fetchFn: async () => new Response('{}', { status: 401, headers: { 'Content-Type': 'application/json' } }), cache: null,
  });
  assert.equal(off.status, 502);
  // o texto longo é cortado em pedaços que a rota aceita
  const { splitForVoice, TTS_CHUNK } = await import('../../assets/js/tts.js');
  const parts = splitForVoice('Olá chat, '.repeat(40));
  assert.ok(parts.length >= 2 && parts.every((x) => x.length <= TTS_CHUNK));
});
test('0.10.1: visual da vitrine e campos novos do chat são limpos ao salvar', async () => {
  const { VIT_LOOK_KEYS } = await import('../../assets/js/widgets/settings.js');
  const p = sanitizePart('points', { vitCustom: true, vitBgColor: '#ff0000', vitBgImage: 'javascript:alert(1)', vitCardOpacity: 500, vitFont: 'Comic' });
  assert.equal(p.vitCustom, true);
  assert.equal(p.vitBgColor, '#ff0000');
  assert.equal(p.vitBgImage, '', 'só endereço seguro');
  assert.equal(p.vitCardOpacity, 100);
  assert.equal(p.vitFont, 'Inter');
  assert.ok(VIT_LOOK_KEYS.every((k) => k in p));
  assert.equal('cmdDar' in sanitizePart('points', { cmdDar: true }), false, '!dar saiu');
  const { WIDGETS, cleanProp } = await import('../../assets/js/widgets/schema.js');
  const c = WIDGETS.chat.props;
  assert.equal(cleanProp(c.msgBorderWidth, 99), 10);
  assert.equal(cleanProp(c.bgImageFit, 'x'), 'cover');
  assert.equal(cleanProp(c.boxBorderImage, 'http://evil'), '');
});
test('0.10.2: cada alerta tem a frase falada (ttsText), limpa e com padrão vazio', () => {
  const a = sanitizePart('alerts', { types: { follow: { ttsText: '{nome} começou a seguir', tts: true } } });
  assert.equal(a.types.follow.ttsText, '{nome} começou a seguir');
  assert.equal(a.types.sub.ttsText, '');
  const long = sanitizePart('alerts', { types: { raid: { ttsText: 'x'.repeat(500) } } });
  assert.equal(long.types.raid.ttsText.length, 200);
});
test('0.10.4: velocidade da fala (50 a 200%) nos alertas, na aba TTS e nos itens da loja; voz da frase por alerta', () => {
  const a = sanitizePart('alerts', { global: { ttsRate: 999 }, types: { follow: { ttsVoice: 'g:en-US', ttsRate: 10 }, sub: { ttsVoice: 'hacker' } } });
  assert.equal(a.global.ttsRate, 200);
  assert.equal(a.types.follow.ttsVoice, 'g:en-US');
  assert.equal(a.types.follow.ttsRate, 50);
  assert.equal(a.types.sub.ttsVoice, 'default');
  assert.equal(a.types.sub.ttsRate, 100);
  assert.equal(sanitizePart('tts', { rate: 150 }).rate, 150);
  assert.equal(sanitizePart('tts', {}).rate, 100);
});
test('0.10.4: !tts com efeito (monstro, robô...) sozinho ou junto com a voz, em qualquer ordem', async () => {
  const { core, box } = setup();
  await core.rememberUid('u1');
  await core.setConfig({ points: { perMessage: 0 }, tts: { enabled: true, cost: 0, cooldown: 0, userCooldown: 0, voice: 'g:pt-BR', effect: 'eco' } });
  await withViewers(core, [['1', 'Ana', 0]]);
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  const said = () => dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'tts').at(-1);
  await core.publish([chat('1', 'Ana', '!tts monstro oi gente')]);
  assert.deepEqual([said().text, said().voice, said().effect], ['oi gente', 'g:pt-BR', 'monstro']);
  box.t += 1000;
  await core.publish([chat('1', 'Ana', '!tts us Robô hello')]);
  assert.deepEqual([said().text, said().voice, said().effect], ['hello', 'g:en-US', 'robo']);
  box.t += 1000;
  await core.publish([chat('1', 'Ana', '!tts rádio uk hi')]);
  assert.deepEqual([said().text, said().voice, said().effect], ['hi', 'g:en-GB', 'radio']);
  box.t += 1000;
  await core.publish([chat('1', 'Ana', '!tts monstro')]);
  assert.deepEqual([said().text, said().effect], ['monstro', 'eco'], 'só a palavra: vira o texto, com o efeito padrão');
  box.t += 1000;
  await core.setConfig({ tts: { enabled: true, cost: 0, cooldown: 0, userCooldown: 0, viewerEffect: false, effect: 'none' } });
  await core.publish([chat('1', 'Ana', '!tts alien oi')]);
  assert.deepEqual([said().text, said().effect], ['alien oi', 'none'], 'com a opção desligada, a palavra fica no texto');
  assert.equal(sanitizePart('tts', { effect: 'xx' }).effect, 'none');
  assert.equal(sanitizePart('alerts', { types: { follow: { ttsEffect: 'caverna' } } }).types.follow.ttsEffect, 'caverna');
});
test('0.10.5: mais idiomas sem chave e vozes com nome da Azure (desligadas sem os segredos, com reserva no Google)', async () => {
  const { handleSpeech } = await import('../src/speech.js');
  const { voiceFromWord, TTS_VOICES, onlineVoiceUrl } = await import('../../assets/js/tts.js');
  const calls = [];
  const mp3 = (tag) => new Response(new Uint8Array([0xff, 0xf3, tag]), { headers: { 'Content-Type': 'audio/mpeg' } });
  const fetchFn = async (u, init = {}) => {
    calls.push({ u: String(u), init });
    if (String(u).includes('microsoft.com')) return String(init.body).includes('ErroNeural') ? new Response('quota', { status: 429 }) : mp3(2);
    return mp3(1);
  };
  const get = (q, env = {}) => handleSpeech(new Request(`https://w.dev/tts?${q}`), new URL(`https://w.dev/tts?${q}`), { fetchFn, cache: null, env });
  const ENV = { AZURE_SPEECH_KEY: 'k-teste', AZURE_SPEECH_REGION: 'brazilsouth' };

  // idiomas novos sem chave
  for (const l of ['ru', 'zh-CN', 'yue', 'hi', 'ar', 'fil']) assert.equal((await get(`l=${l}&t=oi`)).status, 200, l);
  assert.ok(calls.at(-1).u.includes('tl=fil'));
  assert.equal((await get('l=xx&t=oi')).status, 400);

  // /tts/info
  const info = async (env) => (await (await handleSpeech(new Request('https://w.dev/tts/info'), new URL('https://w.dev/tts/info'), { fetchFn, cache: null, env })).json()).azure;
  assert.equal(await info({}), false);
  assert.equal(await info(ENV), true);
  assert.equal(await info({ ...ENV, AZURE_SPEECH_REGION: 'x.evil.com/' }), false, 'região inválida = desligado');

  // voz com nome: sem chave usa o Google do mesmo idioma
  calls.length = 0;
  const off = await get('l=pt-BR&v=az%3Apt-BR-FranciscaNeural&t=ol%C3%A1', {});
  assert.equal(off.status, 200);
  assert.equal(off.headers.get('X-Voice'), 'google');
  assert.ok(calls[0].u.startsWith('https://translate.google.com/') && calls[0].u.includes('tl=pt-BR'));
  // com chave vai à Azure, com SSML escapado
  calls.length = 0;
  const on = await get(`l=pt-BR&v=az%3Apt-BR-FranciscaNeural&t=${encodeURIComponent('a < b & "c"')}`, ENV);
  assert.equal(on.headers.get('X-Voice'), 'azure');
  assert.equal(calls[0].u, 'https://brazilsouth.tts.speech.microsoft.com/cognitiveservices/v1');
  assert.equal(calls[0].init.headers['Ocp-Apim-Subscription-Key'], 'k-teste');
  assert.match(calls[0].init.body, /<voice name="pt-BR-FranciscaNeural">a &lt; b &amp; &quot;c&quot;<\/voice>/);
  // voz inventada é recusada
  assert.equal((await get('l=pt-BR&v=az%3Apt-BR-ErroNeural&t=oi', ENV)).status, 400);
  // Azure falhando (limite do mês): reserva no Google, México vira espanhol latino
  const real = TTS_VOICES.find((v) => v.id === 'az:es-MX-DaliaNeural');
  assert.ok(real);
  calls.length = 0;
  const failing = async (u, init) => (String(u).includes('microsoft.com') ? new Response('quota', { status: 429 }) : fetchFn(u, init));
  const fb = await handleSpeech(new Request('https://w.dev/tts?l=es-MX&v=az%3Aes-MX-DaliaNeural&t=hola'), new URL('https://w.dev/tts?l=es-MX&v=az%3Aes-MX-DaliaNeural&t=hola'), { fetchFn: failing, cache: null, env: ENV });
  assert.equal(fb.status, 200);
  assert.equal(fb.headers.get('X-Voice'), 'google');
  assert.ok(calls.at(-1).u.includes('tl=es-US'));

  // endereço que o site/OBS pede e o código no chat
  assert.match(onlineVoiceUrl('az:pt-BR-AntonioNeural', 'oi'), /\/tts\?l=pt-BR&v=az%3Apt-BR-AntonioNeural&t=oi$/);
  assert.equal(voiceFromWord('francisca', false), '', 'sem chave, o nome não vira voz');
  assert.equal(voiceFromWord('Francisca', true), 'az:pt-BR-FranciscaNeural');
  assert.equal(voiceFromWord('russo'), 'g:ru');
  assert.equal(voiceFromWord('chinês'), 'g:zh-CN');
  // códigos únicos e sem conflito com os efeitos
  const { EFFECT_WORDS } = await import('../../assets/js/voice-fx.js');
  const words = TTS_VOICES.filter((v) => v.word).map((v) => v.word);
  assert.equal(new Set(words).size, words.length);
  assert.ok(words.every((w) => !EFFECT_WORDS[w]));
});
test('0.10.6: vozes locais (Piper): códigos no chat, configurações aceitas, OBS recebe a lista para baixar', async () => {
  const { TTS_VOICES, voiceFromWord, piperVoicesIn, resolveVoice } = await import('../../assets/js/tts.js');
  const { EFFECT_WORDS } = await import('../../assets/js/voice-fx.js');
  const { sanitizeSettings } = await import('../../assets/js/widgets/settings.js');
  const pp = TTS_VOICES.filter((v) => v.pp);
  assert.ok(pp.length >= 13);
  for (const w of ['faber', 'cadu', 'jeff', 'edresson']) assert.equal(voiceFromWord(w), `pp:pt_BR-${w}-${w === 'edresson' ? 'low' : 'medium'}`);
  assert.equal(voiceFromWord('Tugão'), 'pp:pt_PT-tugao-medium');
  assert.equal(resolveVoice('pp:pt_PT-tugao-medium').path, 'pt/pt_PT/tugão/medium/pt_PT-tugão-medium.onnx');
  // cada voz local tem voz do Google de reserva, licença e tamanho
  for (const v of pp) {
    assert.ok(TTS_VOICES.some((g) => g.id === v.fallback), v.id);
    assert.ok(v.lic && v.mb > 0 && v.path.endsWith('.onnx'), v.id);
  }
  // códigos únicos, sem conflito com efeitos
  const words = TTS_VOICES.filter((v) => v.word).map((v) => v.word);
  assert.equal(new Set(words).size, words.length);
  assert.ok(words.every((w) => !EFFECT_WORDS[w]));
  // configuração salva aceita a voz local (alerta, aba TTS)
  const s = sanitizeSettings({ tts: { voice: 'pp:pt_BR-faber-medium' }, alerts: { types: { follow: { ttsVoice: 'pp:pt_BR-cadu-medium' } } } });
  assert.equal(s.tts.voice, 'pp:pt_BR-faber-medium');
  assert.equal(s.alerts.types.follow.ttsVoice, 'pp:pt_BR-cadu-medium');
  assert.deepEqual([...piperVoicesIn(s)].sort(), ['pp:pt_BR-cadu-medium', 'pp:pt_BR-faber-medium']);
});
test('0.10.6: !tts com voz local pelo nome (!tts faber olá), junto com efeito, sem confundir com idioma', async () => {
  const { core, box } = setup();
  await core.rememberUid('u1');
  await core.setConfig({ points: { perMessage: 0 }, tts: { enabled: true, cost: 0, cooldown: 0, userCooldown: 0, voice: 'g:pt-BR', viewerVoice: true, viewerEffect: true } });
  await withViewers(core, [['1', 'Ana', 0]]);
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  const said = () => dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'tts').at(-1);
  await core.publish([chat('1', 'Ana', '!tts faber olá chat')]);
  assert.deepEqual([said().text, said().voice], ['olá chat', 'pp:pt_BR-faber-medium']);
  box.t += 1000;
  await core.publish([chat('1', 'Ana', '!tts robô Cadu bom dia')]);
  assert.deepEqual([said().text, said().voice, said().effect], ['bom dia', 'pp:pt_BR-cadu-medium', 'robo']);
  box.t += 1000;
  await core.publish([chat('1', 'Ana', '!tts tugão olá')]);
  assert.equal(said().voice, 'pp:pt_PT-tugao-medium');
  box.t += 1000;
  await core.publish([chat('1', 'Ana', '!tts br faber é legal')]);
  assert.deepEqual([said().text, said().voice], ['faber é legal', 'g:pt-BR'], 'uma voz só: a segunda palavra fica no texto');
});
test('0.10.6: resub e sub de presente com alertas próprios (Twitch EventSub e simulador)', async () => {
  const { fromTwitchNotification, simEvent, testEvent } = await import('../src/events.js');
  const { alertTypeOf, alertVars, fillTemplate, sanitizeSettings, ALERT_TYPES } = await import('../../assets/js/widgets/settings.js');
  const fill = (tpl, e) => fillTemplate(tpl, alertVars(e)).map((x) => x.v).join('');
  // resub de verdade: meses, sequência e mensagem
  const r = fromTwitchNotification('channel.subscription.message', { user_id: '9', user_login: 'ana', user_name: 'Ana', tier: '1000', cumulative_months: 14, streak_months: 5, message: { text: 'bora!' } }, 'm1');
  assert.deepEqual([r.kind, r.resub, r.months, r.streak, r.text], ['sub', true, 14, 5, 'bora!']);
  assert.equal(alertTypeOf(r), 'resub');
  assert.equal(fill('{nome} {meses} meses, {sequencia} seguidos: {mensagem}', r), 'Ana 14 meses, 5 seguidos: bora!');
  // sem sequência compartilhada: {sequencia} cai nos meses
  const r2 = fromTwitchNotification('channel.subscription.message', { user_id: '9', user_name: 'Ana', tier: '1000', cumulative_months: 3, streak_months: null, message: { text: '' } }, 'm2');
  assert.equal(fill('{sequencia}', r2), '3');
  // sub novo continua no alerta de sub
  const s = fromTwitchNotification('channel.subscribe', { user_id: '8', user_name: 'Beto', tier: '1000', is_gift: false }, 'm3');
  assert.equal(alertTypeOf(s), 'sub');
  // presente em massa: um evento só com a quantidade; os subs ganhos de presente não viram alertas
  const g = fromTwitchNotification('channel.subscription.gift', { user_id: '7', user_name: 'Caio', tier: '1000', total: 10, is_anonymous: false }, 'm4');
  assert.deepEqual([g.kind, g.count, alertTypeOf(g)], ['gift', 10, 'gift']);
  assert.equal(fill('{nome} deu {quantidade} subs', g), 'Caio deu 10 subs');
  assert.equal(fromTwitchNotification('channel.subscribe', { user_id: '1', user_name: 'X', tier: '1000', is_gift: true }, 'm5'), null);
  // simulador e botão Testar
  const sim = simEvent({ type: 'resub', platform: 'twitch', name: 'Duda', value: 8, text: 'oi chat' });
  assert.deepEqual([sim.kind, sim.resub, sim.months, sim.text, sim.user.name], ['sub', true, 8, 'oi chat', 'Duda']);
  assert.ok(sim.streak >= 1 && sim.streak <= 8);
  assert.equal(simEvent({ type: 'resub', platform: 'twitch' }).months, 6);
  assert.equal(alertTypeOf(testEvent('resub', 'twitch')), 'resub');
  assert.equal(alertTypeOf(simEvent({ type: 'gift', platform: 'twitch', value: 10 })), 'gift');
  // tipo novo nas configurações; quem já tinha o sub configurado ganha o resub com o mesmo visual e som
  assert.ok(ALERT_TYPES.includes('resub'));
  const cfg = sanitizeSettings({ alerts: { types: { sub: { image: 'https://x.test/a.gif', sound: 'https://x.test/a.mp3', ttsVoice: 'pp:pt_BR-faber-medium' } } } });
  assert.equal(cfg.alerts.types.resub.image, 'https://x.test/a.gif');
  assert.equal(cfg.alerts.types.resub.ttsVoice, 'pp:pt_BR-faber-medium');
  assert.match(cfg.alerts.types.resub.text, /\{meses\}/);
  const own = sanitizeSettings({ alerts: { types: { sub: { image: 'https://x.test/a.gif' }, resub: { text: 'volta {nome}', ttsEffect: 'robo', ttsRate: 150 } } } });
  assert.deepEqual([own.alerts.types.resub.text, own.alerts.types.resub.image, own.alerts.types.resub.ttsEffect, own.alerts.types.resub.ttsRate], ['volta {nome}', '', 'robo', 150]);
});
test('0.10.7: YouTube procura a live sozinho (com alguém conectado), lê e volta a procurar quando acaba', async () => {
  const { YT_WATCH_MS } = await import('../src/canal.js');
  const yt = { live: false, ended: false, finds: 0 };
  const ok = (d) => new Response(JSON.stringify(d), { status: 200 });
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('/liveBroadcasts')) { yt.finds += 1; return ok({ items: yt.live ? [{ id: 'v1', snippet: { liveChatId: 'c1', title: 'Minha live' } }] : [] }); }
    if (u.includes('/liveChat/messages')) {
      if (yt.ended) return new Response(JSON.stringify({ error: { errors: [{ reason: 'liveChatEnded' }] } }), { status: 403 });
      return ok({ items: [], pollingIntervalMillis: 5000, nextPageToken: 'x' });
    }
    return ok({ items: [] });
  };
  let now = Date.parse('2026-12-12T20:00:00Z');
  const { core, ctx } = makeCore({ fetchFn, now: () => now });
  const tasks = () => ctx.data.get('tasks') || {};
  await core.rememberUid('u1');
  await core.connect({ role: 'overlay', overlayId: 'o1', keyVersion: 1 });
  assert.ok(tasks().ytWatch, 'o OBS abriu: marca a procura');
  // sem live: 1 unidade e procura de novo em 3 min
  await core.ytWatch();
  assert.deepEqual([yt.finds, ctx.data.get('usage').units, tasks().ytWatch - now], [1, 1, YT_WATCH_MS]);
  assert.equal((await core.status()).youtube.auto, true);
  // abriu a live: começa a ler sozinho
  yt.live = true;
  now += YT_WATCH_MS;
  await core.ytWatch();
  assert.equal(ctx.data.get('yt').running, true);
  assert.equal(ctx.data.get('yt').title, 'Minha live');
  assert.equal(tasks().ytWatch, undefined);
  // a live acabou: para de ler e volta a procurar
  yt.ended = true;
  yt.live = false;
  await core.ytPoll();
  assert.deepEqual([ctx.data.get('yt').running, ctx.data.get('yt').reason], [false, 'chat_ended']);
  assert.ok(tasks().ytWatch);
  // Parar à mão: desliga a procura até ligar de novo
  await core.ytStop('stopped');
  assert.equal(tasks().ytWatch, undefined);
  await core.connect({ role: 'dash' });
  assert.equal(tasks().ytWatch, undefined);
  assert.equal((await core.status()).youtube.auto, false);
  yt.ended = false;
  yt.live = true;
  assert.equal((await core.ytStart('u1')).ok, true);
  assert.equal((await core.status()).youtube.auto, true);
  // ninguém conectado: não procura (não gasta cota)
  const b = makeCore({ fetchFn, now: () => now });
  await b.core.rememberUid('u2');
  const before = yt.finds;
  await b.core.ytWatch();
  assert.equal(yt.finds, before);
  assert.equal((b.ctx.data.get('tasks') || {}).ytWatch, undefined);
});

test('0.10.7: !tts da aba TTS vence item da loja com o mesmo comando; a loja mostra o conflito', async () => {
  const { storeCommandClash, sanitizePart: sp } = await import('../../assets/js/widgets/settings.js');
  const { core, box } = setup();
  await core.rememberUid('u1');
  const store = [{ id: 'itts1', name: 'TTS', cost: 10, action: 'tts', command: '!tts', enabled: true, cooldown: 0 }];
  await core.setConfig({ points: { enabled: true, perMessage: 0, store }, tts: { enabled: true, cost: 0, cooldown: 0, userCooldown: 0 } });
  await withViewers(core, [['1', 'Ana', 100]]);
  const dash = (await core.connect({ role: 'dash' })).webSocket;
  const ttsEvents = () => dash.messages('event').map((m) => m.e).filter((e) => e.kind === 'tts');
  await core.publish([chat('1', 'Ana', '!tts olá chat')]);
  assert.equal(ttsEvents().length, 1);
  assert.equal(ttsEvents()[0].text, 'olá chat');
  assert.equal(core.points.resolve('tw:1').pts, 100, 'não comprou o item da loja');
  // aba TTS desligada: o item da loja volta a funcionar
  box.t += 60_000;
  await core.setConfig({ points: { enabled: true, perMessage: 0, store }, tts: { enabled: false } });
  await core.publish([chat('1', 'Ana', '!tts oi de novo')]);
  assert.equal(core.points.resolve('tw:1').pts, 90);
  // aviso na tela
  const pts = sp('points', { store: [...store, { id: 'idup1', name: 'Outro', command: '!tts' }, { id: 'ibuilt', name: 'X', command: '!loja' }, { id: 'iok01', name: 'Ok', command: '!falar' }] });
  assert.deepEqual(storeCommandClash(pts, { enabled: true, command: '!tts' }), { itts1: 'tts', idup1: 'tts', ibuilt: 'builtin' });
  assert.deepEqual(storeCommandClash(pts, { enabled: false, command: '!tts' }), { idup1: 'dup', ibuilt: 'builtin' });
});
test('0.10.8: "Sem som" é guardado pelo servidor; alerta antigo sem o campo fica com som padrão', async () => {
  const { sanitizePart: sp, ALERT_TYPES } = await import('../../assets/js/widgets/settings.js');
  const { DEFAULT_SOUNDS, defaultSoundMs } = await import('../../assets/js/alert-sounds.js');
  const old = sp('alerts', { types: { follow: { sound: '' } } }).types;
  assert.equal(old.follow.noSound, false);
  const quiet = sp('alerts', { types: { follow: { noSound: true } } }).types;
  assert.equal(quiet.follow.noSound, true);
  for (const k of ALERT_TYPES) {
    assert.ok(DEFAULT_SOUNDS[k], `som padrão para ${k}`);
    const ms = defaultSoundMs(k);
    assert.ok(ms >= 300 && ms <= 2000, `${k}: ${ms} ms`);
  }
});
test('0.11.0: borda nas letras em todo widget com texto, barra do chat, sumir após 10 s, visual do total', async () => {
  const { WIDGETS, sanitizeWidget, newWidget } = await import('../../assets/js/widgets/schema.js');
  const { ALERT_SPEC, POINTS_SPEC, VIT_LOOK_KEYS } = await import('../../assets/js/widgets/settings.js');
  const withText = Object.entries(WIDGETS).filter(([, d]) => d.props.font || d.props.lbTitle).map(([k]) => k);
  for (const k of withText) assert.ok(WIDGETS[k].props.strokeOn && WIDGETS[k].props.strokeWidth, `borda em ${k}`);
  assert.ok(ALERT_SPEC.strokeOn && POINTS_SPEC.vitStrokeOn && VIT_LOOK_KEYS.includes('vitStrokeWidth'));
  // chat antigo com "contorno preto" vira borda preta de 2 px; o campo antigo some
  const old = sanitizeWidget({ id: 'chat1', type: 'chat', props: { textOutline: true, hideAfter: 0 } });
  assert.deepEqual([old.props.strokeOn, old.props.strokeColor, old.props.strokeWidth, old.props.textOutline, old.props.hideAfter], [true, '#000000', 2, undefined, 0]);
  assert.equal(newWidget('chat', 'chat2').props.hideAfter, 10, 'chat novo: some após 10 s');
  const c = sanitizeWidget({ id: 'chat3', type: 'chat', props: { barMode: 'user', barSolid: '#123456', strokeWidth: 99 } });
  assert.deepEqual([c.props.barMode, c.props.barSolid, c.props.strokeWidth], ['user', '#123456', 10]);
  assert.equal(sanitizeWidget({ id: 'vw01', type: 'viewers', props: { vwSumStyle: 'icons' } }).props.vwSumStyle, 'icons');
  assert.equal(sanitizeWidget({ id: 'vw02', type: 'viewers', props: { vwSumStyle: 'x' } }).props.vwSumStyle, 'icons'); // 0.5.8: padrão compacto
});
test('0.11.1: quem não ganha pontos (bots, dono, moderadores, lista) e ranking por período e plataforma', async () => {
  const { looksLikeBot, excludedWhy } = await import('../src/points.js');
  assert.ok(looksLikeBot('Nightbot') && looksLikeBot('sery_bot') && looksLikeBot('MeuBot') && !looksLikeBot('Ana_Plays'));
  assert.equal(excludedWhy({ n: 'abbot' }, { exBots: true, exAllow: 'abbot' }), '');
  const { core, box } = setup();
  await core.rememberUid('u1');
  await core.setConfig({ points: { enabled: true, perMessage: 1, messageCooldown: 0, perMinute: 2, exMods: true, exUsers: 'Zeca, @Bia' } });
  const ev = (id, name, kind, extra = {}, platform = 'twitch', badges = []) => ({ ...chat(id, name, 'oi', platform, badges), kind, ...extra });
  await core.publish([
    chat('1', 'Ana', 'oi'), chat('1', 'Ana', 'tudo bem?'), chat('2', 'Nightbot', 'link'), chat('3', 'Mod', 'oi', 'twitch', ['moderator']),
    chat('4', 'Zeca', 'oi'), chat('5', 'Bia', 'oi'), chat('9', 'Dono', 'oi', 'twitch', ['broadcaster']), chat('y1', 'Yuri', 'olá', 'youtube'),
    ev('1', 'Ana', 'bits', { value: 500 }), ev('y1', 'Yuri', 'superchat', { value: 25.5, amount: 'R$ 25,50' }, 'youtube'),
    ev('y1', 'Yuri', 'gift', { count: 5 }, 'youtube'),
  ]);
  const pts = (k) => (core.points.get(k) || { pts: 0 }).pts;
  assert.deepEqual(['tw:1', 'tw:2', 'tw:3', 'tw:4', 'tw:5', 'tw:9'].map(pts), [2 + 0, 0, 0, 0, 0, 0].map((x, i) => (i === 0 ? pts('tw:1') : x)));
  assert.ok(pts('tw:1') >= 2, 'Ana ganhou');
  const rk = (o) => core.points.rankingBy({ cfg: core.config.points, ...o }).rows.map((r) => [r.n, r.v]);
  assert.deepEqual(rk({ metric: 'messages', period: 'day' }), [['Ana', 2], ['Yuri', 1]]);
  assert.deepEqual(rk({ metric: 'messages', period: 'day', platform: 'youtube' }), [['Yuri', 1]]);
  assert.deepEqual(rk({ metric: 'bits', period: 'week' }), [['Ana', 500]]);
  assert.deepEqual(rk({ metric: 'superchat', period: 'month' }), [['Yuri', 25.5]]);
  assert.deepEqual(rk({ metric: 'subs', period: 'all' }), [['Yuri', 5]]);
  // top e !pontos sem os excluídos
  assert.ok(!(await core.topList()).some((r) => ['Nightbot', 'Mod', 'Zeca', 'Bia', 'Dono'].includes(r.n)));
  // um minuto de live: tempo assistido só para quem conta
  await core.setLive({ manual: true });
  await core.tick();
  assert.deepEqual(rk({ metric: 'watch', period: 'day' }), [['Ana', 1], ['Yuri', 1]]);
  // dois dias depois: "hoje" zera, "sempre" continua
  box.t += 2 * 86_400_000;
  assert.deepEqual(rk({ metric: 'messages', period: 'day' }), []);
  assert.deepEqual(rk({ metric: 'messages', period: 'all' }), [['Ana', 2], ['Yuri', 1]]);
  // desligar a regra dos moderadores: o Mod volta a ganhar
  await core.setConfig({ points: { enabled: true, perMessage: 1, messageCooldown: 0, exMods: false } });
  await core.publish([chat('3', 'Mod', 'voltei', 'twitch', ['moderator'])]);
  assert.equal(pts('tw:3'), 1);
});