# StreamFantas — Arquitetura

Plataforma de overlays para lives da Twitch e do YouTube (estilo StreamElements): multichat, editor de overlays com URL para o OBS, alertas, metas, pontos dos espectadores, sorteios e sorteios com minigame.

Este documento descreve a arquitetura completa. A Fase 1 (esta) entrega só o esqueleto do site e o login/vínculo de contas; o resto está planejado na seção 7.

---

## 1. Visão geral

```
 Navegador do streamer                    Cloudflare (Worker "streamfantas-api")          Plataformas
 (GitHub Pages, site estático)            ─────────────────────────────────────────           ─────────────
 ┌──────────────────────────┐   HTTPS    ┌─────────────────────────────────────────┐   OAuth   ┌──────────┐
 │ painel, editor, multichat│──────────▶│ rotas /auth/*  (OAuth Twitch e Google)   │◀────────▶│  Twitch  │
 │ (token de sessão próprio)│◀── WSS ───│ rotas /api/*   (perfil, overlays, etc.)  │ EventSub  │  Helix   │
 └──────────────────────────┘            │ /eventsub      (webhooks da Twitch)     │◀──────────│ EventSub │
 ┌──────────────────────────┐            │                                         │           └──────────┘
 │ OBS: fonte de navegador  │◀── WSS ───│ Durable Object "Canal" (1 por streamer):│  polling  ┌──────────┐
 │ overlay.html#id.chave    │            │  WebSockets (hibernação), fila de       │◀─────────▶│ YouTube  │
 └──────────────────────────┘            │  alertas, pontos, sorteio, minigame,    │  (alarme) │ Data API │
                                         │  leitura do chat do YouTube             │           └──────────┘
                                         └───────────────┬─────────────────────────┘
                                                         │ REST (conta de serviço)
                                                ┌────────▼─────────┐
                                                │ Firestore        │
                                                │ gdmbot-141e7     │
                                                │ coleções ovl_*   │
                                                └──────────────────┘
```

- **Site**: estático no GitHub Pages (`fantasfor.github.io/streamfantas`), mesma estrutura das wikis: SPA com rotas por `#`, páginas em `pages/`, componentes em `components/`, textos PT/EN em `assets/js/i18n.js`.
- **Backend**: um Cloudflare Worker novo, `streamfantas-api`, separado do `gdmbot-loja`. Código na pasta `servidor/` deste projeto.
- **Tempo real**: Durable Objects (um por streamer) com WebSockets, a partir da Fase 2.
- **Dados**: Firestore do projeto `gdmbot-141e7`, coleções com prefixo `ovl_`, acessadas só pelo Worker.

## 2. Hospedagem: por que assim

| Opção | Prós | Contras | Decisão |
|---|---|---|---|
| GitHub Pages (site) | grátis, já usado nas wikis, deploy por `git push` | só arquivos estáticos | **site aqui** |
| Worker novo (API) | grátis até 100 mil requisições/dia, HTTPS, segredos guardados no painel, perto do usuário | limites de CPU por requisição | **backend aqui** |
| Reaproveitar o `gdmbot-loja` | um deploy só | mistura pagamentos com overlays; um erro em um derruba o outro; segredos demais no mesmo lugar | não |
| Durable Objects | WebSocket com estado, um "dono" por canal, alarmes (timer) e SQLite embutido; com a API de hibernação, conexão parada não gasta tempo | um pouco mais de código | **tempo real aqui** (Fase 2) |
| Firebase (Firestore) | já existe, o usuário já faz deploy das regras, a regra final das wikis já nega tudo que não está listado | cota grátis de 20 mil gravações/dia | **dados frios** (perfil, configurações, histórico) |
| Cloudflare D1/KV | mesmo lugar do Worker | mais um serviço para o usuário aprender | não por enquanto |

**Por que separar o Worker**: o `gdmbot-loja` mexe com dinheiro (Mercado Pago, licenças). O overlay vai receber webhooks da Twitch o tempo todo e ter WebSockets abertos durante as lives. Separados, um deploy errado em um não derruba o outro, e cada um tem só os segredos que precisa.

**Por que dados quentes no Durable Object e frios no Firestore**: pontos de espectador mudam a cada mensagem do chat. Gravar cada mudança no Firestore estouraria a cota grátis (20 mil gravações/dia) em uma live. Por isso o Durable Object de cada canal guarda os contadores no próprio SQLite dele e grava um resumo no Firestore de tempos em tempos (por exemplo, a cada 5 minutos e no fim da live). O Firestore guarda o que muda pouco: perfil, contas vinculadas, overlays, configurações e histórico de sorteios.

**Custos**: o plano grátis da Cloudflare (Workers e Durable Objects com SQLite) e o plano grátis do Firebase (Spark) devem bastar para começar. Se a plataforma crescer, o Workers Paid custa US$ 5/mês. Os limites exatos mudam: conferir na página de preços antes de abrir para outros streamers.

