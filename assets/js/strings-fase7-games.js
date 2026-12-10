// Textos dos minigames da versão 0.7.0 (classes da arena, modo "mais abates", som). Juntados em i18n.js.
export const PT = {
  // ---- widget minigame (editor)
  'p.sound': 'Efeitos sonoros',
  'p.volume': 'Volume (%)',
  // ---- sorteio: arena de tiro
  'gw.f.shooterWin': 'Arena de tiro: quem vence',
  'gw.f.shooterWin.survivor': 'Último sobrevivente (zona fechando)',
  'gw.f.shooterWin.kills': 'Mais abates no tempo (quem cai volta)',
  'gw.f.shooterTime': 'Arena de tiro: tempo do modo "mais abates" (segundos)',
  'gw.modeHint.arena': 'Todos contra todos com guerreiros (perto, com capacete) e arqueiros (de longe, com chapéu). No chat, quem entra escolhe a classe: palavra-chave + guerreiro ou arqueiro (ex.: !entrar guerreiro); sem escolha, a classe é sorteada. No jogo: !atacar e !defender.',
  'gw.modeHint.shooter': 'Todos contra todos atrás de muros, caixotes e pedras. Vence o último vivo (zona fechando) ou quem fizer mais abates no tempo, conforme a opção abaixo. Sem comandos do chat.',
  'gw.modeHint.race': '3 voltas com turbo, óleo e batidas; os carros se empurram e tentam ultrapassar. No chat: !turbo (só quem está no jogo, de tempos em tempos).',
  // ---- página Minigames
  'mg.about.arena': 'Guerreiros (corpo a corpo, capacete e escudo) contra arqueiros (de longe, chapéu e arco). Quem entra escolhe a classe no chat (ex.: !entrar guerreiro); sem escolha, ela é sorteada. As duas classes ganham na mesma proporção.',
  'mg.about.shooter': 'Atiradores num mapa com muros, caixotes e pedras, que ninguém atravessa. Escolha o modo: último sobrevivente (a zona fecha) ou mais abates em um tempo (quem cai volta ao jogo).',
  'mg.about.race': 'Corrida de 3 voltas. Os carros seguem a pista de frente, batem uns nos outros e se empurram. Turbos, óleo e batidas aparecem por sorte; o chat ajuda com !turbo.',
  'mg.time': 'Tempo',
  'mg.timeOpt': '{m} min',
  'mg.previewSound': 'Som na prévia',
  'mg.soundHint': 'Os sons são gerados no próprio OBS, sem arquivos. Para ligar, desligar ou mudar o volume no OBS, abra o overlay no Editor e mude "Efeitos sonoros" e "Volume" no widget Minigame. No OBS, marque "Controlar áudio pelo OBS" na fonte de navegador se quiser o som no mixer.',
};

export const EN = {
  'p.sound': 'Sound effects',
  'p.volume': 'Volume (%)',
  'gw.f.shooterWin': 'Shooting arena: who wins',
  'gw.f.shooterWin.survivor': 'Last one standing (closing zone)',
  'gw.f.shooterWin.kills': 'Most kills in time (fallen players respawn)',
  'gw.f.shooterTime': 'Shooting arena: "most kills" time (seconds)',
  'gw.modeHint.arena': 'Free-for-all with warriors (close range, helmet) and archers (long range, hat). In chat, players pick a class when joining: keyword + warrior or archer (e.g. !join warrior); otherwise the class is random. In game: !attack and !defend.',
  'gw.modeHint.shooter': 'Free-for-all behind walls, crates and rocks. The last one alive wins (closing zone) or the most kills in time, as set below. No chat commands.',
  'gw.modeHint.race': '3 laps with turbo, oil and crashes; cars bump each other and try to overtake. In chat: !turbo (players only, every few seconds).',
  'mg.about.arena': 'Warriors (melee, helmet and shield) against archers (ranged, hat and bow). Players pick a class in chat (e.g. !join warrior); otherwise it is random. Both classes win at the same rate.',
  'mg.about.shooter': 'Shooters on a map with walls, crates and rocks that nobody walks through. Pick the mode: last one standing (closing zone) or most kills in a time limit (fallen players respawn).',
  'mg.about.race': 'A 3-lap race. Cars follow the track facing forward, bump into each other and push. Turbos, oil and crashes happen by luck; chat helps with !turbo.',
  'mg.time': 'Time',
  'mg.timeOpt': '{m} min',
  'mg.previewSound': 'Sound in preview',
  'mg.soundHint': 'Sounds are generated inside OBS, no files needed. To turn them on or off or change the volume in OBS, open the overlay in the Editor and change "Sound effects" and "Volume" on the Minigame widget. In OBS, tick "Control audio via OBS" on the browser source if you want it in the mixer.',
};
