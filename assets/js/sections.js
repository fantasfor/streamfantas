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
  { page: 'moderadores', nav: 'nav.mods', phase: 11, ready: true }, // 0.11.2
  { page: 'ajuda', nav: 'nav.help', phase: 5, ready: true },
  { page: 'apoie', nav: 'nav.support', phase: 11, ready: true }, // 0.5.1
  { page: 'reportar', nav: 'nav.report', phase: 11, ready: true }, // 0.5.3
];

/**
 * 0.11.2: páginas que um moderador pode abrir no canal do dono, e a permissão de cada uma ('any' = qualquer).
 * As outras (Painel, Editor, TTS...) são só do dono. Isto só esconde o menu: quem confere é o servidor.
 */
export const MOD_PAGE_PERM = {
  multichat: 'any', ranking: 'any', alertas: 'alerts', simulador: 'alerts', metas: 'goals', pontos: 'points',
  loja: 'shop', comandos: 'commands', enquete: 'poll', moderacao: 'moderation', sorteio: 'giveaway',
};
/** Páginas que valem em qualquer modo. */
export const OPEN_PAGES = ['home', 'entrar', 'ajuda', 'privacidade', 'moderadores', 'vitrine', 'apoie', 'reportar'];

/** Este moderador pode abrir esta página? */
export function modCanOpen(page, perms) {
  if (OPEN_PAGES.includes(page)) return true;
  const need = MOD_PAGE_PERM[page];
  if (!need) return false;
  const p = perms || {};
  return need === 'any' ? Object.values(p).some(Boolean) : p[need] === true;
}

export const SOON = Object.fromEntries(SECTIONS.filter((s) => !s.ready).map((s) => [s.page, s.phase]));