**Domínio próprio (mais tarde)**: para publicar o app do Google para qualquer pessoa (sair do modo de teste), o Google pede um domínio verificado. Um domínio próprio (ex.: `streamfantas.com.br`, com `api.` apontando para o Worker) resolve isso e também deixa as URLs mais bonitas. Não é necessário na Fase 1.

## 3. Como receber os eventos

### 3.1 Twitch

**EventSub por webhook** (não por WebSocket): a Twitch faz um POST no Worker (`/eventsub`) a cada evento.
- Funciona com o token de app (client credentials) do Worker, desde que o streamer já tenha autorizado os escopos pelo nosso site. Não precisa manter conexão aberta.
- O Worker confere a assinatura HMAC-SHA256 (`Twitch-Eventsub-Message-Signature` sobre `id + timestamp + corpo`, com um segredo próprio), recusa mensagens com mais de 10 minutos, ignora `message-id` repetido e responde o `webhook_callback_verification` com o `challenge`.
- Depois entrega o evento ao Durable Object do canal, que manda para os overlays abertos.
- Assinaturas usadas (cada uma liga só quando o streamer ativa o recurso):

| Evento | Assinatura EventSub | Escopo pedido ao streamer |
|---|---|---|
| Chat (ler) | `channel.chat.message` | `user:read:chat`, `user:bot`, `channel:bot` |
| Chat (enviar, ex.: "!pontos") | API `POST /helix/chat/messages` | `user:write:chat` |
| Seguidor | `channel.follow` (v2) | `moderator:read:followers` |
| Sub, resub, sub de presente | `channel.subscribe`, `channel.subscription.message`, `channel.subscription.gift` | `channel:read:subscriptions` |
| Bits | `channel.cheer` | `bits:read` |
| Raid | `channel.raid` | nenhum |
| Pontos do canal (resgates) | `channel.channel_points_custom_reward_redemption.add` | `channel:read:redemptions` |
| Live começou/terminou | `stream.online`, `stream.offline` | nenhum |

**Feito na Fase 2**: chat (ler e enviar). O streamer clica em "Autorizar chat da Twitch" (vínculo com `perm=chat`, que pede os 4 escopos de chat) e depois em "Ativar chat da Twitch" (o Worker cria a assinatura `channel.chat.message` com o token de app e guarda o id em `ovl_settings/{uid}.twitchChat`). Se a Twitch revogar a assinatura, o webhook `revocation` desliga o chat e o Multichat pede para autorizar de novo. Um login comum (sem escopos) não troca um token que já tem os escopos de chat.

**Feito na Fase 3**: alertas. "Autorizar alertas da Twitch" é um vínculo com `perm=alerts`, que pede os escopos do chat **mais** `moderator:read:followers`, `channel:read:subscriptions`, `bits:read` e `moderator:read:chatters` (a Twitch troca o token inteiro a cada autorização, então o pedido repete os do chat para não perdê-los). "Ativar alertas da Twitch" cria 8 assinaturas: `channel.follow` v2, `channel.subscribe`, `channel.subscription.message`, `channel.subscription.gift`, `channel.cheer`, `channel.raid` (condição `to_broadcaster_user_id`), `stream.online` e `stream.offline`; os ids ficam em `ovl_settings/{uid}.twitchAlerts.subIds` e são cancelados ao desvincular a Twitch ou excluir a conta. O id do evento é o `Twitch-Eventsub-Message-Id`, então reenvios são descartados no Durable Object. `channel.subscribe` com `is_gift` é ignorado (o alerta é o do presente). Os resgates de **pontos do canal da Twitch** (`channel_points_custom_reward_redemption`) ficaram de fora: a loja usa os pontos do próprio site, que valem nas duas plataformas. `moderator:read:chatters` serve para `GET /helix/chat/chatters` (pontos por tempo para quem está no chat sem falar), no máximo a cada 5 minutos.

**IRC**: não vamos usar. A leitura e o envio de chat pela EventSub + Helix fazem o mesmo sem manter uma conexão TCP aberta (o que um Worker não faz bem), e a Twitch recomenda esse caminho hoje. Se um dia faltar algo, o Durable Object pode abrir uma conexão IRC por WebSocket só durante a live.

### 3.2 YouTube (cota baixa: planejar)

O YouTube não tem webhook para chat nem para alertas. Tudo vem do **chat da live** (`liveChatMessages.list`): mensagens, Super Chat, Super Sticker, novos membros, marcos de membro e presentes de assinatura.

**Cota**: 10.000 unidades por dia **por projeto do Google Cloud** (somando todos os streamers que usarem o site). Custos principais:

