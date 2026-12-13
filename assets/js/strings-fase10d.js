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
// 0.10.5: confirmação de presença com qualquer mensagem
Object.assign(PT, {
  'gw.f.confirmMode': 'Como confirmar',
  'gw.f.confirmMode.any': 'Qualquer mensagem no chat',
  'gw.f.confirmMode.word': 'Digitar uma palavra',
  'gw.cf.waitAny': 'Esperando {n} mandar qualquer mensagem no chat. Faltam {s} s.',
});
Object.assign(EN, {
  'gw.f.confirmMode': 'How to confirm',
  'gw.f.confirmMode.any': 'Any chat message',
  'gw.f.confirmMode.word': 'Type a word',
  'gw.cf.waitAny': 'Waiting for {n} to send any chat message. {s} s left.',
});
// 0.10.5: vozes com nome (Azure)
Object.assign(PT, {
  'tts.azOff': 'Vozes com nome (Francisca, Antonio, Thalita...) ainda estão desligadas: elas usam o serviço de voz da Microsoft Azure e só aparecem quando a chave dele for configurada no servidor. As vozes abaixo funcionam sem chave.',
  'tts.azOn': 'As vozes com nome (Francisca, Antonio, Thalita...) estão ligadas. Se o limite grátis do mês da Azure acabar, elas falam com a voz do mesmo idioma até o mês virar.',
});
Object.assign(EN, {
  'tts.azOff': 'Named voices (Francisca, Antonio, Thalita...) are still off: they use the Microsoft Azure voice service and only show up once its key is set on the server. The voices below work without a key.',
  'tts.azOn': 'Named voices (Francisca, Antonio, Thalita...) are on. If the free monthly Azure limit runs out, they speak with the same-language voice until the month turns.',
});
// 0.10.5: quadro "Voz da frase falada" nos alertas
Object.assign(PT, {
  'al.voiceBox': 'Frase falada e voz deste alerta',
  'al.voiceDefaultIs': 'A voz de "Geral e leitura em voz" agora é: {v}. Escolha outra em "Voz da frase" para este alerta falar com uma voz só dele.',
});
Object.assign(EN, {
  'al.voiceBox': 'Spoken phrase and voice for this alert',
  'al.voiceDefaultIs': 'The voice from "General and text-to-speech" is now: {v}. Pick another in "Phrase voice" to give this alert its own voice.',
});
// 0.10.6: vozes locais (Piper)
Object.assign(PT, {
  'pp.loading': 'Baixando a voz {n}: {p}% ({a} de {b} MB). Só na primeira vez; depois ela fica guardada neste navegador.',
  'pp.ready': 'Voz {n} pronta.',
  'pp.opening': 'Abrindo a voz {n}...',
  'pp.error': 'A voz {n} não baixou ({m}). Enquanto isso, fala a voz do Google do mesmo idioma.',
  'pp.fallback': 'A voz {n} não funcionou agora; falou a voz {g} no lugar.',
  'pp.stillLoading': 'A voz {n} ainda está baixando; desta vez falou a voz {g}.',
  'tts.ppTitle': 'Vozes locais (geradas no seu computador)',
  'tts.ppHint': 'Estas vozes são geradas no próprio navegador e no OBS, sem servidor. Cada uma é baixada só na primeira vez que é usada (cerca de 60 MB, mais uns 30 MB do motor de voz uma vez só) e fica guardada. O OBS já baixa a voz escolhida ao abrir o overlay. Se o download falhar, fala a voz do Google do mesmo idioma.',
  'tts.ppSaved': 'guardada',
  'tts.ppSize': '{m} MB',
  'tts.ppLic': 'Licença: {l}',
});
Object.assign(EN, {
  'pp.loading': 'Downloading voice {n}: {p}% ({a} of {b} MB). First time only; then it stays saved in this browser.',
  'pp.ready': 'Voice {n} ready.',
  'pp.opening': 'Opening voice {n}...',
  'pp.error': 'Voice {n} did not download ({m}). Meanwhile, the Google voice of the same language speaks.',
  'pp.fallback': 'Voice {n} did not work now; {g} spoke instead.',
  'pp.stillLoading': 'Voice {n} is still downloading; {g} spoke this time.',
  'tts.ppTitle': 'Local voices (generated on your computer)',
  'tts.ppHint': 'These voices are generated in the browser and in OBS, with no server. Each one is downloaded only the first time it is used (about 60 MB, plus about 30 MB for the voice engine once) and stays saved. OBS downloads the chosen voice when the overlay opens. If the download fails, the Google voice of the same language speaks.',
  'tts.ppSaved': 'saved',
  'tts.ppSize': '{m} MB',
  'tts.ppLic': 'License: {l}',
});