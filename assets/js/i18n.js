// Idioma do site (PT/EN), no mesmo formato das wikis.
// - Textos fixos das páginas: atributos data-i18n, data-i18n-html, data-i18n-placeholder, data-i18n-title, data-i18n-aria
// - Textos gerados pelo JS: t('chave', { n: 3 })
// - Blocos longos (privacidade): <div data-lang-block="pt"> e <div data-lang-block="en">

import { PT as FASE2_PT, EN as FASE2_EN } from './strings-fase2.js';
import { PT as FASE3_PT, EN as FASE3_EN } from './strings-fase3.js';
import { PT as FASE4_PT, EN as FASE4_EN } from './strings-fase4.js';
import { PT as FASE5_PT, EN as FASE5_EN } from './strings-fase5.js';
import { PT as FASE6_PT, EN as FASE6_EN } from './strings-fase6.js';
import { PT as GAMES7_PT, EN as GAMES7_EN } from './strings-fase7-games.js';
import { PT as TOOLS7_PT, EN as TOOLS7_EN } from './strings-fase7-tools.js';
import { PT as FASE8_PT, EN as FASE8_EN } from './strings-fase8.js';
import { PT as FASE9_PT, EN as FASE9_EN } from './strings-fase9.js';
import { PT as FASE10_PT, EN as FASE10_EN } from './strings-fase10.js';
import { PT as FASE10B_PT, EN as FASE10B_EN } from './strings-fase10b.js'; // 0.10.1
import { PT as FASE10C_PT, EN as FASE10C_EN } from './strings-fase10c.js'; // 0.10.2
import { PT as FASE10D_PT, EN as FASE10D_EN } from './strings-fase10d.js'; // 0.10.4

const STORAGE_KEY = 'site_lang';
const SUPPORTED = ['pt', 'en'];

