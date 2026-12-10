# StreamFantas x StreamElements x Streamlabs

Análise feita em dezembro de 2026. Só leitura: nenhum código do projeto foi alterado.

**Como ler**: "esforço" é o trabalho de programar (baixo, médio, alto). "Servidor" diz se precisa mexer no Worker (`servidor/`) ou se dá para fazer só no site.

**Fontes e limites da pesquisa**
- Comandos padrão e variáveis do StreamElements: documentação oficial (docs.streamelements.com), lida por inteiro.
- Cloudbot da Streamlabs: artigos oficiais de comandos e módulos, e a página do Cloudbot. A lista completa de comandos padrão fica dentro do painel deles e não foi possível ler.
- Widgets, loja e painel do StreamElements: a página oficial de suporte bloqueou a leitura. Essa parte vem de um comparativo de terceiros (Restream) e deve ser conferida antes de decidir algo caro.
- Não confirmei: widgets como "roda da sorte", créditos finais, "stream labels", integração com Discord e Spotify, e a lista de apps da loja de aplicativos da Streamlabs.

---

## 1. O que eles têm e nós não

| Área | StreamElements / Streamlabs | StreamFantas hoje | Diferença |
|---|---|---|---|
| Comandos personalizados | Os dois: criar `!regras`, `!redes`, com variáveis, apelidos, palavras-chave, tempo de espera e nível de permissão | Só os comandos fixos de pontos (`!pontos !top !dar !loja !resgatar !unir`) e do minigame | **Falta** (é o maior buraco) |
| Temporizadores | Os dois: mensagens automáticas a cada X minutos, com mínimo de mensagens no chat entre elas | Não tem | **Falta** |
| Comandos de utilidade | `!uptime`, `!followage`, `!accountage`, `!so`, `!title`, `!game`, `!quote`, `!8ball` | Não tem | **Falta** |
| Contadores | `$(count)` / `{count}`: morte, vitórias; editados pelo chat | Não tem | **Falta** |
| Moderação na plataforma | Filtros de caps, links, símbolos, emotes, parágrafos; `!permit`, `!nuke`, `!vanish`; apagar e dar timeout | Só palavras proibidas e bloqueados, dentro do site | **Falta** (planejado, não feito) |
| Jogos com pontos | `!slots`, `!roulette`, `!gamble`, `!duel`, `!bet`, `!heist`, bingo | Só os minigames de sorteio (arena, tiro, corrida) | **Falta** |
| Pedido de música/vídeo | Fila por `!songrequest`, `!request`, com voto para pular | Não tem | **Falta** (pesado) |
| Gorjetas (doações) | Página de tip, SE.Pay, PayPal | Não tem | **Falta** (envolve dinheiro: cuidado) |
| Enquetes e previsões | Streamlabs tem polls; Twitch tem previsões | Não tem | **Falta** |
| Fila de espectadores | `!queue` para jogar com o streamer | Não tem | **Falta** |
| Controle de alertas pelo chat | `!alerts` (pausar, pular) por moderador | Só pelo painel | **Falta**, fácil |
| Pontos do canal da Twitch | Integração com resgates | Ficou de fora de propósito | Falta |
| Biblioteca de temas | Muitos temas prontos de overlay e alertas (parte só no plano pago do Streamlabs) | Editor livre, mas poucos modelos prontos | **Falta** |
| Widgets extras | Roda da sorte (não confirmada), créditos finais, contador de espectadores, Agora tocando, stream labels (último seguidor etc.) | Chat, texto, imagem, relógio, eventos, alertas, meta, top, forma, faixa, vídeo, página web | Parcial |
| HTML/CSS/JS próprio no overlay | StreamElements deixa editar o código do widget | Só widget "web" (iframe) | Parcial |
| Integrações | Discord, Spotify, lojas de mercadoria, apps da comunidade | Nenhuma | **Falta** |
| Relatórios | Estatísticas do chat (`!chatstats`), sessões de live | Só os últimos 30 eventos | **Falta** |
| Multistream e app de celular | Os dois têm (Streamlabs mais completo) | Não tem | Fora do foco |
| Outras plataformas | Streamlabs: Kick, X, Facebook; StreamElements: Trovo, Kick | Twitch e YouTube | Opcional |

## 2. O que fazemos igual ou melhor