| Chamada | Custo | Uso |
|---|---|---|
| `liveChatMessages.list` | 5 | ler o chat (mensagens, Super Chat, membros) |
| `liveBroadcasts.list?mine=true` | 1 | achar a live ativa e o `liveChatId` |
| `subscriptions.list?myRecentSubscribers=true` | 1 | novos inscritos (só quem deixa a inscrição pública) |
| `channels.list?mine=true` | 1 | dados do canal no login |
| `liveChatMessages.insert` | 50 | responder no chat (usar pouco) |
| `search.list` | 100 | **nunca usar** |

Conta: ler o chat a cada 5 s = 720 leituras/hora = 3.600 unidades/hora. **A cota inteira acaba em menos de 3 horas de uma única live.** Plano:

1. **Só ler quando precisa**: o Durable Object lê o chat só quando a live está ativa **e** há um overlay ou o painel aberto. Sem ninguém olhando, para.
2. **Intervalo adaptável**: respeita o `pollingIntervalMillis` que o YouTube devolve, mas com mínimo de 10 s com chat calmo e 6 s com chat movimentado. Com 10 s: 1.800 unidades/hora.
3. **Achar a live barato**: `liveBroadcasts.list` (1 unidade) só quando o streamer clica em "Estou ao vivo" ou quando chega o `stream.online` da Twitch (para quem faz live nos dois). Nunca `search.list`.
4. **Orçamento por canal**: cada canal tem um teto diário de unidades (ex.: 4.000 no começo). Perto do teto, o intervalo aumenta e o painel avisa.
5. **Inscritos**: `subscriptions.list` a cada 60 s durante a live (60 unidades/hora).
6. **Contador**: o Durable Object de cada canal guarda as unidades gastas no dia (dia do Pacífico) e mostra no Multichat ("Cota de hoje: X de 4.000"). O teto é a variável `YT_DAILY_BUDGET` do `wrangler.toml`.
7. **Pedir mais cota**: quando houver outros streamers usando, pedir aumento de cota no formulário de auditoria do YouTube (exige seguir a política de dados da API do YouTube).
8. **Ainda a avaliar**: o método de chat por streaming (`liveChatMessages.streamList`), que mantém uma conexão aberta em vez de perguntar de tempos em tempos e pode gastar bem menos cota. A Fase 2 usa a leitura comum (`list`); se o streaming valer a pena, troca só a parte de leitura dentro do Durable Object (`src/canal.js`).

**Feito na Fase 2**: botão "Ler o chat da live do YouTube" no Multichat (acha a live com `liveBroadcasts.list`, 1 unidade, e lê com `liveChatMessages.list`, 5 unidades); espera de 10 s com chat calmo, 6 s com chat movimentado, 20 s passando de 80% do teto; para sozinho no teto, quando a live acaba ou depois de 2 minutos sem painel nem overlay aberto. Na primeira leitura, Super Chats e membros antigos não viram alerta. Enviar no YouTube (50 unidades por mensagem) é opcional e pede o escopo `youtube.force-ssl` só para quem ligar.

**Feito na Fase 3**: Super Chat e Super Sticker trazem o valor numérico (`amountMicros` / 1.000.000) para as variações de alerta e as metas; Super Sticker (`supersticker`) e marco de membro (`milestone`) viraram tipos próprios. Respostas dos comandos de pontos no YouTube vêm desligadas (50 unidades cada). Os **inscritos novos** do YouTube (`subscriptions.list?myRecentSubscribers`, item 5) ficaram de fora: só mostra quem deixa a inscrição pública, sem hora certa, e gastaria cota o tempo todo.

## 4. Modelo de dados (Firestore, coleções `ovl_`)

As regras do Firestore das wikis já terminam com `match /{document=**} { allow read, write: if false; }`. Por isso **as coleções `ovl_` ficam fechadas para o navegador sem mudar nenhuma regra**: só o Worker, com a conta de serviço, lê e grava. Na Fase 1 não há deploy de regras.

