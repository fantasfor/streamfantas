// Seções do site. As que ainda não estão prontas (ready: false) abrem a página "em breve".
export const SECTIONS = [
  { page: 'multichat', nav: 'nav.multichat', phase: 2, ready: true },
  { page: 'editor', nav: 'nav.editor', phase: 2, ready: true },
  { page: 'alertas', nav: 'nav.alerts', phase: 3, ready: true },
  { page: 'metas', nav: 'nav.goals', phase: 3, ready: true },
  { page: 'simulador', nav: 'nav.simulator', phase: 8, ready: true },
  { page: 'pontos', nav: 'nav.points', phase: 3, ready: true },
  { page: 'loja', nav: 'nav.store', phase: 8, ready: true },
  { page: 'ranking', nav: 'nav.ranking', phase: 11, ready: true }, // 0.11.1
  { page: 'tts', nav: 'nav.tts', phase: 10, ready: true }, // 0.10.0
  { page: 'comandos', nav: 'nav.commands', phase: 7, ready: true },
  { page: 'enquete', nav: 'nav.poll', phase: 8, ready: true },
  { page: 'moderacao', nav: 'nav.moderation', phase: 3, ready: true },
  { page: 'sorteio', nav: 'nav.giveaway', phase: 4, ready: true },
  { page: 'ajuda', nav: 'nav.help', phase: 5, ready: true },
];

export const SOON = Object.fromEntries(SECTIONS.filter((s) => !s.ready).map((s) => [s.page, s.phase]));