- **Twitch e YouTube no mesmo perfil e os pontos juntos.** `!unir` liga as contas e soma os pontos. Os dois concorrentes têm pontos separados por plataforma.
- **Sorteio auditável.** Semente com compromisso (hash), resultado refeito no navegador na página "Conferir". Eles sorteiam sem prova nenhuma.
- **Sorteio como minigame** (arena, tiro, corrida) com bônus de sub/membro e resultado idêntico no servidor e no OBS. Streamlabs tem minigames, mas só de apostar pontos, sem sorteio desenhado.
- **Alertas igual ou parecido**: imagem, GIF, som, voz, animações, variações por valor, fila, perfis de alertas, envio de arquivos.
- **Alertas do YouTube** com Super Chat, Super Sticker, membros e marcos, controlando a cota da API.
- **Multichat configurável com versões com nome**, lendo os dois chats num widget só.
- **Metas** com barra, data final e comemoração.
- **Segurança**: chave do overlay revogável, tokens cifrados, sem HTML vindo do chat, página de privacidade e exclusão de conta.
- **Sem instalar nada**: não pesa no computador (ao contrário do Streamlabs Desktop) e não pede plano pago.
- **Idioma**: site em português e inglês.

---

## 3. Melhorias priorizadas

Ordem: primeiro o que mais ajuda o streamer comum e custa menos.

| # | Melhoria | Por que | Esforço | Servidor? |
|---|---|---|---|---|
| 1 | **Comandos personalizados** (nome, resposta com variáveis, apelidos, tempo de espera, quem pode usar: todos, inscritos, moderadores, dono) | É o recurso mais usado dos dois e já está nas sugestões do ARQUITETURA | Médio | Sim: guardar em `ovl_config`, tratar no `points.js` ou arquivo novo |
| 2 | **Temporizadores** (mensagem a cada X minutos, só ao vivo, com mínimo de mensagens do chat entre elas) | Segundo mais pedido. O alarme único do Durable Object já existe (nova tarefa `timer`) | Médio | Sim |
| 3 | **Comandos padrão de utilidade**: `!uptime`, `!followage`, `!accountage`, `!so`, `!title`, `!game`, `!comandos` (ver lista na seção 4) | Entregam valor sem o streamer configurar nada. `!title` e `!game` pedem escopo novo (`channel:manage:broadcast`) | Médio | Sim (Twitch Helix; YouTube só `!uptime`) |
| 4 | **Aba "Comandos"** no painel, com os padrões (ligar/desligar, mudar nome, tempo de espera, permissão), os personalizados e os temporizadores | Junta as melhorias 1 a 3 numa tela só, como no Cloudbot | Médio | Usa o mesmo servidor das anteriores |
| 5 | **Moderação de verdade na plataforma**: filtro de links (com `!permit`), caps, símbolos, repetição; apagar mensagem e timeout a partir do multichat | Hoje a moderação só esconde dentro do site. Twitch: `moderator:manage:chat_messages`, `moderator:manage:banned_users`. YouTube: cota alta (apagar custa) | Alto | Sim |
| 6 | **Contadores** (`!morte`, `!vitoria`) e widget de contador ligado ao chat (já existe widget contador/relógio) | Muito usado em jogos; `$(count)` e `{count}` nos dois | Baixo a médio | Sim (guardar número) |
| 7 | **Modelos prontos de overlay e de alertas** (5 a 10, de um clique) | Streamer iniciante não sabe desenhar; os concorrentes ganham clientes pelos temas | Médio | Não (só dados no site) |
| 8 | **Controle de alertas pelo chat** (`!alerts pausar/pular`, só moderador) e botão "repetir alerta" | Já há `alertctl`; é só ligar ao comando | Baixo | Sim (pequeno) |
| 9 | **Jogos de pontos simples**: `!slots`, `!roleta`/`!apostar`, `!duelo` | Gastam pontos e dão vida ao chat. Têm que usar o gerador com semente e respeitar o limite de respostas no chat | Médio | Sim |
| 10 | **Enquetes pelo chat** (votação por `!voto 1`, resultado em widget) | Funciona igual nas duas plataformas; usa a lógica do sorteio por palavra-chave | Médio | Sim |
| 11 | **Widgets novos**: "Agora tocando", último seguidor/sub (stream labels), contagem regressiva ligada a evento, créditos finais | Faltam e são simples | Baixo cada | Só o "último evento" lê dados que já existem; sem servidor novo |
| 12 | **Relatório pós-live**: mensagens, novos seguidores, pico de espectadores, quem mais falou, ganhadores | Pedido comum, já na lista de sugestões | Médio | Sim (histórico em `ovl_events`) |
| 13 | **Aviso de "ao vivo" no Discord** (webhook) e links úteis do site no Discord | A integração mais pedida; webhook é simples | Baixo | Sim (um POST ao webhook) |
| 14 | **Quotes** (`!quote`: frases salvas dos espectadores) e `!8ball` | Diversão barata, vêm nos dois bots | Baixo | Sim |
| 15 | **Pedido de música/vídeo** com fila e voto para pular (`!pedir`, `!pular`) | Muito querido, mas é o item mais pesado: player, bloqueio de conteúdo, cota do YouTube | Alto | Sim |