| Coleção / documento | Conteúdo | Fase |
|---|---|---|
| `ovl_users/{uid}` | nome, foto, idioma, datas, resumo das contas vinculadas (`accounts.twitch = {id, login, name, avatar}`, `accounts.youtube = {id, title, avatar, channelId}`) | 1 |
| `ovl_accounts/{provedor}_{idNoProvedor}` (ex.: `twitch_12345`, `youtube_<id Google>`) | `{uid}`. Índice único: uma conta da Twitch ou do Google só pode estar em um perfil | 1 |
| `ovl_tokens/{uid}_{provedor}` | tokens de acesso e de renovação **cifrados** (AES-GCM), escopos, validade | 1 |
| `ovl_sessions/{sha256(token)}` | sessão do site: `{uid, criada, expira}`. O token puro nunca é gravado | 1 |
| `ovl_handoffs/{sha256(código)}` | login a concluir: perfil + tokens cifrados, válido por 2 minutos e apagado no primeiro uso | 1 |
| `ovl_overlays/{overlayId}` | dono (`uid`), nome, widgets (`{id, type, name, x, y, w, h, hidden, props}`, validados pelo `assets/js/widgets/schema.js` no servidor), `keyHash`, `keyEnc` (chave cifrada, para o dono copiar a URL de novo), `keyVersion` | 2 |
| `ovl_settings/{uid}` | estado das ligações com a Twitch: `twitchChat {enabled, subId, revoked}`, `twitchAlerts {enabled, subIds, failed}` | 2–3 |
| `ovl_config/{uid}` | configurações do streamer, validadas por `assets/js/widgets/settings.js`: `alerts {global, types}`, `goals [...]`, `points {..., store}`, `moderation {bannedWords, blockedUsers, ...}`. Uma cópia fica no Durable Object | 3 |
| `ovl_viewers/{uid}_{0..9}` | pontos dos espectadores, espalhados em 10 documentos pelo id (`{"tw_123": {k, p, id, n, pts, earned, ls, to?, links?}}`). O Durable Object grava aqui em lote a cada 10 minutos só quem mudou: no máximo 10 gravações por cópia, não importa quantos espectadores. Uma live de 4 h gasta no pior caso ~240 das 20 mil gravações grátis do dia | 3 |
| `ovl_events/{uid}/items/{id}` | (não feito) histórico longo de alertas para relatórios; hoje os últimos 30 ficam no Durable Object | 5 |
| `ovl_giveaways/{id}` | sorteios: regras, participantes, semente do minigame, vencedor | 4 |
| `ovl_usage/{dia}` | (planejado) total de cota do YouTube do projeto inteiro, somando os canais | 3 |

**Durable Object "Canal"** (um por `uid`, Fase 2 em diante), com SQLite próprio. Na Fase 2 guarda: conexões abertas (painel e overlays, com a API de hibernação), os últimos 30 eventos (seguidor, sub, Super Chat...), o estado da leitura do YouTube (`liveChatId`, `nextPageToken`) e as unidades de cota do dia. As últimas 60 mensagens de chat ficam só na memória (se o objeto "dormir", o histórico de chat recomeça; os eventos continuam). Depois: fila de alertas, pontos do dia, estado do sorteio/minigame.

**Tempo real (Fase 2)**: o painel pede um bilhete de 60 s (`POST /api/realtime/ticket`, com a sessão) e abre `wss://…/ws?ticket=…`. O OBS manda o id e a chave do overlay no corpo de `POST /api/overlay/connect` e recebe o overlay + um bilhete. O Worker confere a origem e o bilhete e repassa a conexão ao Durable Object do canal. Mensagens: `hello`, `history`, `event`, `overlay` (o editor salvou: o OBS redesenha na hora), `status`, `revoked`.

**Fase 3 no Durable Object** (`src/canal.js`, `src/points.js`):
- **Um alarme para tudo**: cada tarefa (`yt` = ler o YouTube, `tick` = minuto dos pontos) guarda a próxima hora em `tasks`, e o alarme dispara na mais próxima.
- **Ordem de cada evento**: descarta repetido → moderação (bloqueado some do chat ou fica sem alerta; palavras proibidas viram `***` no texto do alerta e, se ligado, no chat) → pontos e comandos (só eventos reais; teste não conta) → metas → histórico → envia a todos.
- **Pontos**: espectador = `tw:<id>` ou `yt:<id do canal>`, separados por plataforma. `!unir` gera um código de 4 números (10 min) para digitar no chat da outra plataforma; as contas ficam ligadas (`to` / `links`) e os pontos somados na primeira. O minuto de live (`tick`) dá pontos a quem falou nos últimos 10 minutos e, na Twitch, a quem está na lista do chat. O storage do Durable Object é gravado a cada minuto (só quem mudou); o Firestore recebe a cópia a cada 10 minutos (`saveViewers`). Se o Durable Object começar vazio, recupera a cópia do Firestore. Respostas no chat: no máximo 15 a cada 30 s; `!pontos` 10 s por pessoa; `!top` e `!loja` 20 s.
- **Live**: `stream.online/offline` da Twitch, a leitura do chat do YouTube ou o botão "Estou ao vivo" (página Pontos).
- **Fila de alertas**: fica em cada widget de alerta no OBS (um de cada vez, saída, intervalo e o próximo). O servidor só guarda `paused` e manda `alertctl {paused, skip}`.
- **Mensagens novas**: `config` (visual dos alertas e nome dos pontos; sem a lista de bloqueados), `goals`, `top` (20 primeiros, no máximo a cada 10 s), `alertctl`, `celebrate`.

