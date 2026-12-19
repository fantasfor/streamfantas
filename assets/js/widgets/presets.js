// 0.5.4: pacote "Pirâmide Azul" (modelos prontos no editor). As imagens são de tools/gerar_overlays_piramide.py
// (assets/img/overlays/piramide/) e as posições daqui batem com o LAYOUT de lá: mudou lá, mude aqui.
// Criados pelo editor como overlay em branco + salvar (o servidor não precisa conhecer estes modelos).
import { newWidget } from './schema.js';

export const PRESETS = ['pyr-game', 'pyr-cam', 'pyr-start', 'pyr-end'];

const CYAN = '#22d3ee';
const BLUE = '#3b82f6';
const NAVY = '#040a18';
const WHITE = '#e6f6ff';

function img(file) {
  // endereço completo (o overlay no OBS e o servidor só aceitam https; em teste local, http://localhost)
  return new URL(`assets/img/overlays/piramide/${file}?v=1`, document.baseURI).toString();
}

function w(type, id, name, x, y, width, height, props = {}) {
  const base = newWidget(type, id);
  return { ...base, name, x, y, w: width, h: height, props: { ...base.props, ...props } };
}

const frameImg = (file) => w('image', 'pyrbg1', 'Fundo Pirâmide', 0, 0, 1920, 1080, { url: img(file), fit: 'fill' });

const chatLook = (fontSize = 20) => ({
  font: 'Inter', fontSize, textColor: '#ffffff', msgBgColor: NAVY, msgBgOpacity: 55, bgOpacity: 0,
  barMode: 'platform', barTwitch: CYAN, barYoutube: BLUE, radius: 4, hideAfter: 0, maxMessages: 14,
});

const tabText = (x, y) => w('text', 'pyrtab1', 'Título do chat', x, y, 170, 36, {
  text: 'CHAT', font: 'Cinzel', fontSize: 22, color: CYAN, bold: true, align: 'center', shadow: true,
});

const alertBox = (x, y) => w('alert', 'pyralert1', 'Alertas', x, y, 900, 420);

const bigTitle = (text, sub) => [
  w('text', 'pyrtitle1', 'Título', 60, 790, 1240, 110, {
    text, font: 'Cinzel', fontSize: 76, color: WHITE, bold: true, align: 'center', shadow: true,
    strokeOn: true, strokeColor: '#0a3a66', strokeWidth: 3,
  }),
  w('text', 'pyrsub1', 'Subtítulo', 60, 905, 1240, 60, {
    text: sub, font: 'Inter', fontSize: 32, color: CYAN, bold: false, align: 'center', shadow: true,
  }),
];

/** Widgets de cada modelo (o nome do overlay vem de ed.tpl.<modelo> no i18n). */
export function presetWidgets(kind) {
  if (kind === 'pyr-game') {
    // jogando: webcam no canto de cima à direita (buraco 432x243 em 1452,36), chat embaixo dela
    return [
      frameImg('jogo.png'),
      tabText(1462, 302),
      w('chat', 'pyrchat1', 'Chat', 1462, 356, 412, 570, chatLook(19)),
      w('lastFollow', 'pyrfol1', 'Último seguidor', 96, 986, 540, 56, {
        lbLayout: 'inline', fontSize: 26, color: '#ffffff', accentColor: CYAN, bgOpacity: 0, radius: 0,
      }),
      alertBox(510, 70),
    ];
  }
  if (kind === 'pyr-cam') {
    // só webcam e chat: webcam grande (buraco 1260x709 em 60,150) e chat à direita
    return [
      frameImg('webcam.png'),
      w('text', 'pyrname1', 'Nome do canal', 60, 30, 900, 90, {
        text: 'FANTASFOR', font: 'Cinzel', fontSize: 64, color: WHITE, bold: true, align: 'left', shadow: true,
        strokeOn: true, strokeColor: '#0a3a66', strokeWidth: 3,
      }),
      tabText(1370, 106),
      w('chat', 'pyrchat1', 'Chat', 1370, 160, 480, 690, chatLook(21)),
      w('ticker', 'pyrtick1', 'Letreiro', 0, 960, 1920, 60, {
        text: 'Bem-vindos à live! Sigam o canal e digitem !pontos no chat.', font: 'Barlow Condensed', fontSize: 34,
        color: WHITE, bgColor: NAVY, bgOpacity: 75,
      }),
      alertBox(240, 300),
    ];
  }
  if (kind === 'pyr-start' || kind === 'pyr-end') {
    const start = kind === 'pyr-start';
    return [
      frameImg('tela.png'),
      ...bigTitle(start ? 'A LIVE JÁ VAI COMEÇAR' : 'OBRIGADO POR ASSISTIR',
        start ? 'Pegue sua bebida e chegue mais. Já começamos!' : 'Até a próxima live! Siga o canal para ser avisado.'),
      tabText(1370, 106),
      w('chat', 'pyrchat1', 'Chat', 1370, 160, 480, 760, chatLook(21)),
      alertBox(210, 40),
    ];
  }
  if (PARCH.includes(kind)) return parchWidgets(kind);
  return [];
}