**Deixar para depois (ou não fazer)**: gorjetas e loja de mercadoria (dinheiro, regras de pagamento, riscos); multistream; app de celular; Kick e outras plataformas; HTML/JS livre dentro do widget (risco de segurança).

---

## 4. Comandos úteis para a futura aba "Comandos"

Legenda de quem usa: **T** = todos, **M** = moderador, **D** = dono do canal. Plataforma: **TW** Twitch, **YT** YouTube. Observação do StreamElements: no YouTube não funcionam as variáveis de usuário e de jogo; vale o mesmo cuidado para nós.

### 4.1 Já temos (manter)
`!pontos`, `!top`, `!dar`, `!loja`, `!resgatar`, `!unir`, e no minigame `!atacar`, `!defender`, `!turbo`.

### 4.2 Informação e utilidade (padrões dos dois)

| Comando | O que faz | Quem | Plataforma | Observação |
|---|---|---|---|---|
| `!uptime` | Há quanto tempo a live está no ar | T | TW e YT | Já temos `stream.online`; no YouTube usar o horário de início da live |
| `!followage [nome]` | Há quanto tempo a pessoa segue | T | TW | Helix `channels/followers` (já usamos para o sorteio). No YouTube não há equivalente público |
| `!accountage [nome]` | Idade da conta | T | TW | Helix `users` |
| `!so nome` (`!shoutout`) | Divulga outro streamer: link, último jogo | M | TW e YT | Na Twitch pode usar o shoutout oficial da API |
| `!title [novo título]` | Mostra ou muda o título | ver: M muda | TW | Escopo `channel:manage:broadcast` (o StreamElements chama de `!settitle`) |
| `!game [nova categoria]` | Mostra ou muda a categoria | ver: M muda | TW | Idem (`!setgame`) |
| `!comandos` | Link ou lista dos comandos | T | TW e YT | `!commands` no StreamElements |
| `!lurk` / `!sumir` | Mensagem de "vou ficar quieto" | T | TW e YT | Comando personalizado de exemplo |
| `!redes` / `!socials` | Links das redes | T | TW e YT | Idem (Streamlabs sugere como exemplo) |
| `!discord` | Link do Discord | T | TW e YT | Idem |
| `!regras` | Regras do chat | T | TW e YT | Idem |
| `!horario` | Dias e horários das lives | T | TW e YT | Idem |
| `!quote [número]` e `!addquote` | Frase salva de um espectador | T / M | TW e YT | Padrão do StreamElements |
| `!8ball pergunta` | Resposta aleatória | T | TW e YT | Padrão dos dois |
| `!watchtime [nome]` | Tempo assistido | T | TW e YT | Precisamos gravar o tempo por espectador |
| `!chatstats` | Estatísticas do chat | T | TW e YT | Depende do relatório (melhoria 12) |
| `!tip` | Link de doação | T | TW e YT | Só se o streamer informar o link dele |
| `!hora` | Hora e data atuais do streamer | T | TW e YT | Variável de hora, útil por fuso |

### 4.3 Pontos e loja (padrões dos dois)

| Comando | O que faz | Quem |
|---|---|---|
| `!pontos [nome]` | Saldo e posição (temos, falta ver o de outra pessoa) | T |
| `!top [pontos/tempo]` | Ranking por pontos ou por tempo assistido | T |
| `!dar nome valor` (`!givepoints`) | Transfere pontos | T |
| `!addpoints nome valor` | Soma pontos | D (ou M) |
| `!setpoints nome valor` | Define o saldo | D |
| `!loja` (`!items`) | Link da loja | T |
| `!resgatar item` (`!redeem`) | Compra um item | T |
| `!abrirloja` / `!fecharloja` (`!openstore`, `!closestore`) | Liga e desliga a loja | M |

### 4.4 Jogos com pontos (nos dois)

