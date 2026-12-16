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
});// 0.10.7: chat sempre ligado e conflito de comandos
Object.assign(PT, {
  'shop.clash.tts': 'O comando {c} é o mesmo da aba TTS. Com o TTS ligado, a aba TTS tem prioridade: quem digitar {c} usa o TTS, não este item. Troque o comando do item (ex.: !falar) ou deixe em branco.',
  'shop.clash.builtin': 'O comando {c} já é um comando pronto da loja ou dos pontos e tem prioridade. Troque o comando deste item.',
  'shop.clash.dup': 'Outro item já usa o comando {c}; só o primeiro da lista é comprado. Troque o comando deste item.',
  'shop.clashTag': 'comando em conflito',
  'tts.clash': 'Atenção: o item "{n}" da loja usa o mesmo comando ({c}). A aba TTS tem prioridade, então esse item não é comprado por esse comando. Troque o comando dele na Loja.',
});
Object.assign(EN, {
  'shop.clash.tts': 'The command {c} is the same as the TTS tab. With TTS on, the TTS tab wins: typing {c} uses TTS, not this item. Change this item\'s command (e.g. !speak) or leave it empty.',
  'shop.clash.builtin': 'The command {c} is already a built-in shop or points command and wins. Change this item\'s command.',
  'shop.clash.dup': 'Another item already uses {c}; only the first one in the list is bought. Change this item\'s command.',
  'shop.clashTag': 'command conflict',
  'tts.clash': 'Heads up: the shop item "{n}" uses the same command ({c}). The TTS tab wins, so that item is not bought with this command. Change its command in the Shop.',
});Object.assign(PT, {
  'mc.tw.onAuto': 'Chat da Twitch ligado (automático).',
  'mc.tw.connecting': 'Ligando o chat da Twitch...',
  'mc.tw.autoError': 'A Twitch não respondeu agora. O site tenta de novo sozinho em 1 minuto.',
  'mc.tw.retry': 'Tentar agora',
  'mc.tw.needPerm2': 'Falta a permissão da Twitch para ler o chat e receber os alertas. Clique para autorizar (uma vez só).',
  'mc.tw.autoHint': 'O chat e os alertas da Twitch ligam sozinhos quando você entra com a Twitch. O site confere a cada 10 minutos (quando o painel ou o OBS está aberto) e liga de novo se a Twitch tiver desligado.',
  'mc.yt.searching': 'Esperando a live do YouTube: quando você abrir a live, o chat começa a aparecer sozinho.',
  'mc.yt.searchNow': 'Procurar a live agora',
  'mc.yt.autoOff': 'A leitura automática do YouTube está desligada (você clicou em Parar).',
  'mc.yt.autoOn': 'Ligar a leitura automática',
  'mc.yt.noLiveYet': 'Nenhuma live aberta agora no YouTube. O site continua procurando sozinho.',
  'mc.yt.autoHint': 'Como funciona: enquanto o painel ou o OBS está aberto, o site procura uma live ativa no seu canal a cada 3 minutos (cada procura gasta 1 unidade da cota diária do YouTube, no máximo 20 por hora). Achou: lê o chat (5 unidades por leitura, no ritmo que o YouTube pede). A live acabou: para de ler e volta a procurar. Com tudo fechado, não gasta nada. Clicar em Parar desliga a procura até você ligar de novo.',
});
Object.assign(EN, {
  'mc.tw.onAuto': 'Twitch chat is on (automatic).',
  'mc.tw.connecting': 'Turning on Twitch chat...',
  'mc.tw.autoError': 'Twitch did not answer right now. The site tries again by itself in 1 minute.',
  'mc.tw.retry': 'Try now',
  'mc.tw.needPerm2': 'Twitch permission to read the chat and receive alerts is missing. Click to authorize (only once).',
  'mc.tw.autoHint': 'Twitch chat and alerts turn on by themselves when you sign in with Twitch. The site checks every 10 minutes (while the dashboard or OBS is open) and turns them back on if Twitch switched them off.',
  'mc.yt.searching': 'Waiting for your YouTube live: when you start it, the chat shows up by itself.',
  'mc.yt.searchNow': 'Look for the live now',
  'mc.yt.autoOff': 'Automatic YouTube reading is off (you clicked Stop).',
  'mc.yt.autoOn': 'Turn automatic reading on',
  'mc.yt.noLiveYet': 'No YouTube live right now. The site keeps looking by itself.',
  'mc.yt.autoHint': 'How it works: while the dashboard or OBS is open, the site looks for an active live on your channel every 3 minutes (each look costs 1 unit of the daily YouTube quota, at most 20 per hour). Found it: reads the chat (5 units per read, at the pace YouTube asks). Live ended: stops reading and goes back to looking. With everything closed, it spends nothing. Clicking Stop turns the search off until you turn it back on.',
});// 0.10.8: som padrão dos alertas
Object.assign(PT, {
  'al.f.noSound': 'Sem som (silêncio, nem o som padrão)',
  'al.defSound': 'Sem som escolhido, este alerta toca o som padrão de "{n}" (feito pelo site), no "Volume do som" deste alerta.',
  'al.defSoundOff': 'Este alerta fica em silêncio (marcado "Sem som").',
  'al.defSoundOwn': 'Este alerta toca o som escolhido acima.',
  'al.defSoundHear': 'Ouvir o som padrão',
});
Object.assign(EN, {
  'al.f.noSound': 'No sound (silence, not even the default sound)',
  'al.defSound': 'With no sound chosen, this alert plays the default "{n}" sound (made by the site), at the "Sound volume" of this alert.',
  'al.defSoundOff': 'This alert stays silent ("No sound" is checked).',
  'al.defSoundOwn': 'This alert plays the sound chosen above.',
  'al.defSoundHear': 'Hear the default sound',
});// 0.11.0: borda nas letras, barra do chat, sumir mensagens, visual do total, aplicar em todos
Object.assign(PT, {
  'p.strokeOn': 'Borda nas letras',
  'p.strokeColor': 'Cor da borda das letras',
  'p.strokeWidth': 'Espessura da borda das letras',
  'al.f.strokeOn': 'Borda nas letras',
  'al.f.strokeColor': 'Cor da borda das letras',
  'al.f.strokeWidth': 'Espessura da borda das letras',
  'shop.lk.vitStrokeOn': 'Borda nas letras',
  'shop.lk.vitStrokeColor': 'Cor da borda das letras',
  'shop.lk.vitStrokeWidth': 'Espessura da borda das letras',
  'p.platformBorder': 'Barra colorida à esquerda da mensagem',
  'p.barMode': 'Cor da barra',
  'p.barMode.platform': 'Pela plataforma (Twitch / YouTube)',
  'p.barMode.user': 'Cor do nome de quem mandou',
  'p.barMode.solid': 'Uma cor só',
  'p.barTwitch': 'Cor da barra: Twitch',
  'p.barYoutube': 'Cor da barra: YouTube',
  'p.barSolid': 'Cor da barra',
  'p.barWidth': 'Largura da barra',
  'p.hideAfter': 'Mensagens somem após (segundos; 0 = não somem)',
  'p.vwSumStyle': 'Visual do total',
  'p.vwSumStyle.dot': 'Bolinha vermelha (ao vivo) + total',
  'p.vwSumStyle.icons': 'Ícones do YouTube e da Twitch + total',
  'p.vwSumStyle.plain': 'Só o número',
  'al.applyAll': 'Aplicar estas configurações em todos os tipos',
  'al.applyAllMedia': 'Incluir imagem/vídeo e som',
  'al.applyAllConfirm': 'Copiar o visual e o comportamento de "{n}" (fonte, cores, borda, animação, duração, voz) para todos os outros tipos deste perfil? Os textos de cada tipo, a imagem e o som não mudam. Dá para desfazer.',
  'al.applyAllConfirmMedia': 'Copiar o visual, o comportamento, a imagem/vídeo e o som de "{n}" para todos os outros tipos deste perfil? Os textos de cada tipo não mudam. Dá para desfazer.',
  'al.applyAllDone': 'Pronto: {n} tipos agora usam as configurações de "{name}".',
  'al.applyAllUndo': 'Desfazer',
  'al.applyAllUndone': 'Desfeito: os tipos voltaram ao que eram.',
});
Object.assign(EN, {
  'p.strokeOn': 'Letter outline',
  'p.strokeColor': 'Letter outline color',
  'p.strokeWidth': 'Letter outline thickness',
  'al.f.strokeOn': 'Letter outline',
  'al.f.strokeColor': 'Letter outline color',
  'al.f.strokeWidth': 'Letter outline thickness',
  'shop.lk.vitStrokeOn': 'Letter outline',
  'shop.lk.vitStrokeColor': 'Letter outline color',
  'shop.lk.vitStrokeWidth': 'Letter outline thickness',
  'p.platformBorder': 'Colored bar left of the message',
  'p.barMode': 'Bar color',
  'p.barMode.platform': 'By platform (Twitch / YouTube)',
  'p.barMode.user': 'Sender name color',
  'p.barMode.solid': 'One color',
  'p.barTwitch': 'Bar color: Twitch',
  'p.barYoutube': 'Bar color: YouTube',
  'p.barSolid': 'Bar color',
  'p.barWidth': 'Bar width',
  'p.hideAfter': 'Messages disappear after (seconds; 0 = never)',
  'p.vwSumStyle': 'Total look',
  'p.vwSumStyle.dot': 'Red dot (live) + total',
  'p.vwSumStyle.icons': 'YouTube and Twitch icons + total',
  'p.vwSumStyle.plain': 'Number only',
  'al.applyAll': 'Apply these settings to all types',
  'al.applyAllMedia': 'Include image/video and sound',
  'al.applyAllConfirm': 'Copy the look and behavior of "{n}" (font, colors, outline, animation, duration, voice) to all other types of this profile? Each type\'s texts, image and sound stay. You can undo.',
  'al.applyAllConfirmMedia': 'Copy the look, behavior, image/video and sound of "{n}" to all other types of this profile? Each type\'s texts stay. You can undo.',
  'al.applyAllDone': 'Done: {n} types now use the settings of "{name}".',
  'al.applyAllUndo': 'Undo',
  'al.applyAllUndone': 'Undone: the types are back to what they were.',
});