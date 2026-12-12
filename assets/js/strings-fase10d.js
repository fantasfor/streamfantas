// Textos da 0.10.4: velocidade da fala, frase falada junto do texto do alerta, confirmação de presença no sorteio.
export const PT = {
  // velocidade (o "%" no nome faz o campo virar barra de arrastar)
  'al.g.ttsRate': 'Velocidade da leitura (%)',
  'al.f.ttsVoice': 'Voz da frase',
  'al.f.ttsVoice.default': 'A voz de "Geral e leitura em voz"',
  'al.f.ttsRate': 'Velocidade da frase (%)',
  'tts.f.rate': 'Velocidade da fala (%)',
  'pt.i.rate': 'Velocidade da fala (%)',
  'al.ttsTextHint': 'A frase falada usa as mesmas variáveis do texto, por exemplo: {nome} começou a seguir. 100% é a velocidade normal; 50% é a metade e 200% é o dobro. A mensagem de quem mandou é lida na voz de "Geral e leitura em voz", só com "Ligar leitura em voz" marcado.',
  'al.ttsPhraseTest': 'Ouvir a frase',
  'al.ttsPhraseEmpty': 'Escreva a frase falada primeiro.',
  // sorteio: confirmação de presença
  'gw.f.confirm': 'Confirmação de presença (quem ganha precisa responder no chat)',
  'gw.f.confirmWord': 'O que a pessoa digita para confirmar',
  'gw.f.confirmSecs': 'Tempo para confirmar (segundos)',
  'gw.confirmHint': 'Se a pessoa não confirmar a tempo, o site avisa no chat e sorteia outra pessoa sozinho. A contagem aparece aqui e no OBS.',
  'gw.cf.wait': 'Esperando {n} confirmar: digitar {w} no chat. Faltam {s} s.',
  'gw.cf.ok': '{n} confirmou a presença.',
  'gw.cf.none': 'Ninguém confirmou a presença e não sobrou ninguém para sortear.',
  'gw.cf.noShows': '(Não confirmaram: {x})',
  'gw.confirmTest': 'Confirmar (teste)',
};

export const EN = {
  'al.g.ttsRate': 'Reading speed (%)',
  'al.f.ttsVoice': 'Phrase voice',
  'al.f.ttsVoice.default': 'The voice from "General and text-to-speech"',
  'al.f.ttsRate': 'Phrase speed (%)',
  'tts.f.rate': 'Speech speed (%)',
  'pt.i.rate': 'Speech speed (%)',
  'al.ttsTextHint': 'The spoken phrase uses the same variables as the text, for example: {nome} started following. 100% is normal speed; 50% is half and 200% is double. The sender\'s message is read with the voice from "General and text-to-speech", only when "Turn on text-to-speech" is checked.',
  'al.ttsPhraseTest': 'Hear the phrase',
  'al.ttsPhraseEmpty': 'Write the spoken phrase first.',
  'gw.f.confirm': 'Presence check (the winner must reply in chat)',
  'gw.f.confirmWord': 'What the winner types to confirm',
  'gw.f.confirmSecs': 'Time to confirm (seconds)',
  'gw.confirmHint': 'If the winner does not confirm in time, the site posts it in chat and draws someone else on its own. The countdown shows here and in OBS.',
  'gw.cf.wait': 'Waiting for {n} to confirm: type {w} in chat. {s} s left.',
  'gw.cf.ok': '{n} confirmed.',
  'gw.cf.none': 'Nobody confirmed and there is nobody left to draw.',
  'gw.cf.noShows': '(Did not confirm: {x})',
  'gw.confirmTest': 'Confirm (test)',
};

// 0.10.4: efeitos engraçados nas vozes (os nomes de cada efeito valem para todas as listas de efeito)
const FX_PT = {
  none: 'Sem efeito', esquilo: 'Voz fina (esquilo)', grossa: 'Voz grossa', monstro: 'Monstro', robo: 'Robô', eco: 'Eco',
  radio: 'Rádio / telefone', alien: 'Alien', gigante: 'Gigante', caverna: 'Caverna',
};
const FX_EN = {
  none: 'No effect', esquilo: 'High voice (chipmunk)', grossa: 'Deep voice', monstro: 'Monster', robo: 'Robot', eco: 'Echo',
  radio: 'Radio / phone', alien: 'Alien', gigante: 'Giant', caverna: 'Cave',
};
function fxLabels(names, def) {
  const out = {};
  for (const [pre, withDefault] of [['al.g.ttsEffect', false], ['al.f.ttsEffect', true], ['tts.f.effect', false], ['pt.i.effect', true]]) {
    for (const [k, v] of Object.entries(names)) out[`${pre}.${k}`] = v;
    if (withDefault) out[`${pre}.default`] = def[pre];
  }
  return out;
}
Object.assign(PT, fxLabels(FX_PT, { 'al.f.ttsEffect': 'O efeito de "Geral e leitura em voz"', 'pt.i.effect': 'O efeito padrão da aba TTS' }), {
  'al.g.ttsEffect': 'Efeito na voz',
  'al.f.ttsEffect': 'Efeito na voz da frase',
  'tts.f.effect': 'Efeito padrão na voz',
  'pt.i.effect': 'Efeito na voz',
  'tts.f.viewerEffect': 'Quem manda pode escolher o efeito (ex.: !tts monstro texto)',
  'tts.fx': 'Efeitos na voz',
  'tts.fxHint': 'Funcionam por cima de qualquer voz online. Quem manda escolhe no chat: {cmd} monstro texto (dá para juntar com a voz: {cmd} us robo texto). Nas vozes "Computador" só muda o tom: eco, rádio e caverna não fazem diferença nelas.',
});
Object.assign(EN, fxLabels(FX_EN, { 'al.f.ttsEffect': 'The effect from "General and text-to-speech"', 'pt.i.effect': 'The default effect from the TTS tab' }), {
  'al.g.ttsEffect': 'Voice effect',
  'al.f.ttsEffect': 'Phrase voice effect',
  'tts.f.effect': 'Default voice effect',
  'pt.i.effect': 'Voice effect',
  'tts.f.viewerEffect': 'Senders can pick the effect (e.g. !tts monstro text)',
  'tts.fx': 'Voice effects',
  'tts.fxHint': 'They work on top of any online voice. Senders pick it in chat: {cmd} monstro text (can be combined with the voice: {cmd} us robo text). With "Computer" voices only the pitch changes: echo, radio and cave make no difference there.',
});