| Comando | O que faz | Quem |
|---|---|---|
| `!slots valor` / `!caca` | Caça-níquel com emotes e combos | T |
| `!apostar valor` (`!gamble`) | Rolagem de 1 a 100, com faixas de prêmio | T |
| `!roleta valor` (`!roulette`) | Aposta na roleta | T |
| `!duelo nome [valor]` com `!aceitar`, `!recusar`, `!cancelar` | Duelo entre dois espectadores | T |
| `!assalto valor` (`!heist`) | Jogo em grupo, vale se entrarem pessoas suficientes | T |
| `!voto opção` | Votar numa enquete ativa | T |
| `!entrar` | Entrar numa fila de espectadores (`!queue`) | T |

### 4.5 Comandos de moderação e gerência (pelo chat)

| Comando | O que faz | Quem |
|---|---|---|
| `!permit nome` | Deixa a pessoa postar link por um tempo | M |
| `!nuke palavra` | Pune ou apaga mensagens recentes com aquele texto | D |
| `!vanish` | A pessoa apaga as próprias mensagens (timeout de 1 s) | T |
| `!alerts pausar/continuar/pular` | Controla os alertas do overlay | M |
| `!timer nome liga/desliga` | Liga ou desliga um temporizador | M |
| `!command add/edit/remove` | Gerencia comandos pelo chat | M |
| `!editcounter nome +1/-1/valor` | Mexe nos contadores | M |
| `!sorteio` / `!entrar` | Status e entrada do sorteio (já funciona por palavra-chave) | T |
| `!pular`, `!veto` | Pular mídia (só se um dia tiver pedido de música) | M |

### 4.6 Comandos personalizados: o que a tela precisa ter

Campos de cada comando (iguais nos dois bots):
- nome e apelidos (outros nomes que chamam o mesmo);
- resposta (pode ter várias, escolhida ao acaso);
- quem pode usar (todos, seguidores, inscritos/membros, VIPs, moderadores, dono);
- tempo de espera geral e por pessoa;
- plataforma (Twitch, YouTube ou as duas);
- ativo ou desativado;
- opção de disparar por palavra-chave, sem `!` (o Streamlabs permite).

Variáveis que valem a pena (com nomes em português):

| Variável | Valor | Origem nos concorrentes |
|---|---|---|
| `{usuario}` | Quem chamou o comando | `$(sender)`, `{user.name}` |
| `{alvo}` | Primeira palavra depois do comando, ou o próprio usuário | `$(touser)` |
| `{canal}` | Nome do canal | `$(channel)`, `{channel.name}` |
| `{jogo}` | Categoria atual | `$(game)` |
| `{titulo}` | Título da live | `$(title)` |
| `{uptime}` | Tempo de live | `$(uptime)` |
| `{pontos}` e `{nomepontos}` | Pontos do usuário e nome da moeda | `$(user)`, `$(pointsname)` |
| `{contar nome}` e `{ler nome}` | Soma 1 em um contador e mostra; só mostra | `$(count)` e `$(getcount)`; `{count}` e `{getcount}` |
| `{aleatorio 1 100}` | Número ao acaso | `$(random)` |
| `{1}`, `{2}`... e `{todos}` | Palavras escritas depois do comando | argumentos |
| `{hora fuso}` | Hora atual | `$(time)` |
| `{se ...}` | Condicional simples | `$(if)` |
| `{matematica ...}` | Conta | `$(math)` |

Segurança: **não copiar** `$(customapi)` (chamar qualquer endereço de internet a partir do servidor) nem variáveis de IA no começo. Uma resposta nunca deve poder começar com `/` ou `.` para não executar comandos da Twitch como se fosse o dono.

### 4.7 Temporizadores: o que a tela precisa ter
- nome, mensagem (ou várias que se alternam), intervalo em minutos;
- número mínimo de mensagens no chat desde a última vez (evita falar sozinho em chat vazio);
- só quando a live está ao vivo;
- plataforma (Twitch, YouTube ou as duas). No YouTube, enviar custa 50 de cota por mensagem: avisar o streamer e deixar desligado por padrão;
- ligar e desligar por `!timer`.

---

## 5. Observações para quem for implementar
- O limite atual de respostas no chat (15 a cada 30 s) deve valer também para comandos e temporizadores, senão o bot é silenciado pela plataforma.
- No YouTube, toda resposta custa 50 unidades de cota. Comandos de resposta no YouTube devem ficar desligados por padrão, como já acontece com os de pontos.
- `!title` e `!game` e moderação exigem novos escopos da Twitch. Isso pede um novo botão de autorização, como já existe para chat e alertas ("Autorizar moderação").
- A aba "Comandos" pode reaproveitar `pages/live-common.js` (formulário pelo esquema) e a validação em `assets/js/widgets/settings.js`, como as outras páginas da Fase 3.