**Fase 4 no Durable Object** (`src/giveaway.js`, lógica em `assets/js/games/`):
- **Sorteio**: um por canal (`gw` no storage). Abrir gera uma semente aleatória e mostra só o SHA-256 dela (`seedHash`, compromisso). Entrada pela palavra-chave no chat real (não bloqueado), com filtros: plataforma, só seguidores (Twitch, `GET /helix/channels/followers`, guardado em cache), só subs/membros, custo em pontos (devolvido se cancelar) e peso (sub/membro). Máximo de 5000 inscritos. Tarefas novas no alarme: `gwClose` (tempo limite), `gwAnnounce` (anuncia o ganhador quando a animação termina) e `game`.
- **Resultado**: semente do sorteio n = `<semente>:<n>`. Sorteio comum = escolha com peso pelo gerador `cyrb128 + sfc32` (só contas inteiras). Minigame = até 200 jogadores pré-escolhidos com peso e uma simulação determinística em rodadas fixas (`assets/js/games/logic.js`, o mesmo arquivo no servidor e no OBS). O servidor roda a versão rápida (`lite`) para saber o vencedor e a duração; o OBS roda a versão completa só para desenhar (`games/view.js`, Canvas).
- **Comandos do chat no minigame** (`!atacar`, `!defender`, `!turbo`): só de quem está no jogo, com intervalo por pessoa; o servidor grava `{r, i, c}` e aplica na rodada `atual + 1` (corrida: + 2), e manda `gameInput` para todos. Como os comandos ficam gravados, a partida pode ser refeita igual.
- **Auditoria**: cada sorteio feito vira `gwh:<data>` (no máximo 20) com semente, lista `[nome, plataforma, peso]`, pré-escolhidos, comandos e ganhador. "Conferir" (página Sorteio) refaz tudo no navegador.
- **Mensagens novas**: `gw` (estado público, no máximo a cada 0,8 s), `game` (com `now` = relógio do servidor, para o OBS sincronizar), `gameInput`, `gameEnd`.
- **Teste com bots**: nomes falsos, sem anúncio no chat e marcados como teste no histórico.
- **Como mostrar o vencedor (0.7.0)**: roleta, caixas, roda girando, nomes desaparecendo ou direto, com duração escolhida (`revealTime`). O servidor sorteia antes e manda `draw {style, secs, names}`; `names` (`pickNames`) é só para desenhar a roda e a grade e traz o vencedor marcado. `gwAnnounce` espera `secs` + 1,5 s.

**Aba Comandos (0.7.0, `src/commands.js`, opções em `assets/js/commands-spec.js`, parte `commands` das configurações)**:
- Ordem no chat: comandos de pontos (`points.js`) primeiro; depois os personalizados e os prontos (`!uptime !followage !accountage !so !game !title !comandos`); depois a palavra-chave do sorteio. Nomes de pontos e do minigame ficam reservados.
- Permissão por insígnia: todos, sub/membro/VIP, moderador/dono. Tempo de espera geral e por pessoa (moderador não espera). Resposta limpa por `safeReply` (nunca começa com `/`, `.` ou `!`).
- Comandos prontos leem a Helix com o token de app (`streams`, `channels`, `users`); `!followage` usa o token do streamer com `moderator:read:followers` (alertas). Nenhum escopo novo.
- Temporizadores: tarefa `timers` no alarme a cada minuto, só ao vivo, no máximo um envio por minuto, com mínimo de mensagens do chat desde o último envio (contagem guardada em `timers`). YouTube só se o temporizador pedir; respostas de comando no YouTube só com `replyYouTube`.
- `POST /api/commands/test`: o painel vê a resposta sem mandar no chat.

**0.8.0: simulador, labels, espectadores, emotes, enquete e loja**:
- **Simulador** (`POST /api/simulate`, `simEvent` em `events.js`): monta o evento no formato real com `sim: true` (não `test`) e o passa por `publish`, então conta para metas, pontos, labels, sorteio, enquete e loja. As respostas do bot são juntadas e devolvidas ao painel, sem ir para o chat. Os espectadores simulados usam chaves `tw:sim-*`, ficam fora da cópia no Firestore e saem com o tipo `clear`. `real: false` vira um evento de teste comum (só na tela).
- **Labels e espectadores** (`stats.js`, guardado em `stats`): último de cada tipo, maior bits/Super Chat da live, top do dia e da semana (fuso de São Paulo, semana começa na segunda, até 300 nomes) e contadores da live (zeram quando uma live começa mais de 30 min depois da anterior). Espectadores: tarefa `viewers` no alarme, só com a live no ar e alguém conectado; Twitch a cada 60 s (token de app), YouTube `videos.list liveStreamingDetails` a cada 120 s (1 de cota) e só abaixo de 90% do orçamento.
- **Emotes de terceiros** (`emotes3p.js`, guardado em `emotes3p`): lista global e do canal da 7TV, BetterTTV e FFZ, renovada a cada 6 h em segundo plano; as palavras viram partes `emote` nas mensagens (Twitch e YouTube). Endereços só `https` dos CDNs liberados em `EMOTE_HOSTS`.
- **Enquete** (`poll.js`, guardado em `poll` e `pollHistory`): 2 a 6 opções, tempo de 0 (até encerrar) ou 10 a 3600 s (tarefa `pollEnd`). Um voto por pessoa (contas unidas contam uma vez), pode trocar. Os votos são apagados ao encerrar; fica só a contagem.
- **Loja** (`shop.js`, guardado em `shop` e `redemptions`): `points.js` reconhece `!resgatar N [texto]` e entrega a `Shop`, que confere estoque, limite por pessoa, esperas, texto e pontos, desconta e grava. Com aprovação, vai para a fila; aprovar publica o alerta de resgate (com imagem e som do item); recusar devolve os pontos. Vitrine pública: `GET /api/store/public?c=` com código selado pelo cofre (finalidade `shop`), sem login, só itens ligados.