const STRINGS = {
  pt: {
    'site.tagline': 'Overlay para lives',
    'site.otherWikis': 'Outros sites Fantasfor',
    'site.sbCollapse': 'Recolher a barra lateral',
    'site.sbExpand': 'Expandir a barra lateral',
    'site.lang': 'Idioma',
    'site.menu': 'Menu',
    'site.loading': 'Carregando...',

    'nav.start': 'Início',
    'nav.home': 'Página inicial',
    'nav.dashboard': 'Painel',
    'nav.live': 'Ao vivo',
    'nav.multichat': 'Multichat',
    'nav.alerts': 'Alertas',
    'nav.goals': 'Metas',
    'nav.overlays': 'Overlays',
    'nav.editor': 'Editor de overlays',
    'nav.viewers': 'Espectadores',
    'nav.points': 'Pontos',
    'nav.giveaway': 'Sorteio',
    'nav.minigames': 'Sorteio com minigame',
    'nav.more': 'Mais',
    'nav.extras': 'Mais recursos',
    'nav.privacy': 'Privacidade',
    'nav.soon': 'em breve',

    'account.login': 'Entrar',
    'account.logout': 'Sair',
    'account.offline': 'servidor fora do ar',
    'account.loading': 'carregando...',
    'account.open': 'abrir o painel',

    'footer.copyright': '© {year} StreamFantas — feito por Fantasfor',
    'footer.rights': 'Twitch e YouTube são marcas de seus donos. Este site não é afiliado à Twitch nem ao Google.',

    'home.welcome': 'Bem-vindo ao',
    'home.subtitle': 'Uma plataforma de overlays para lives da Twitch e do YouTube ao mesmo tempo: chat das duas juntas, alertas, metas, pontos para os espectadores e sorteios com minigames no OBS.',
    'home.startTitle': 'Comece agora',
    'home.startText': 'Entre com a Twitch ou com o YouTube. Depois vincule a outra conta no Painel.',
    'home.loginTwitch': 'Entrar com Twitch',
    'home.loginYoutube': 'Entrar com YouTube',
    'home.openDash': 'Abrir o painel',
    'home.hello': 'Olá, {name}!',
    'home.quickNav': 'Seções do site',
    'home.step1.title': 'Entre e vincule',
    'home.step1.text': 'Entre com a Twitch ou o YouTube e vincule as duas contas no mesmo perfil.',
    'home.step2.title': 'Monte seus overlays',
    'home.step2.text': 'Escolha chat, alertas, metas e sorteios e ajuste o visual no editor.',
    'home.step3.title': 'Cole no OBS',
    'home.step3.text': 'Cada overlay tem uma URL secreta para usar como fonte de navegador no OBS.',
    'home.updates': 'Notas de Atualização do Site',
    'home.notesTitle': 'Novidades',
    'home.notes.added': 'Adicionado',
    'home.notes.changed': 'Modificado',
    'home.notes.fixed': 'Corrigido',
    'home.notesMore': 'Mostrar mais',
    'home.notesLess': 'Mostrar menos',
    'home.notesNone': 'Nenhuma nota ainda.',
    'home.notesError': 'Não foi possível carregar as notas.',

    'login.title': 'Entrar',
    'login.lead': 'Use a sua conta da Twitch ou do YouTube. Não pedimos senha: o login é feito na própria Twitch ou no Google.',
    'login.twitch': 'Entrar com Twitch',
    'login.youtube': 'Entrar com YouTube (Google)',
    'login.small': 'Já entrou antes com a outra plataforma? Entre com ela e vincule esta no Painel, para tudo ficar no mesmo perfil.',
    'login.whatTitle': 'O que o site pode ver',
    'login.what1': 'Twitch: só o seu nome, login e foto. Nenhuma permissão extra agora.',
    'login.what2': 'YouTube: seu nome, foto e qual é o seu canal (somente leitura). Não pedimos e-mail.',
    'login.what3': 'Permissões de chat, alertas e pontos só são pedidas quando você liga cada recurso (ex.: "Autorizar chat da Twitch" no Multichat).',
    'login.what4': 'Os tokens ficam só no servidor, cifrados. Você pode desvincular ou excluir tudo no Painel.',
    'login.working': 'Concluindo o login...',
    'login.linking': 'Concluindo o vínculo...',
    'login.redirecting': 'Abrindo a {p}...',
    'login.linked': 'Conta do {p} vinculada!',
    'login.privacy': 'Ao entrar, você concorda com a página de Privacidade.',

    'dash.title': 'Painel',
    'dash.since': 'Perfil criado em {date}',
    'dash.accounts': 'Contas vinculadas',
    'dash.accountsLead': 'Vincule a Twitch e o YouTube no mesmo perfil para usar o multichat e os alertas das duas.',
    'dash.notLinked': 'Não vinculada',
    'dash.link': 'Vincular',
    'dash.unlink': 'Desvincular',
    'dash.unlinkConfirm': 'Desvincular a conta do {p}? O acesso do site a ela será revogado.',
    'dash.unlinked': 'Conta do {p} desvinculada.',
    'dash.channel': 'Canal: {c}',
    'dash.noChannel': 'Sem canal do YouTube nesta conta Google',
    'dash.modules': 'Recursos',
    'dash.modulesLead': 'Vão chegando por fases. Os marcados "em breve" ainda não estão prontos.',
    'dash.logout': 'Sair',
    'dash.dangerTitle': 'Excluir minha conta',
    'dash.dangerText': 'Apaga o seu perfil, os vínculos, os tokens e todas as sessões, e revoga o acesso do site na Twitch e no Google. Não dá para desfazer.',
    'dash.dangerType': 'Digite EXCLUIR para confirmar:',
    'dash.dangerBtn': 'Excluir tudo',
    'dash.deleted': 'Conta excluída.',
    'dash.needLogin': 'Entre para ver o seu painel.',

    'soon.badge': 'Em breve',
    'soon.phase': 'Previsto para a fase {n} do projeto.',
    'soon.multichat.title': 'Multichat',
    'soon.multichat.lead': 'O chat da Twitch e do YouTube juntos, numa tela só, e também como overlay no OBS.',
    'soon.multichat.b1': 'Mensagens das duas plataformas em ordem, com o ícone de cada uma',
    'soon.multichat.b2': 'Emotes, selos de sub/membro/moderador e destaque para Super Chat e bits',
    'soon.multichat.b3': 'Widget de chat para o OBS com fonte, cores e tamanho ajustáveis',
    'soon.multichat.b4': 'Leitura do chat do YouTube com controle de cota',
    'soon.editor.title': 'Editor de overlays',
    'soon.editor.lead': 'Monte os overlays como no StreamElements: arraste, redimensione e ajuste o visual com prévia ao vivo.',
    'soon.editor.b1': 'Camadas: chat, alertas, metas, textos, imagens e sorteios',
    'soon.editor.b2': 'Fontes, cores, animações e posição de cada widget',
    'soon.editor.b3': 'Cada overlay tem uma URL secreta para a fonte de navegador do OBS',
    'soon.editor.b4': 'Botão "Gerar nova URL" se a URL vazar',
    'soon.alertas.title': 'Alertas',
    'soon.alertas.lead': 'Alertas na tela para tudo que acontece na live, nas duas plataformas.',
    'soon.alertas.b1': 'Twitch: seguidor, sub, resub, sub de presente, bits e raid',
    'soon.alertas.b2': 'YouTube: inscrito, Super Chat, Super Sticker e membros',
    'soon.alertas.b3': 'Imagem, som e texto para cada tipo, com fila e "repetir alerta"',
    'soon.alertas.b4': 'Modo teste para ajustar o visual sem estar ao vivo',
    'soon.metas.title': 'Metas',
    'soon.metas.lead': 'Barras de meta no overlay que sobem sozinhas.',
    'soon.metas.b1': 'Metas de seguidores, inscritos, subs, bits, Super Chat e membros',
    'soon.metas.b2': 'Meta somando Twitch e YouTube juntos',
    'soon.metas.b3': 'Visual ajustável no editor',
    'soon.pontos.title': 'Pontos dos espectadores',
    'soon.pontos.lead': 'Uma moeda do canal para os espectadores das duas plataformas.',
    'soon.pontos.b1': 'Pontos por tempo assistindo e por mensagem no chat',
    'soon.pontos.b2': 'Comando !pontos e ranking dos espectadores',
    'soon.pontos.b3': 'Nome e ícone da moeda escolhidos por você',
    'soon.pontos.b4': 'Pontos usados para entrar em sorteios e, depois, numa loja de recompensas',
    'soon.sorteio.title': 'Sorteio',
    'soon.sorteio.lead': 'Sorteios pelo chat das duas plataformas, mostrados no overlay.',
    'soon.sorteio.b1': 'Entrada por palavra-chave no chat',
    'soon.sorteio.b2': 'Filtros: só seguidores, subs ou membros, mínimo de pontos',
    'soon.sorteio.b3': 'Chance extra para quem tem mais pontos (opcional)',
    'soon.sorteio.b4': 'Histórico de ganhadores',
    'soon.minigames.title': 'Sorteio com minigame',
    'soon.minigames.lead': 'Os espectadores entram pelo chat e disputam o prêmio num minigame mostrado no overlay. Quem vencer, ganha o sorteio.',
    'soon.minigames.b1': 'Arena medieval: todos contra todos',
    'soon.minigames.b2': 'Arena de tiro: todos contra todos',
    'soon.minigames.b3': 'Corrida de carrinhos',
    'soon.minigames.b4': 'Resultado decidido no servidor, com a mesma simulação desenhada no overlay',
    'soon.extras.title': 'Mais recursos',
    'soon.extras.lead': 'Ideias para depois das fases principais.',
    'soon.extras.b1': 'Comandos personalizados e mensagens automáticas',
    'soon.extras.b2': 'Moderação no multichat (filtro de palavras e links)',
    'soon.extras.b3': 'Enquetes unificadas, contadores e contagem regressiva',
    'soon.extras.b4': 'Loja de pontos, leitura em voz (TTS) e relatório pós-live',

    'err.state': 'O login expirou ou foi aberto em outra aba. Tente de novo.',
    'err.denied': 'Você cancelou a autorização.',
    'err.provider_not_configured': 'O login com {p} ainda não foi configurado no servidor.',
    'err.server_not_ready': 'O servidor ainda não foi configurado. Veja o PASSO-A-PASSO.md.',
    'err.link_expired': 'O pedido de vínculo expirou. Tente de novo.',
    'err.provider_error': 'A {p} recusou o login. Tente de novo em instantes.',
    'err.server_error': 'Erro no servidor. Tente de novo em instantes.',
    'err.invalid_code': 'Este link de login já foi usado ou expirou. Tente de novo.',
    'err.already_linked': 'Esta conta do {p} já está em outro perfil. Entre com ela, exclua aquele perfil no Painel e vincule de novo aqui.',
    'err.provider_taken': 'Este perfil já tem outra conta do {p}. Desvincule a atual antes.',
    'err.last_account': 'Não dá para desvincular a única conta do perfil.',
    'err.forbidden': 'Este vínculo foi pedido por outro perfil.',
    'err.unauthorized': 'Sua sessão expirou. Entre de novo.',
    'err.offline': 'Não foi possível falar com o servidor. Ele está no ar?',
    'err.insecure': 'O login só funciona em https ou em localhost (no celular, use o site publicado).',
    'err.unknown': 'Algo deu errado ({code}).',
  },
  en: {
    'site.tagline': 'Stream overlays',
    'site.otherWikis': 'Other Fantasfor sites',
    'site.sbCollapse': 'Collapse sidebar',
    'site.sbExpand': 'Expand sidebar',
    'site.lang': 'Language',
    'site.menu': 'Menu',
    'site.loading': 'Loading...',

    'nav.start': 'Start',
    'nav.home': 'Home',
    'nav.dashboard': 'Dashboard',
    'nav.live': 'Live',
    'nav.multichat': 'Multichat',
    'nav.alerts': 'Alerts',
    'nav.goals': 'Goals',
    'nav.overlays': 'Overlays',
    'nav.editor': 'Overlay editor',
    'nav.viewers': 'Viewers',
    'nav.points': 'Points',
    'nav.giveaway': 'Giveaway',
    'nav.minigames': 'Minigame giveaway',
    'nav.more': 'More',
    'nav.extras': 'More features',
    'nav.privacy': 'Privacy',
    'nav.soon': 'soon',

    'account.login': 'Sign in',
    'account.logout': 'Sign out',
    'account.offline': 'server offline',
    'account.loading': 'loading...',
    'account.open': 'open dashboard',

    'footer.copyright': '© {year} StreamFantas — made by Fantasfor',
    'footer.rights': 'Twitch and YouTube are trademarks of their owners. This site is not affiliated with Twitch or Google.',

    'home.welcome': 'Welcome to',
    'home.subtitle': 'An overlay platform for streaming on Twitch and YouTube at the same time: both chats together, alerts, goals, viewer points and minigame giveaways in OBS.',
    'home.startTitle': 'Get started',
    'home.startText': 'Sign in with Twitch or YouTube. Then link the other account in the Dashboard.',
    'home.loginTwitch': 'Sign in with Twitch',
    'home.loginYoutube': 'Sign in with YouTube',
    'home.openDash': 'Open dashboard',
    'home.hello': 'Hi, {name}!',
    'home.quickNav': 'Site sections',
    'home.step1.title': 'Sign in and link',
    'home.step1.text': 'Sign in with Twitch or YouTube and link both accounts to the same profile.',
    'home.step2.title': 'Build your overlays',
    'home.step2.text': 'Pick chat, alerts, goals and giveaways and tweak the look in the editor.',
    'home.step3.title': 'Paste into OBS',
    'home.step3.text': 'Each overlay has a secret URL to use as a browser source in OBS.',
    'home.updates': 'Site Update Notes',
    'home.notesTitle': "What's new",
    'home.notes.added': 'Added',
    'home.notes.changed': 'Changed',
    'home.notes.fixed': 'Fixed',
    'home.notesMore': 'Show more',
    'home.notesLess': 'Show less',
    'home.notesNone': 'No notes yet.',
    'home.notesError': 'Could not load the notes.',

    'login.title': 'Sign in',
    'login.lead': 'Use your Twitch or YouTube account. We never ask for a password: you sign in on Twitch or Google itself.',
    'login.twitch': 'Sign in with Twitch',
    'login.youtube': 'Sign in with YouTube (Google)',
    'login.small': 'Signed in before with the other platform? Sign in with it and link this one in the Dashboard, so everything stays in one profile.',
    'login.whatTitle': 'What the site can see',
    'login.what1': 'Twitch: only your name, login and picture. No extra permissions for now.',
    'login.what2': 'YouTube: your name, picture and which channel is yours (read-only). No e-mail.',
    'login.what3': 'Chat, alerts and points permissions are only requested when you turn each feature on (e.g. "Authorize Twitch chat" in Multichat).',
    'login.what4': 'Tokens stay on the server only, encrypted. You can unlink or delete everything in the Dashboard.',
    'login.working': 'Finishing sign-in...',
    'login.linking': 'Finishing the link...',
    'login.redirecting': 'Opening {p}...',
    'login.linked': '{p} account linked!',
    'login.privacy': 'By signing in, you agree to the Privacy page.',

    'dash.title': 'Dashboard',
    'dash.since': 'Profile created on {date}',
    'dash.accounts': 'Linked accounts',
    'dash.accountsLead': 'Link Twitch and YouTube to the same profile to use multichat and alerts from both.',
    'dash.notLinked': 'Not linked',
    'dash.link': 'Link',
    'dash.unlink': 'Unlink',
    'dash.unlinkConfirm': 'Unlink your {p} account? The site will lose access to it.',
    'dash.unlinked': '{p} account unlinked.',
    'dash.channel': 'Channel: {c}',
    'dash.noChannel': 'No YouTube channel on this Google account',
    'dash.modules': 'Features',
    'dash.modulesLead': 'They arrive in phases. The ones marked "soon" are not ready yet.',
    'dash.logout': 'Sign out',
    'dash.dangerTitle': 'Delete my account',
    'dash.dangerText': 'Deletes your profile, links, tokens and every session, and revokes the site access on Twitch and Google. This cannot be undone.',
    'dash.dangerType': 'Type EXCLUIR to confirm:',
    'dash.dangerBtn': 'Delete everything',
    'dash.deleted': 'Account deleted.',
    'dash.needLogin': 'Sign in to see your dashboard.',

    'soon.badge': 'Coming soon',
    'soon.phase': 'Planned for phase {n} of the project.',
    'soon.multichat.title': 'Multichat',
    'soon.multichat.lead': 'Twitch and YouTube chat together on one screen, and as an OBS overlay.',
    'soon.multichat.b1': 'Messages from both platforms in order, each with its icon',
    'soon.multichat.b2': 'Emotes, sub/member/mod badges and highlights for Super Chat and bits',
    'soon.multichat.b3': 'Chat widget for OBS with adjustable font, colors and size',
    'soon.multichat.b4': 'YouTube chat reading with quota control',
    'soon.editor.title': 'Overlay editor',
    'soon.editor.lead': 'Build overlays like on StreamElements: drag, resize and style with a live preview.',
    'soon.editor.b1': 'Layers: chat, alerts, goals, text, images and giveaways',
    'soon.editor.b2': 'Fonts, colors, animations and position of each widget',
    'soon.editor.b3': 'Each overlay has a secret URL for the OBS browser source',
    'soon.editor.b4': '"New URL" button in case the URL leaks',
    'soon.alertas.title': 'Alerts',
    'soon.alertas.lead': 'On-screen alerts for everything that happens on stream, on both platforms.',
    'soon.alertas.b1': 'Twitch: follower, sub, resub, gift sub, bits and raid',
    'soon.alertas.b2': 'YouTube: subscriber, Super Chat, Super Sticker and members',
    'soon.alertas.b3': 'Image, sound and text per type, with a queue and "replay alert"',
    'soon.alertas.b4': 'Test mode to tweak the look while offline',
    'soon.metas.title': 'Goals',
    'soon.metas.lead': 'Goal bars on the overlay that fill up by themselves.',
    'soon.metas.b1': 'Follower, subscriber, sub, bits, Super Chat and member goals',
    'soon.metas.b2': 'Goals that add Twitch and YouTube together',
    'soon.metas.b3': 'Look adjustable in the editor',
    'soon.pontos.title': 'Viewer points',
    'soon.pontos.lead': 'A channel currency for viewers on both platforms.',
    'soon.pontos.b1': 'Points for watch time and chat messages',
    'soon.pontos.b2': '!points command and viewer leaderboard',
    'soon.pontos.b3': 'Currency name and icon chosen by you',
    'soon.pontos.b4': 'Points used to join giveaways and, later, a rewards store',
    'soon.sorteio.title': 'Giveaway',
    'soon.sorteio.lead': 'Giveaways through both chats, shown on the overlay.',
    'soon.sorteio.b1': 'Entry by keyword in chat',
    'soon.sorteio.b2': 'Filters: followers, subs or members only, minimum points',
    'soon.sorteio.b3': 'Extra chance for viewers with more points (optional)',
    'soon.sorteio.b4': 'Winner history',
    'soon.minigames.title': 'Minigame giveaway',
    'soon.minigames.lead': 'Viewers join through chat and fight for the prize in a minigame shown on the overlay. The winner takes the giveaway.',
    'soon.minigames.b1': 'Medieval arena: free-for-all',
    'soon.minigames.b2': 'Shooter arena: free-for-all',
    'soon.minigames.b3': 'Kart race',
    'soon.minigames.b4': 'Result decided on the server, with the same simulation drawn on the overlay',
    'soon.extras.title': 'More features',
    'soon.extras.lead': 'Ideas for after the main phases.',
    'soon.extras.b1': 'Custom commands and timed messages',
    'soon.extras.b2': 'Multichat moderation (word and link filter)',
    'soon.extras.b3': 'Unified polls, counters and countdowns',
    'soon.extras.b4': 'Points store, text-to-speech and post-stream report',

    'err.state': 'The sign-in expired or was opened in another tab. Please try again.',
    'err.denied': 'You cancelled the authorization.',
    'err.provider_not_configured': '{p} sign-in is not configured on the server yet.',
    'err.server_not_ready': 'The server is not configured yet. See PASSO-A-PASSO.md.',
    'err.link_expired': 'The link request expired. Please try again.',
    'err.provider_error': '{p} refused the sign-in. Try again in a moment.',
    'err.server_error': 'Server error. Try again in a moment.',
    'err.invalid_code': 'This sign-in link was already used or expired. Please try again.',
    'err.already_linked': 'This {p} account is already in another profile. Sign in with it, delete that profile in the Dashboard and link it again here.',
    'err.provider_taken': 'This profile already has another {p} account. Unlink it first.',
    'err.last_account': "You can't unlink the only account of the profile.",
    'err.forbidden': 'This link was requested by another profile.',
    'err.unauthorized': 'Your session expired. Please sign in again.',
    'err.offline': 'Could not reach the server. Is it online?',
    'err.insecure': 'Sign-in only works on https or localhost (on your phone, use the published site).',
    'err.unknown': 'Something went wrong ({code}).',
  },
};