// ---------------------------------------------------------------- 0.5.5: pacote "Pergaminho Fantasfor"
// Visual do logo do Fantasfor: papel antigo queimado, fogo de tinta, dragão vermelho (tools/gerar_overlays_pergaminho.py).
export const PARCH = ['parch-game', 'parch-cam', 'parch-start', 'parch-end'];

const INKC = '#2a1a0e';
const BLOOD = '#8a1214';
const pimg = (file) => new URL(`assets/img/overlays/pergaminho/${file}?v=1`, document.baseURI).toString();
const pFrame = (file) => w('image', 'parbg1', 'Fundo Pergaminho', 0, 0, 1920, 1080, { url: pimg(file), fit: 'fill' });
const pLogo = (x, y, size) => w('image', 'parlogo1', 'Logo Fantasfor', x, y, size, size, { url: pimg('logo-f.png'), fit: 'contain' });
const pChat = (fontSize = 20) => ({
  font: 'Inter', fontSize, textColor: '#fff6e6', msgBgColor: '#24160b', msgBgOpacity: 78, bgOpacity: 0,
  barMode: 'platform', radius: 4, hideAfter: 0, maxMessages: 14, nameColorMode: 'user',
});
const pTab = (x, y) => w('text', 'partab1', 'Título do chat', x, y, 190, 50, {
  text: 'CHAT', font: 'Cinzel', fontSize: 24, color: INKC, bold: true, align: 'center', shadow: false,
});
const pAlert = (x, y) => w('alert', 'paralert1', 'Alertas', x, y, 900, 420);

function parchWidgets(kind) {
  if (kind === 'parch-game') {
    // jogando: webcam no canto (buraco 432x243 em 1452,36), chat no papel embaixo, faixa com o último seguidor
    return [
      pFrame('jogo.png'),
      pTab(1458, 282),
      w('chat', 'parchat1', 'Chat', 1462, 356, 412, 570, pChat(19)),
      pLogo(28, 958, 110),
      w('lastFollow', 'parfol1', 'Último seguidor', 140, 988, 520, 52, {
        lbLayout: 'inline', font: 'Cinzel', fontSize: 24, color: INKC, accentColor: BLOOD, bgOpacity: 0, radius: 0, shadow: false,
      }),
      pAlert(510, 70),
    ];
  }
  if (kind === 'parch-cam') {
    // webcam grande (buraco 1260x709 em 60,150) e chat no papel à direita
    return [
      pFrame('webcam.png'),
      pLogo(40, 14, 120),
      w('text', 'parname1', 'Nome do canal', 170, 36, 800, 90, {
        text: 'FANTASFOR', font: 'Cinzel', fontSize: 64, color: INKC, bold: true, align: 'left', shadow: false,
      }),
      pTab(1366, 86),
      w('chat', 'parchat1', 'Chat', 1370, 160, 480, 690, pChat(21)),
      w('ticker', 'partick1', 'Letreiro', 0, 975, 1920, 56, {
        text: 'Bem-vindos à live! Sigam o canal e digitem !pontos no chat.', font: 'Cinzel', fontSize: 30,
        color: '#fff6e6', bgColor: '#24160b', bgOpacity: 70,
      }),
      pAlert(240, 300),
    ];
  }
  if (kind === 'parch-start' || kind === 'parch-end') {
    const start = kind === 'parch-start';
    return [
      pFrame('tela.png'),
      pLogo(460, 300, 400),
      w('text', 'partitle1', 'Título', 60, 790, 1240, 110, {
        text: start ? 'A LIVE JÁ VAI COMEÇAR' : 'OBRIGADO POR ASSISTIR', font: 'Cinzel', fontSize: 76, color: INKC,
        bold: true, align: 'center', shadow: false,
      }),
      w('text', 'parsub1', 'Subtítulo', 60, 905, 1240, 60, {
        text: start ? 'Pegue sua bebida e chegue mais. Já começamos!' : 'Até a próxima live! Siga o canal para ser avisado.',
        font: 'Cinzel', fontSize: 32, color: BLOOD, bold: true, align: 'center', shadow: false,
      }),
      pTab(1366, 86),
      w('chat', 'parchat1', 'Chat', 1370, 160, 480, 760, pChat(21)),
      pAlert(210, 40),
    ];
  }
  return [];
}