## 5. Segurança

**Login e vínculo (OAuth feito pelo Worker)**
- O Worker é o único que conhece o client secret da Twitch e do Google. O navegador nunca vê tokens das plataformas.
- **state**: valor aleatório guardado em um cookie do próprio Worker, cifrado (AES-GCM), `HttpOnly`, `Secure`, `SameSite=Lax`, válido por 10 minutos e preso ao caminho `/auth`. Na volta, o `state` da URL tem que ser igual ao do cookie. Isso impede que outra pessoa conclua um login no seu navegador.
- **PKCE com o Google**: o Worker gera o `code_verifier` e manda só o `code_challenge` (S256). A Twitch não usa PKCE; lá a proteção é o `state` + client secret.
- **PKCE entre o site e o Worker**: o site cria o próprio `code_verifier`, manda só o desafio ao começar. O Worker devolve ao site um código de uso único (cifrado, válido por 2 minutos), na parte `#` da URL, que não vai para servidores nem para o `Referer`. O site troca esse código + o verifier por um token de sessão. Quem copiar o código sozinho não consegue nada.
- **Endereço de volta**: só para origens da lista `ALLOWED_ORIGINS` (site publicado e `localhost:8800`). Nada de redirecionamento aberto.
- **Nada é gravado no perfil na volta da plataforma**: o Worker guarda o resultado num registro de uso único (`ovl_handoffs`) e só cria a sessão ou faz o vínculo quando o site prova, com o verifier PKCE, que é a mesma aba que começou.
- **Vínculo**: para vincular a segunda conta, o site pede ao Worker um "bilhete" curto (5 minutos), cifrado e preso ao desafio PKCE daquele clique. Na troca final o Worker também exige a sessão do mesmo perfil, então um bilhete copiado não serve para ninguém. Uma conta já usada em outro perfil não é roubada: o site avisa e não mexe em nada. Desvincular só é possível se sobrar pelo menos uma conta, e o token daquela plataforma é revogado.

**Sessão do site**
- Token aleatório de 256 bits, guardado no `localStorage` do site e enviado como `Authorization: Bearer`. No Firestore fica só o hash SHA-256. Validade de 30 dias; "Sair" apaga a sessão no servidor.
- Não usamos cookie para a sessão porque o site (github.io) e o Worker (workers.dev) são domínios diferentes, e navegadores bloqueiam cookies de terceiros.
- CORS só para as origens permitidas. Sem `eval`, sem `innerHTML` com texto de usuário.

**Tokens guardados só no servidor**: tokens de acesso e de renovação ficam no Firestore cifrados com uma chave derivada (HKDF) do segredo `OVL_SECRET`, que só existe no Worker. Mesmo quem ler o banco não consegue usar os tokens.

**Permissões mínimas**
- Na Fase 1, o login pede só a identidade: Twitch sem nenhum escopo extra; Google com `openid`, `profile` e `youtube.readonly` (para saber qual é o canal). Sem e-mail.
- Cada recurso novo pede o escopo dele só quando o streamer liga o recurso (autorização incremental), com tela explicando o porquê.

**URLs de overlay**
- Formato: `https://fantasfor.github.io/streamfantas/overlay.html#<overlayId>.<chave>`. A chave (128 bits) fica depois do `#`, então não vai para os logs do GitHub nem do Worker.
- O overlay manda a chave no corpo de um POST (nunca em endereço), o Worker compara o SHA-256 com o `keyHash` guardado e devolve um bilhete de WebSocket de 60 s, cifrado e preso ao overlay e à versão da chave.
- A chave só permite **mostrar** aquele overlay. Não dá acesso ao painel nem a outros overlays.
- Botão "Gerar nova chave" troca a chave na hora: o Durable Object fecha (código 4001) os OBS que usavam a versão antiga, e a URL antiga não conecta mais. Excluir o overlay faz o mesmo.
- Eventos de teste (botão "Testar") vão só para o painel e os overlays do próprio streamer; ninguém no chat vê.
- "Entrar como teste" existe só no teste local: o servidor só aceita com `DEV_LOGIN=1`, banco em memória e endereço local/rede de casa.

**Webhooks da Twitch**: assinatura HMAC conferida com comparação em tempo constante, mensagens antigas recusadas, IDs repetidos ignorados.