Object.assign(STRINGS.pt, FASE2_PT, FASE3_PT, FASE4_PT, FASE5_PT, FASE6_PT, GAMES7_PT, TOOLS7_PT, FASE8_PT, FASE9_PT, FASE10_PT, FASE10B_PT, FASE10C_PT, FASE10D_PT);
Object.assign(STRINGS.en, FASE2_EN, FASE3_EN, FASE4_EN, FASE5_EN, FASE6_EN, GAMES7_EN, TOOLS7_EN, FASE8_EN, FASE9_EN, FASE10_EN, FASE10B_EN, FASE10C_EN, FASE10D_EN);

// fusos horários de países de língua portuguesa
const PT_ZONE = /^(America\/(Sao_Paulo|Noronha|Fortaleza|Recife|Bahia|Maceio|Belem|Araguaina|Manaus|Cuiaba|Campo_Grande|Porto_Velho|Boa_Vista|Rio_Branco|Eirunepe|Santarem)|Brazil\/|Europe\/Lisbon|Portugal$|Atlantic\/(Azores|Madeira|Cape_Verde)|Africa\/(Luanda|Maputo|Bissau|Sao_Tome)|Asia\/(Dili|Macau))/;

// idioma de quem chega: ?lang= no link > escolha salva > idiomas do navegador > região (fuso horário)
function detectInitialLang() {
  try {
    const fromUrl = new URLSearchParams(location.search).get('lang');
    if (SUPPORTED.includes(fromUrl)) return fromUrl;
    const saved = localStorage.getItem(STORAGE_KEY);
    if (SUPPORTED.includes(saved)) return saved;
  } catch (e) { /* storage bloqueado */ }
  const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''])
    .map((l) => String(l).toLowerCase());
  if (langs.some((l) => l.startsWith('pt'))) return 'pt';
  try {
    if (PT_ZONE.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '')) return 'pt';
  } catch (e) { /* sem Intl */ }
  return langs.length && langs[0] ? 'en' : 'pt';
}

let current = detectInitialLang();

export function getLang() {
  return current;
}

export function setLang(lang) {
  if (!SUPPORTED.includes(lang) || lang === current) return;
  current = lang;
  try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* ignora */ }
  document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
  window.dispatchEvent(new CustomEvent('langchange', { detail: { lang } }));
}

export function locale() {
  return current === 'pt' ? 'pt-BR' : 'en-US';
}

export function t(key, vars) {
  let s = STRINGS[current][key] ?? STRINGS.pt[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  root.querySelectorAll('[data-lang-block]').forEach((el) => { el.hidden = el.dataset.langBlock !== current; });
}

document.documentElement.lang = current === 'pt' ? 'pt-BR' : 'en';