**Conteúdo do chat nos overlays**: todo texto de espectador é tratado como texto puro (`textContent`), nunca HTML. Emotes só de endereços oficiais da Twitch/YouTube. Isso evita que alguém "injete" código no OBS do streamer pelo chat.

**Dados pessoais (LGPD)**: página de privacidade, botão "Excluir minha conta" (apaga perfil, vínculos, tokens e sessões, e revoga os tokens nas plataformas). Os dados do YouTube seguem a política de dados da API do YouTube (uso limitado ao recurso).

**Limite de pedidos (Fase 5)**: janela fixa de 1 minuto por IP (`CF-Connecting-IP`), na memória de cada instância do Worker: 30/min para login, troca do código, bilhete de vínculo e conexão do OBS; 60/min para abrir WebSocket; 300/min para o resto da API. O webhook da Twitch (`/eventsub`) fica de fora porque já confere a assinatura HMAC. Sem o cabeçalho (PC e testes) não limita. Resposta `429 rate_limited` com `Retry-After`. Não é um limite global exato (várias instâncias), mas barra abuso de um endereço sem custo; um limite global exigiria Durable Object ou o Rate Limiting da Cloudflare.

**Arquivos enviados (Fase 6)**: ficam no Durable Object do canal (armazenamento SQLite, incluso no plano grátis), em pedaços de 120 KB (`mchunk:<id>:<nnn>`) mais um índice (`media:index`). Limites: 5 MB por arquivo, 40 MB e 60 arquivos por conta. O tipo é decidido pelos primeiros bytes (PNG, JPG, GIF, WEBP, MP3, OGG, WAV); SVG e HTML são recusados. Endereço público `/m/<dono cifrado>/<id>.<ext>`: o uid vai cifrado pelo cofre (uso `media`), então não aparece e não dá para adivinhar arquivos de outra pessoa. Resposta com `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, cache de 1 dia (Cache API da Cloudflare). Limites por IP: 20 envios/min e 600 leituras/min. Por que não R2: o R2 pede cartão cadastrado mesmo no plano grátis; o Durable Object já existe e não precisa de configuração. Se um dia o espaço apertar, dá para trocar só `src/media.js` por R2.

**Página web no overlay (Fase 6)**: widget `web` com `<iframe sandbox="allow-scripts">` (sem `allow-same-origin`, `allow-top-navigation`, `allow-popups` e `allow-forms`), só https (`safeFrameUrl`), `referrerpolicy=no-referrer`. CSP das páginas: `frame-src https:` e `media-src` para sons e vídeos.


## 6. Organização do código

```
streamfantas/                 (repositório; a pasta no PC continua fantasfor-overlay/)
  index.html                 casca do site (SPA)
  overlay.html               página que o OBS abre (#<id>.<chave>)
  components/sidebar.html    barra lateral
  pages/*.html               páginas (home, entrar, painel, multichat, editor, alertas, metas, pontos, moderacao,
                             sorteio, minigames, ajuda, privacidade, em-breve)
  assets/css/                mesmo padrão das wikis, cores roxo Twitch + vermelho YouTube; widgets.css (OBS e editor)
  assets/js/                 main.js (rotas), i18n.js + strings-fase2/3/4/5.js (PT/EN), config.js,
                             session.js (login), realtime.js (WebSocket), overlay.js (OBS), pages/*.js
                             (pages/live-common.js: formulário pelo esquema e salvamento das páginas da Fase 3)
  assets/js/widgets/         schema.js (tipos de widget e validação: usado também pelo servidor), render.js (desenho),
                             settings.js (alertas, metas, pontos, moderação: validação, censura, variações)
  assets/js/games/           rng.js (gerador com semente), logic.js (sorteio e simulação dos 3 minigames, usado também
                             pelo servidor), giveaway-spec.js (opções do sorteio), view.js (desenho dos minigames em Canvas)
  assets/data/updates.json   notas de atualização
  servidor/                  Cloudflare Worker "streamfantas-api"
    src/worker.js            rotas de login/conta + classe do Durable Object "Canal"
    src/realtime.js          rotas da Fase 2: overlays, tempo real, multichat, /eventsub, eventos de teste
    src/canal.js             lógica do Durable Object (WebSockets, histórico, leitura do YouTube com cota,
                             moderação, metas, pontos, fila de alertas)
    src/canal-deps.js        o que o Durable Object usa de fora (tokens, Twitch, Firestore)
    src/points.js            pontos e comandos do chat
    src/ratelimit.js         limite de pedidos por IP
    src/media.js             arquivos enviados (Fase 6): tipo pelos bytes, pedaços no Durable Object
    src/giveaway.js          sorteio, minigames, comandos do jogo e histórico
    src/commands.js          aba Comandos: comandos personalizados, prontos e temporizadores (0.7.0)
    src/stats.js             labels (último/maior/top/contadores da live) e espectadores ao vivo (0.8.0)
    src/poll.js              enquete pelo chat (!votar) com tempo e resultado no chat (0.8.0)
    src/shop.js              loja: estoque, limites, esperas, fila de aprovação e devolução (0.8.0)
    src/emotes3p.js          emotes 7TV, BetterTTV e FrankerFaceZ marcados nas mensagens (0.8.0)
    src/viewers-store.js     cópia dos pontos no Firestore (10 documentos por canal)
    src/overlays.js          overlays e chaves secretas
    src/events.js            formato único dos eventos (Twitch, YouTube, teste)
    src/twitch.js            EventSub (assinatura, verificação HMAC) e envio de chat
    src/youtube.js           chamadas e custos da API do YouTube
    src/tokens.js            tokens das plataformas (renovação)
    src/oauth.js             Twitch e Google
    src/accounts.js          perfis, vínculos, sessões
    src/crypto.js            cifra, HMAC, PKCE
    src/firestore.js         Firestore por REST (conta de serviço)
    src/memory-store.js      banco em memória (testes e modo local sem Firebase)
    test/*.test.js           testes (npm test)
  tools/dev_server.py        servidor local sem cache
```

## 7. Plano das fases

| Fase | Entrega | Principais peças |
|---|---|---|
| **1 (feita)** | Esqueleto do site, login com Twitch e com Google/YouTube, vínculo das duas contas no mesmo perfil, arquitetura | Worker com OAuth, sessões e testes; páginas home, entrar, painel |
| **2 (feita, 0.2.0)** | Multichat + editor de overlays (widgets: chat, texto, imagem, relógio/contador, últimos eventos; botões "Testar") | Durable Object "Canal" com WebSockets; EventSub de chat da Twitch; leitura do chat do YouTube com orçamento de cota; página Multichat (painel) e widget de chat no OBS; editor visual (arrastar, fontes, cores, prévia ao vivo); `overlay.html` com chave revogável |
| **3 (feita, 0.3.0)** | Alertas, metas, pontos e moderação | EventSub (follow, subs, gift, bits, raid, live); Super Chat, Super Sticker, membros e marcos do YouTube; alertas com imagem/GIF, som, texto com variáveis, animações e variações por valor, fila com pausar/pular, leitura em voz com filtro; metas com barra, data final e comemoração; pontos por tempo, mensagem e apoio, comandos `!pontos !top !dar !loja !resgatar !unir`, loja, ranking, gravação em lote; palavras proibidas e espectadores bloqueados; páginas Alertas, Metas, Pontos e Moderação; widgets Alertas, Meta e Top de pontos |
| **4 (feita, 0.4.0)** | Sorteio e minigames | Sorteio por palavra-chave no chat, filtros (seguidor/sub/membro, mínimo de pontos), sorteio com peso; minigames: arena medieval todos contra todos, arena de tiro, corrida de carrinhos. Simulação **determinística** com semente: o Durable Object sorteia a semente e calcula o vencedor; o overlay só desenha a mesma simulação (Canvas). Assim o resultado não depende do PC do streamer e pode ser auditado |
| **5 (feita, 0.5.0)** | Ajuda e publicação | Página Ajuda; acessibilidade (pular para o conteúdo, foco no título, `aria-current`, Esc no menu); limite de pedidos por IP no Worker (`src/ratelimit.js`); GitHub Actions com `OVERLAY_API_URL` opcional; passo a passo para leigo. As sugestões abaixo continuam abertas |
| **6 (feita, 0.6.0)** | Arquivos, perfis e minigames | Envio de imagem/GIF/som (`src/media.js`); perfis de alertas (`alerts.profiles`, widget com `profile`); versões do chat com nome na página Multichat; chat configurável; bônus de sub/membro nos minigames (`gameBonus`, algoritmo `fo-games-2` com cobertura na arena de tiro; registros `fo-games-1` continuam conferindo); predefinições de sorteio (`presets`); widgets `shape`, `ticker`, `video`, `web`; duplicar overlay; cenários pré-desenhados em canvas fora da tela |

**Sugestões para depois (extras ainda não feitos)**
- Comandos personalizados e temporizadores (mensagens automáticas no chat).
- Moderação com ações na plataforma: filtro de links, apagar mensagem e timeout pelo multichat (a Fase 3 já tem palavras proibidas e bloqueados, só dentro do site).
- Contador de "morte"/placar, contagem regressiva, "Agora tocando".
- Enquetes e previsões unificadas (Twitch + votos pelo chat do YouTube).
- Loja de pontos com mais efeitos (imagem própria por item, TTS pago com pontos) e pontos do canal da Twitch.
- Botão "repetir alerta" no painel e histórico longo de alertas.
- Relatório pós-live: mensagens, novos seguidores/inscritos, picos, ganhadores.
- Integração com o Discord (aviso de "ao vivo") e com o GDMbot.
- Prévia "modo teste" para disparar alertas falsos e ajustar o visual sem estar ao vivo (já planejada nas Fases 3 e 4).
