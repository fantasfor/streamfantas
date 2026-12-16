# StreamFantas — passo a passo para pôr no ar (versão 0.5.0)

> Já publicou antes? Pule para o passo do que mudou: **8** (Fase 2), **9** (Fase 3), **10** (Fase 4) ou **11** (Fase 5).

Você faz isto **uma vez só**, nesta ordem:

1. Criar o app na Twitch.
2. Criar o projeto no Google Cloud (YouTube).
3. Colocar os segredos no servidor.
4. Publicar o servidor (Worker) na Cloudflare.
5. Conferir os endereços de volta (callback).
6. Publicar o site no GitHub Pages.
7. Testar.

**O que você precisa ter:** conta na Twitch (com verificação em duas etapas ligada), conta Google dona do canal do YouTube, a conta da Cloudflare do `gdmbot-loja` e o Node instalado no PC (já está).

**Regra de ouro dos segredos:** "segredo" é qualquer senha de app (client secret, chave do Firebase, `OVL_SECRET`). Segredo **nunca** vai no chat, no código, no GitHub, em print ou em mensagem. Você cola cada um **direto no terminal**, quando o comando `npx.cmd wrangler secret put NOME` pedir. Ao colar, nada aparece na tela: é normal.

### Endereços (copie daqui, exatamente como estão, sem barra no fim)

| Para quê | Endereço |
|---|---|
| Site | `https://fantasfor.github.io/streamfantas/` |
| Privacidade | `https://fantasfor.github.io/streamfantas/privacidade.html` |
| Servidor | `https://streamfantas-api.gdmbot-loja.workers.dev` |
| Volta da Twitch | `https://streamfantas-api.gdmbot-loja.workers.dev/auth/twitch/callback` |
| Volta da Twitch (teste no PC) | `http://localhost:8787/auth/twitch/callback` |
| Volta do YouTube | `https://streamfantas-api.gdmbot-loja.workers.dev/auth/youtube/callback` |
| Volta do YouTube (teste no PC) | `http://localhost:8787/auth/youtube/callback` |

---

## 1. Criar o app na Twitch

1. Entre em <https://dev.twitch.tv/console> com a sua conta da Twitch.
2. Clique em **Applications** e depois em **Register Your Application**.
3. Preencha:
   - **Name**: `StreamFantas` (se disser que o nome já existe, use `StreamFantas GDM`).
   - **OAuth Redirect URLs**: cole a **Volta da Twitch** da tabela. Clique em **Add** e cole também a **Volta da Twitch (teste no PC)**.
   - **Category**: `Website Integration`.
   - **Client Type**: `Confidential`.
4. Marque "não sou um robô" e clique em **Create**.
5. Na lista, clique em **Manage** no app novo e **deixe esta aba aberta**. Você vai precisar de duas coisas no passo 3:
   - o **Client ID** (aparece na tela; não é segredo, mas também vai pelo terminal);
   - o **Client Secret**: ele só aparece quando você clicar em **New Secret**, e uma vez só. Clique nele só na hora do passo 3.

## 2. Criar o projeto no Google Cloud (YouTube)

Use um **projeto novo**, separado do Firebase das wikis. Assim a permissão do YouTube não mexe no login das wikis, e a cota do YouTube (10.000 unidades por dia) fica só para o overlay.

1. Entre em <https://console.cloud.google.com/>. No topo, clique no seletor de projeto > **Novo projeto**. Nome: `streamfantas`. Clique em **Criar** e depois **selecione o projeto novo** no topo.
2. **Ligar a API do YouTube**: menu (☰) > **APIs e serviços** > **Biblioteca**. Procure `YouTube Data API v3`, abra e clique em **Ativar**.
3. **Tela de consentimento** (às vezes se chama "Google Auth Platform" ou "Tela de permissão OAuth"): menu > **APIs e serviços** > **Tela de permissão OAuth** > **Começar**.
   - **Nome do app**: `StreamFantas`. **E-mail de suporte**: o seu.
   - **Público**: `Externo`.
   - **Contato**: o seu e-mail. Aceite a política e clique em **Criar**.
4. **Branding** (Informações do app), se pedir:
   - Página inicial: o endereço do **Site**.
   - Política de privacidade: o endereço de **Privacidade**.
5. **Acesso a dados** (Escopos) > **Adicionar ou remover escopos**. Marque só estes três:
   - `openid`
   - `.../auth/userinfo.profile`
   - `.../auth/youtube.readonly`

   Clique em **Atualizar** e depois em **Salvar**.
6. **Público** > **Usuários de teste** > **Adicionar usuários**: coloque o e-mail da conta Google dona do canal GDM Fantasfor (e de quem mais for testar). **Deixe o app em "Teste"**: não clique em "Publicar app".
7. **Clientes** (Credenciais) > **Criar cliente** (ou **Criar credenciais** > **ID do cliente OAuth**):
   - **Tipo**: `Aplicativo da Web`. **Nome**: `StreamFantas servidor`.
   - **URIs de redirecionamento autorizados**: adicione a **Volta do YouTube** e a **Volta do YouTube (teste no PC)**.
   - Não precisa preencher "Origens JavaScript autorizadas".
   - Clique em **Criar**. Aparecem o **ID do cliente** e a **Chave secreta do cliente**. Deixe a janela aberta para o passo 3. Se baixar o JSON, guarde **fora** da pasta do projeto.

Sobre o modo de teste do Google:
- Ao entrar, o Google mostra "O Google não verificou este app". Clique em **Continuar**: o app é seu.
- Só os e-mails da lista de usuários de teste conseguem entrar (até 100).
- Abrir para qualquer pessoa exige a verificação do Google (o escopo do YouTube é "sensível"). Fica para quando houver outros streamers usando.

## 3. Colocar os segredos no servidor

São 6 segredos. Os nomes são exatamente estes:

| Nome | O que é | De onde vem |
|---|---|---|
| `OVL_SECRET` | senha interna do servidor | gerada no seu PC pelo comando abaixo |
| `TWITCH_CLIENT_ID` | Client ID da Twitch | passo 1 |
| `TWITCH_CLIENT_SECRET` | Client Secret da Twitch | passo 1 (botão **New Secret**) |
| `GOOGLE_CLIENT_ID` | ID do cliente do Google | passo 2.7 |
| `GOOGLE_CLIENT_SECRET` | Chave secreta do cliente do Google | passo 2.7 |
| `FIREBASE_SERVICE_ACCOUNT` | chave do banco (arquivo `.json`) | logo abaixo |

**3.1 Pegar a chave do Firebase.** O servidor usa o mesmo banco das wikis (projeto `gdmbot-141e7`), nas coleções que começam com `ovl_`. As regras do banco já bloqueiam essas coleções para o navegador, então **não precisa mexer nas regras**.
1. Entre em <https://console.firebase.google.com/> > projeto **gdmbot-141e7**.
2. Engrenagem > **Configurações do projeto** > aba **Contas de serviço**.
3. Clique em **Gerar nova chave privada** > **Gerar chave**. Um arquivo `.json` é baixado.
4. Mova esse arquivo para uma pasta **fora** do projeto, por exemplo `%USERPROFILE%\Documents\segredos\`. Nunca dentro de `fantasfor-overlay`.

(Uma chave só para o overlay: se um dia precisar trocá-la, a loja do GDMbot continua funcionando.)

**3.2 Abrir o terminal na pasta do servidor.** Abra o PowerShell e rode:

```powershell
cd "$env:USERPROFILE\Documents\Programas Pyton Prontos\fantasfor-overlay\servidor"
```

Na primeira vez, se o `wrangler` pedir login, ele abre o navegador: entre na conta da Cloudflare do `gdmbot-loja` e autorize. Se ele perguntar se quer **criar o Worker** `streamfantas-api`, responda **Y** (sim).

**3.3 Colocar cada segredo**, um comando por vez. Quando aparecer `Enter a secret value:`, cole o valor e aperte Enter.

`OVL_SECRET` (este é gerado e enviado direto, você nem precisa ver):

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64url'))" | npx.cmd wrangler secret put OVL_SECRET
```

Twitch (cole o Client ID; depois clique em **New Secret** na Twitch e cole o secret):

```powershell
npx.cmd wrangler secret put TWITCH_CLIENT_ID
```

```powershell
npx.cmd wrangler secret put TWITCH_CLIENT_SECRET
```

Google (ID do cliente e chave secreta):

```powershell
npx.cmd wrangler secret put GOOGLE_CLIENT_ID
```

```powershell
npx.cmd wrangler secret put GOOGLE_CLIENT_SECRET
```

Firebase (troque `NOME-DO-ARQUIVO` pelo nome do arquivo baixado no 3.1; o comando lê o arquivo e envia, sem você colar nada):

```powershell
Get-Content "$env:USERPROFILE\Documents\segredos\NOME-DO-ARQUIVO.json" -Raw | npx.cmd wrangler secret put FIREBASE_SERVICE_ACCOUNT
```

Para ver **só os nomes** dos segredos que já estão lá (os valores nunca aparecem):

```powershell
npx.cmd wrangler secret list
```

Também dá para colar pelo painel: <https://dash.cloudflare.com> > **Workers e Pages** > `streamfantas-api` > **Configurações** > **Variáveis e segredos** > **Adicionar** > tipo **Secret**.

**Importante:** não troque o `OVL_SECRET` depois de começar a usar. Isso desloga todo mundo e torna os tokens guardados ilegíveis (cada um precisaria entrar e vincular de novo).

## 4. Publicar o servidor (Worker)

Ainda no PowerShell, na pasta `servidor`. Primeiro os testes (tem que terminar com `fail 0`):

```powershell
npm.cmd test
```

Depois publique:

```powershell
npx.cmd wrangler deploy
```

No fim aparece o endereço `https://streamfantas-api.gdmbot-loja.workers.dev`. O deploy também cria sozinho o "Durable Object" `Canal` (o tempo real), que funciona no plano grátis.

**Conferir:** abra <https://streamfantas-api.gdmbot-loja.workers.dev/api/health>. Tem que aparecer `"ok":true`, `"banco":"firestore"`, `"tempoReal":"ok"` e `"ok"` em `segredo`, `twitch` e `youtube`. Se algo disser "faltando", repita o comando daquele segredo (passo 3.3). Os segredos valem na hora, sem publicar de novo.

## 5. Conferir os endereços de volta (callback)

O login só funciona se os endereços forem **exatamente** estes (sem barra no fim, `https` no publicado):

| Onde | Campo | Endereço |
|---|---|---|
| Twitch (dev.twitch.tv > app > Manage) | OAuth Redirect URLs | `https://streamfantas-api.gdmbot-loja.workers.dev/auth/twitch/callback` |
| Twitch (para testar no PC, opcional) | OAuth Redirect URLs | `http://localhost:8787/auth/twitch/callback` |
| Google Cloud (Clientes > StreamFantas servidor) | URIs de redirecionamento autorizados | `https://streamfantas-api.gdmbot-loja.workers.dev/auth/youtube/callback` |
| Google Cloud (para testar no PC, opcional) | URIs de redirecionamento autorizados | `http://localhost:8787/auth/youtube/callback` |
| Google Cloud (Branding) | Página inicial | `https://fantasfor.github.io/streamfantas/` |
| Google Cloud (Branding) | Política de privacidade | `https://fantasfor.github.io/streamfantas/privacidade.html` |

O site e o endereço de volta para o site já estão no servidor (`servidor/wrangler.toml`: `SITE_URL` e `ALLOWED_ORIGINS`). Só o site publicado e o teste local (`localhost:8800`) podem usar o servidor.

## 6. Publicar o site no GitHub Pages

1. O repositório `streamfantas` (público) recebe esta pasta inteira. O `.gitignore` já impede que `.dev.vars`, `node_modules`, chaves `.json` e configurações locais subam.
2. No GitHub: **Settings** > **Pages** > **Build and deployment** > **Source**: `GitHub Actions`.
3. A cada envio para o `main`, o GitHub publica sozinho (arquivo `.github/workflows/gh-pages.yml`). Ele publica **só o site**: a pasta `servidor` e os documentos não vão para o ar.
4. Em 1 ou 2 minutos o site abre em `https://fantasfor.github.io/streamfantas/`.

**Se o endereço do servidor mudar** (ex.: um domínio próprio), não precisa mexer no código: no GitHub, **Settings** > **Secrets and variables** > **Actions** > aba **Variables** > **New repository variable**, nome `OVERLAY_API_URL`, valor `https://endereco-novo` (sem barra no fim). Depois rode de novo a publicação em **Actions** > **Deploy to GitHub Pages** > **Run workflow**. Não esqueça de trocar também as "Voltas" do passo 5.

## 7. Testar

**No PC (site publicado):**
1. Abra o site e clique em **Entrar com Twitch**. Autorize. Você cai no **Painel** com a Twitch vinculada.
2. No Painel, em **YouTube**, clique em **Vincular**. Escolha a conta Google do canal, clique em **Continuar** no aviso de app não verificado e autorize. O Painel mostra as duas contas.
3. Clique em **Sair** e entre de novo com o **YouTube**: tem que abrir o mesmo perfil, com as duas contas.

**No celular:** abra `https://fantasfor.github.io/streamfantas/`, toque em **Menu** e faça o mesmo teste.

**No PC, antes de publicar (opcional):**
1. Abra `servidor\.dev.vars` no Bloco de Notas (ele já existe e tem um `OVL_SECRET` só de teste). Cole os IDs e secrets da Twitch e do Google nas linhas vazias e salve. Esse arquivo nunca vai para o GitHub.
2. Num PowerShell, suba o servidor:

   ```powershell
   cd "$env:USERPROFILE\Documents\Programas Pyton Prontos\fantasfor-overlay\servidor"; npm.cmd run dev
   ```

3. Em outro PowerShell, suba o site:

   ```powershell
   cd "$env:USERPROFILE\Documents\Programas Pyton Prontos\fantasfor-overlay"; python tools/dev_server.py 8800
   ```

4. Abra <http://localhost:8800>. No teste local os perfis ficam só na memória e somem quando o servidor para.

No celular, o teste local (`http://192.168.3.12:8800`, mesmo Wi-Fi) mostra o visual, mas o login com Twitch/Google só funciona no site publicado. Para testar no celular, use **Entrar como teste** (passo 8). Se o Windows perguntar, permita o Python e o Node na rede privada.

## 8. Fase 2: multichat e editor

**O que você precisa fazer de novo: só publicar o servidor outra vez.** Nada muda nos apps da Twitch e do Google, e não há segredo novo.

```powershell
cd "$env:USERPROFILE\Documents\Programas Pyton Prontos\fantasfor-overlay\servidor"; npm.cmd test
```

```powershell
npx.cmd wrangler deploy
```

O deploy cria sozinho o "Durable Object" `Canal` (o tempo real). Funciona no plano grátis da Cloudflare. Confira em `/api/health`: tem que aparecer `"tempoReal":"ok"`. Depois envie a pasta ao GitHub, como sempre, para o site ganhar as páginas novas.

**Ligar o chat da Twitch** (uma vez):
1. No site publicado, abra **Multichat**.
2. Clique em **Autorizar chat da Twitch**. A Twitch pede 4 permissões de chat: ler o chat do seu canal, receber o chat pelo servidor (as duas de "bot") e enviar mensagens em seu nome. Autorize.
3. De volta ao Multichat, clique em **Ativar chat da Twitch**. Pronto: as mensagens do seu chat aparecem no painel e nos overlays. Só funciona no site publicado (a Twitch exige `https` para mandar o chat ao servidor).

Vale a pena autorizar o envio na Twitch: não gasta cota nenhuma e deixa você responder pelo painel.

**Chat do YouTube** (a cada live):
1. Abra a live no YouTube (pode ser "não listada" para testar).
2. No Multichat, clique em **Ler o chat da live do YouTube**. O site acha a live e começa a ler.
3. Ele para sozinho quando a live acaba, quando ninguém está com o painel ou o overlay aberto por 2 minutos, ou quando chega no teto do dia (4.000 unidades, mais ou menos 2 horas de chat movimentado). O Multichat mostra quanto já foi gasto.

Enviar mensagem no YouTube pelo painel é **opcional e não recomendado agora**: cada mensagem gasta 50 unidades (ler o chat gasta 5), e o Google mostra um aviso de permissão mais forte ("gerenciar sua conta do YouTube"). Se um dia quiser, abra "Permitir enviar no YouTube" no Multichat; antes, no Google Cloud, em **Acesso a dados**, acrescente o escopo `.../auth/youtube.force-ssl`.

**Colocar no OBS**:
1. Abra **Editor de overlays** (ou, no Multichat, **Criar overlay de chat**).
2. Monte o overlay: arraste e redimensione os widgets na tela, mude fonte e cores à direita. Tudo é salvo sozinho.
3. Clique em **Copiar URL**.
4. No OBS: **Fontes** > **+** > **Navegador**. Cole a URL, largura `1920`, altura `1080`. Pode desmarcar "Atualizar navegador quando a cena ficar ativa".
5. Use os botões **Testar** (no editor ou no Multichat) para ver mensagens e eventos falsos aparecendo no OBS.

A URL é secreta: quem tiver ela vê o overlay (só vê, não mexe em nada). Se ela aparecer na live ou vazar, clique em **Gerar nova chave**: a antiga para na hora e você cola a nova no OBS.

**Testar no PC antes de publicar** (sem a Twitch e o Google configurados):
1. Suba o servidor e o site como no passo 7 (o `servidor\.dev.vars` já tem `DEV_LOGIN=1`).
2. Abra <http://localhost:8800>, vá em **Entrar** e clique em **Entrar como teste (só no PC)**.
3. Use o Multichat, o editor e os botões **Testar**. Copie a URL do overlay e abra numa aba nova (ou no OBS) para ver a prévia ao vivo.
4. No celular (mesmo Wi-Fi): abra `http://192.168.3.12:8800`, toque em **Entrar como teste**. Se o IP do PC mudar, troque-o na linha `ALLOWED_ORIGINS` do `servidor\.dev.vars`.

O botão de teste não existe no site publicado: o servidor só aceita com banco em memória e endereço local.

## 9. Fase 3: alertas, metas, pontos e moderação

**O que você precisa fazer de novo:** publicar o servidor outra vez e autorizar os alertas da Twitch uma vez. Nada muda nos apps da Twitch e do Google, não há segredo novo e o Firebase não precisa de nada (as coleções novas `ovl_config` e `ovl_viewers` são criadas sozinhas).

```powershell
cd "$env:USERPROFILE\Documents\Programas Pyton Prontos\fantasfor-overlay\servidor"; npm.cmd test
```

```powershell
npx.cmd wrangler deploy
```

Depois envie a pasta ao GitHub, como sempre.

**Ligar os alertas da Twitch** (uma vez, no site publicado):
1. Abra **Alertas**.
2. Clique em **Autorizar alertas da Twitch**. A Twitch mostra as permissões do chat (que você já tinha dado) e mais 4: ver seus seguidores, ver seus inscritos, ver os bits e ver quem está no chat. As do chat vêm junto porque a Twitch troca a autorização inteira. Autorize.
3. De volta em Alertas, clique em **Ativar alertas da Twitch**. A partir daí chegam seguidores, subs, subs de presente, bits, raids e o aviso de que a live começou (que liga os pontos por tempo assistindo).

**YouTube:** Super Chat, Super Sticker, membro novo e marco de membro chegam pela leitura do chat (Multichat > **Ler o chat da live do YouTube**). Não precisa de permissão nova. O YouTube não avisa quem se inscreveu no canal durante a live, então esse alerta não existe.

**Montar os alertas:**
1. Em **Alertas**, escolha cada tipo, cole o link `https://` de uma imagem ou GIF e de um som (`.mp3`, `.ogg` ou `.wav`), mude texto, cores e animações. Clique em **Testar este alerta** para ver na prévia e no OBS.
2. Em **Variações por valor**, crie um alerta diferente a partir de um valor (ex.: bits a partir de 1000).
3. Clique em **Criar overlay de alertas**, copie a URL no editor e coloque no OBS como no passo 8. Ou acrescente o widget **Alertas** num overlay que você já usa.
4. Leitura em voz: ligue em **Geral e leitura em voz** e no tipo de alerta (só os que têm mensagem). Ela usa as vozes do navegador embutido do OBS, que dependem do Windows. Teste no OBS com **Testar** antes da live: se ali não sair voz, o navegador do OBS não tem vozes nesse PC, e o resto do alerta continua funcionando normalmente.

**Metas:** em **Metas**, crie a meta, escolha o que conta, o objetivo e (se quiser) o valor inicial e a data final. No editor, acrescente o widget **Meta** e escolha qual meta ele mostra. Eventos de teste não contam; use os botões +1, **Definir** e **Testar comemoração**.

**Pontos:** em **Pontos**, escolha quanto vale cada coisa, ligue os comandos e crie os itens da loja. Os pontos por minuto só contam com a live ativa: na Twitch isso é automático (depois de ativar os alertas); no YouTube conta enquanto o chat está sendo lido; ou marque **Estou ao vivo**. As respostas dos comandos saem no chat da Twitch em nome do seu canal. No YouTube vêm desligadas (cada resposta gasta 50 unidades de cota).

**Moderação:** em **Moderação**, a lista de palavras proibidas já vem com os palavrões mais comuns. Quem estiver na lista de bloqueados não gera alerta, não ganha pontos e (se quiser) some do chat do overlay.

**Testar no PC:** igual ao passo 8 (**Entrar como teste**). Os pontos não aparecem no teste local, porque eventos de teste não dão pontos e não há chat de verdade. A lógica dos pontos está coberta pelos testes do servidor (`npm.cmd test`).

## 10. Fase 4: sorteio e minigames

**O que você precisa fazer de novo:** só publicar o servidor outra vez e enviar a pasta ao GitHub. Nada muda nos apps da Twitch e do Google, não há segredo novo e o Firebase não precisa de nada.

```powershell
cd "$env:USERPROFILE\Documents\Programas Pyton Prontos\fantasfor-overlay\servidor"; npm.cmd test
```

```powershell
npx.cmd wrangler deploy
```

**Filtro "só seguidores":** usa a mesma permissão dos alertas (passo 9, **Autorizar alertas da Twitch**). Se ela não foi dada, a página Sorteio avisa e ninguém da Twitch entra com esse filtro ligado.

**Fazer um sorteio:**
1. Em **Sorteio**, escreva o prêmio, a palavra-chave (ex.: `!entrar`), escolha o modo (sorteio comum ou um dos 3 minigames) e os filtros. Clique em **Abrir inscrições**.
2. Quem digitar a palavra-chave no chat da Twitch ou do YouTube entra. A lista aparece ao vivo; dá para tirar alguém.
3. Clique em **Sortear** (sorteio comum) ou **Iniciar minigame**. O ganhador aparece no OBS e é anunciado no chat. **Sortear de novo** tira o ganhador e sorteia outro.
4. O **código de garantia** aparece antes do sorteio; depois, a semente. No **Histórico**, **Conferir** refaz o sorteio no seu navegador.

**No OBS:** clique em **Criar overlay de sorteio** (página Sorteio ou Sorteio com minigame), copie a URL no editor e coloque como fonte de navegador **1920x1080**, como no passo 8. Ou acrescente os widgets **Sorteio** e **Minigame** num overlay que você já usa (o Minigame ocupa a tela inteira e só aparece durante o jogo).

**Testar antes da live:** em **Sorteio com minigame**, escolha a quantidade de bots e clique em **Rodar com bots** em cada jogo. **Simular comando do chat** mostra o efeito de `!atacar` ou `!turbo`. Na página Sorteio, **Testar com bots** enche a lista; o sorteio vira "teste" e não anuncia no chat.

## 11. Fase 5: ajuda, segurança e publicação (0.5.0)

**O que você precisa fazer de novo:** publicar o servidor outra vez (passo 4) e enviar a pasta ao GitHub. Não há segredo novo nem permissão nova.

- Página **Ajuda** no site, com as dúvidas mais comuns.
- O servidor agora limita pedidos repetidos do mesmo endereço (proteção contra abuso). Quem passar do limite vê "Muitos pedidos seguidos. Espere um minuto".
- Melhorias para teclado e leitor de tela (link "Pular para o conteúdo", foco no título ao trocar de página, Esc fecha o menu no celular).

## 12. Fase 6: arquivos, perfis, versões e minigames novos (0.6.0)

O que você precisa fazer: **só publicar o servidor de novo**. Não tem segredo novo, não precisa criar
bucket nem cadastrar cartão.

1. Abra o terminal na pasta `servidor` e rode:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 6`.
3. Espere o site novo ser publicado (o gestor faz isso) e teste:
   - **Alertas**: clique em "Enviar do computador" ao lado de "Imagem ou GIF", escolha um arquivo e clique em
     "Testar este alerta". Crie um perfil novo em "Novo perfil".
   - **Multichat**: em "Aparência no OBS", dê um nome (ex.: "Multichat GW2"), clique em "Criar versão", mude as
     cores e copie a URL para o OBS.
   - **Editor**: experimente "Forma / fundo", "Texto rolante" e "Página web".
   - **Sorteio**: escolha um "Bônus de sub/membro" e salve uma predefinição.

Onde ficam os arquivos enviados: no próprio servidor do canal (Durable Object da Cloudflare, que já está no
plano grátis). Cada conta pode guardar até 40 MB (60 arquivos), com no máximo 5 MB por arquivo. Só entram
PNG, JPG, GIF, WEBP, MP3, OGG e WAV; o servidor confere o conteúdo do arquivo, não só o nome. Ao excluir a
conta, os arquivos são apagados juntos.

Observação: o sorteio com minigame agora usa a versão `fo-games-2` das regras (por causa da cobertura na arena
de tiro). Os sorteios antigos do histórico continuam conferindo com as regras antigas.

## 13. Versão 0.7.0: minigames, jeitos de mostrar o vencedor e aba Comandos

O que você precisa fazer: **só publicar o servidor de novo**. Não tem segredo novo e **não precisa de
permissão nova da Twitch** (os comandos prontos usam o que já foi autorizado).

1. Abra o terminal na pasta `servidor` e rode:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 7`.
3. Espere o site novo ser publicado (o gestor faz isso) e teste:
   - **Sorteio**: em "Como mostrar o vencedor", escolha "Roda girando" e "Duração da animação" 10. Abra o
     sorteio, clique em "+10 bots" e em "Sortear". A roda gira 10 segundos e para no ganhador.
   - **Comandos** (menu Espectadores): clique no exemplo `!discord`, troque o texto da resposta e use
     "Testar um comando". Depois digite `!discord` no chat da Twitch.
   - **Temporizadores**: crie um, com "A cada" 5 minutos e "Mínimo de mensagens" 0, marque "Estou ao vivo" na
     página Pontos e espere a mensagem aparecer no chat.

O que cada comando pronto precisa:

| Comando | Precisa |
|---|---|
| Responder qualquer comando na Twitch | Chat da Twitch ativado no Multichat (permissão de enviar mensagem) |
| `!followage` | Alertas da Twitch autorizados na página Alertas (a mesma permissão de "seguidores") |
| `!uptime`, `!game`, `!title`, `!so`, `!accountage` | Nada a mais: o servidor lê os dados públicos da Twitch |
| Responder no YouTube | Ligar "Responder comandos também no YouTube" e a permissão de enviar mensagem no YouTube. Cada resposta gasta 50 de cota: deixe desligado se não precisar |

Mudar o título e a categoria pelo chat (`!title novo título`) ainda não existe: pediria uma permissão nova da
Twitch (`channel:manage:broadcast`). Por enquanto `!title` e `!game` só mostram o que está na live.

## 14. Versão 0.8.0: simulador, labels, espectadores, emotes, enquete e loja

O que você precisa fazer: **só publicar o servidor de novo**. Não tem segredo novo e **não precisa de
permissão nova da Twitch**: o número de espectadores usa os dados públicos da Twitch, e os emotes da 7TV,
BetterTTV e FrankerFaceZ vêm de sites públicos.

1. Abra o terminal na pasta `servidor` e rode:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 8`.
3. Espere o site novo ser publicado (o gestor faz isso) e teste:
   - **Editor**: em "Novo overlay" escolha "Labels de eventos" e clique em "+". Coloque a URL secreta no OBS.
   - **Simulador de eventos** (menu Ao vivo): clique em "Seguidor", "Bits" e "Raid". As labels mudam no OBS.
     Os eventos do simulador contam de verdade (metas, pontos, labels). Para só ver na tela, desmarque
     "Contar de verdade". Para começar do zero, use os botões "Zerar".
   - **Loja** (menu Espectadores): clique no modelo "Pedir música". No Simulador, clique em "Dar pontos",
     escreva `!resgatar 1 nome da música` em "Mensagem" e clique em "Enviar mensagem". O pedido aparece na
     "Fila para aprovar" da Loja. Copie o link da "Vitrine para os espectadores" e abra numa aba anônima.
   - **Enquete** (menu Espectadores): escreva a pergunta e as opções, clique em "Começar enquete" e vote com
     `!votar 1` no chat da Twitch (ou pelo Simulador, botão "Votar na enquete").
   - **Emotes na tela**: no editor, adicione "+ Emotes na tela" e mande um emote no chat.

Quanto gasta de cota do YouTube: o contador de espectadores pergunta ao YouTube a cada 2 minutos, só com a
live ligada no Multichat e alguém com o overlay aberto. Cada pergunta gasta 1 de cota (cerca de 30 por hora).
Se a cota do dia chegar a 90%, o contador do YouTube para e o chat continua. O resultado da enquete no chat do
YouTube só sai se "Responder comandos também no YouTube" estiver ligado (gasta 50 cada mensagem).

## 15. Versão 0.9.0: editor novo e revisão visual

O que você precisa fazer: **nada no servidor**. Esta versão só muda o site (não precisa de
`npx.cmd wrangler deploy`, nem de segredo ou permissão nova). O `/api/health` continua com `"fase": 8`.

Depois que o site novo for publicado, teste no editor:
- **+ Adicionar widget** (barra embaixo): escolha uma categoria ou digite na busca e clique no widget.
- **Emular**: clique em "Seguidor" ou "Bits"; o alerta aparece na tela do editor e no OBS.
- **Desfazer e refazer**: mova um widget e aperte Ctrl+Z e Ctrl+Y.
- **Painel à direita**: clique num widget para ver posição, tamanho e configurações; o X recolhe o painel.
- Se o editor parecer o antigo, aperte Ctrl+F5 para o navegador baixar a versão nova.

## 16. Versão 0.9.1: páginas usando a tela toda

O que você precisa fazer: **nada no servidor** (não precisa de `npx.cmd wrangler deploy`). Só o site mudou.

No computador, as páginas agora ocupam a largura toda: as caixas ficam em 2 colunas (tela de 1366 px) ou 3
colunas (tela de 1920 px), e é preciso rolar bem menos. No celular continua tudo em uma coluna. Se alguma
página parecer igual à antiga, aperte Ctrl+F5.

## 17. Versão 0.10.0: menu com ícones, TTS, vídeo nos alertas e loja nova

O que você precisa fazer: **publicar o servidor de novo**. Não tem segredo novo nem permissão nova da Twitch.

1. Abra o terminal na pasta `servidor` e rode:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 10`.
3. Espere o site novo ser publicado (o gestor faz isso), aperte Ctrl+F5 e teste:
   - **TTS** (menu Espectadores): marque "Ligar o TTS pago pelo chat", escreva um texto em "Testar" e clique em
     "Mandar para o OBS". O widget de Alertas fala a mensagem. Em "Vozes", o ▶ toca cada voz.
   - **Alertas**: em "Imagem, GIF ou vídeo", clique em "Enviar do computador" e escolha um vídeo MP4 (até 20 MB).
     Clique em "Testar". Em "Configurações gerais > Voz" dá para escolher a voz da leitura das mensagens.
   - **Loja**: clique no modelo "Abrir a arena". No chat, quem digitar `!arena` paga e abre a arena; os outros
     entram com `!entrar` durante 1 minuto e o jogo começa sozinho.

Sobre as vozes: as vozes com nome (Vitória, Ricardo, Brian...) são online. O texto da mensagem vai para o
serviço de voz da StreamElements, que devolve o áudio para o OBS. Se preferir que nada saia do computador, use
uma voz "Computador" (usa as vozes instaladas no PC do OBS).

## 18. Versão 0.10.1: TTS voltando a falar

A StreamElements passou a exigir chave e as vozes da 0.10.0 pararam de tocar. Agora o áudio das vozes online
vem do nosso servidor (rota `/tts`), que pede a voz ao Google Tradutor. Por isso precisa **publicar o servidor de
novo**. Não tem segredo novo nem permissão nova.

1. Abra o terminal na pasta `servidor` e rode:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 10.1`.
3. Depois que o site novo for publicado, aperte Ctrl+F5 e teste na aba **TTS**: clique em "Ouvir aqui" e no ▶ de
   algumas vozes. Depois clique em "Mandar para o OBS" com o OBS aberto.
4. Em **Alertas**, marque "Som na prévia", escolha uma voz em "Configurações gerais" e clique em "Ouvir voz de teste".

As vozes agora são por idioma (não têm mais nomes como Vitória e Brian). No chat, a voz se escolhe pelo código
(ex.: `!tts us hello`, `!tts br olá`). A lista de códigos aparece na aba TTS.

O mesmo deploy também leva o resto da 0.10.1 (um deploy só, mesma `"fase": 10.1`):

- o comando `!dar` saiu (o bot não responde mais a ele);
- itens de TTS na loja ficam sem estoque e sem limite por pessoa;
- a página pública da loja usa o "Visual da vitrine" escolhido em **Loja** (precisa marcar "Usar um visual próprio").

Para conferir depois de publicar: em **Loja**, ligue "Visual da vitrine", troque uma cor e abra o link público;
no **Editor**, clique num widget de alertas e mude o texto de um alerta no painel da direita.

## 19. Versão 0.10.2: frase falada nos alertas

Cada alerta ganhou o campo "Frase falada no alerta". O servidor precisa conhecer esse campo para guardar, então
precisa **publicar o servidor de novo**. Não tem segredo novo.

1. No terminal, na pasta `servidor`:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 10.2`.
3. Em **Alertas**, escolha "Seguidor", escreva em "Frase falada no alerta" algo como `{nome} começou a seguir`,
   deixe "Som na prévia" marcado e clique em "Testar alerta". A frase deve ser falada.

O resto da 0.10.2 é só do site (sem mudança no servidor): botões Desfazer / Refazer / Salvar em Alertas,
Multichat e Loja; tipo de alerta numa lista; menu com Overlays em cima; painel do editor em seções; sorteio
com todos os modos numa lista. Depois de publicar o site, aperte Ctrl+F5.

## 20. Versão 0.10.4: velocidade da fala e confirmação de presença no sorteio

Novidades: efeitos engraçados nas vozes do TTS; barra de velocidade da fala (aba TTS, alertas, itens TTS da loja e painel do editor); a frase falada
do alerta fica logo abaixo do "Texto", com voz e velocidade próprias; e o sorteio ganhou "Confirmação de presença"
(quem ganha digita, por exemplo, `!presente` no chat dentro do tempo; se não digitar, o site sorteia outra pessoa
sozinho e avisa no chat). O servidor precisa conhecer esses campos, então precisa **publicar o servidor de novo**.
Não tem segredo novo.

1. No terminal, na pasta `servidor`:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 10.4`.
3. Em **TTS**, mexa em "Velocidade da fala" e clique no ▶ de uma voz: ela deve falar mais rápido ou mais devagar.
   Mais abaixo, em "Efeitos na voz", clique no ▶ de cada efeito (monstro, robô, eco...). No chat, o espectador usa
   `!tts monstro texto`. Os efeitos completos funcionam nas vozes online; nas vozes "Computador" só muda o tom.
4. Em **Sorteio**, marque "Confirmação de presença", abra as inscrições, clique em "+10 bots" e em "Sortear".
   A contagem aparece na página e no OBS. Sem confirmar, outra pessoa é sorteada quando o tempo acaba; o botão
   "Confirmar (teste)" confirma no lugar do bot.

Depois de publicar o site, aperte Ctrl+F5.

## 21. Versão 0.10.5: minigames mais naturais, insígnias do canal e mais vozes

Novidades: os ataques dos minigames têm ritmo variado (pausas, rajadas e esquivas); o multichat mostra as imagens das
insígnias da Twitch, inclusive as de sub do seu canal; a confirmação de presença do sorteio aceita qualquer mensagem
do ganhador; o contador de espectadores ganhou a bolinha vermelha de "ao vivo"; e o TTS ganhou 28 idiomas novos.
O servidor mudou, então precisa **publicar o servidor de novo**.

1. No terminal, na pasta `servidor`:

   ```powershell
   npx.cmd wrangler deploy
   ```

2. Abra `https://streamfantas-api.gdmbot-loja.workers.dev/api/health` e confira se aparece `"fase": 10.5`.
3. Em **TTS**, role até "Vozes" e clique no ▶ de uma voz nova (russo, árabe, chinês...).
4. Em **Sorteio**, escolha "Arena medieval", clique em "+10 bots" e em "Sortear": os golpes não saem mais todos
   juntos, e às vezes aparece "esquivou!".

(As vozes com nome do Microsoft Azure ficaram de fora: pedem cartão de crédito. No lugar delas, a 0.10.6 trouxe as
vozes locais, que não precisam de conta nenhuma.)

Depois de publicar o site, aperte Ctrl+F5.
## 22. Versão 0.10.6: vozes locais (Faber, Cadu, Jeff...)

O que mudou: 13 vozes novas que rodam no seu computador (no navegador e no OBS), sem conta, sem cartão e sem custo.
Brasil: Faber, Cadu, Jeff e Edresson. Portugal: Tugão. Inglês: Kristin, Kathleen, Joe, John e Norman.
Espanhol: Davefx, Carlfm e Ald.

Esta versão mexe no servidor (aceitar essas vozes nas configurações). Publique o site e depois o servidor:

```
cd servidor
npx.cmd wrangler deploy
```

Para conferir: abra https://SEU-SERVIDOR/api/health e veja `"fase": 10.6`. Não precisa de nenhum segredo novo.
Depois de publicar o site, aperte Ctrl+F5.

Como usar:
1. Na aba TTS (ou em Alertas, Loja, Editor), escolha uma voz que termina em "voz local".
2. Na primeira vez ela baixa (cerca de 60 MB, mais uns 30 MB do motor de voz na primeiríssima vez). O progresso aparece
   no canto da tela. Depois fica guardada no navegador e não baixa de novo.
3. No OBS, a voz baixa sozinha quando o overlay abre. Deixe a fonte do navegador aberta uns segundos antes da live.
4. No chat: `!tts faber olá` (pode juntar com efeito: `!tts robô faber olá`).

Se a voz local não funcionar (internet caiu no download, por exemplo), fala a voz do Google do mesmo idioma e aparece
um aviso. As licenças das vozes estão na página de Privacidade.

### Resub e sub de presente

Na página Alertas há agora o tipo "Resub (sub renovado)", separado do sub novo. Se você já tinha configurado o
alerta de sub, o resub começa igual. Use {meses} (total de meses), {sequencia} (meses seguidos) e {mensagem}.
No sub de presente, quando alguém dá vários de uma vez, sai um alerta só: "{nome} deu {quantidade} subs".
No editor, o widget de alertas tem a opção "Resubs" para ligar ou desligar. Teste no Simulador (botões Resub e Sub
de presente). Não precisa entrar de novo com a Twitch: a permissão de subs já era pedida.
## 23. Versão 0.10.7: chat da Twitch e do YouTube sempre ligados

O que mudou:
- Chat e alertas da Twitch ligam sozinhos. Não existe mais o botão "Ativar chat da Twitch". O site confere a cada
  10 minutos (enquanto o painel ou o OBS está aberto) e liga de novo se a Twitch tiver desligado.
- O chat do YouTube começa sozinho quando você abre a live e para quando ela acaba.
- Com a aba TTS ligada, o !tts dela vence um item da loja com o mesmo comando. A Loja e a aba TTS avisam o conflito.

Esta versão mexe no servidor. Publique o site e depois o servidor:

```
cd servidor
npx.cmd wrangler deploy
```

Para conferir: abra https://SEU-SERVIDOR/api/health e veja `"fase": 10.7`. Não precisa de segredo novo.
Depois de publicar o site, aperte Ctrl+F5.

Permissões da Twitch: o login com a Twitch agora já pede, de uma vez, as permissões de chat e de alertas (as mesmas que
antes eram pedidas pelos botões "Autorizar"). Na tela da Twitch aparece a lista: ler e enviar mensagens no chat,
ver seguidores, ver subs, ver bits e ver quem está no chat. Quem já autorizou antes não precisa fazer nada. Se faltar
alguma, o Multichat mostra um aviso com o botão "Autorizar chat da Twitch".

YouTube: nenhuma permissão nova. O site procura a live a cada 3 minutos só com o painel ou o OBS aberto (1 unidade de
cota por procura). Se você clicar em "Parar", a procura automática desliga até você clicar em "Ligar a leitura automática".
## 24. Versão 0.10.8: som padrão nos alertas

O que mudou:
- Alerta sem som escolhido toca um som curto padrão do tipo dele (feito pelo site, sem arquivo). Vale para alertas
  antigos também. O volume é o "Volume do som" de cada alerta.
- Quem quer silêncio marca "Sem som" no alerta (página Alertas ou painel de alertas do Editor, grupo Imagem e som).
- Botão "Ouvir o som padrão" nos dois lugares.

Esta versão mexe no servidor (ele precisa guardar a opção "Sem som"). Publique o site e depois o servidor:

```
cd servidor
npx.cmd wrangler deploy
```

Para conferir: https://SEU-SERVIDOR/api/health mostra `"fase": 10.8`. Nenhum segredo novo, nenhuma permissão nova.
Depois de publicar, aperte Ctrl+F5 no site e "Atualizar cache da página atual" na fonte de navegador do OBS.
## 25. Versão 0.11.0: borda nas letras, barra do chat, aplicar em todos (inclui a 0.10.8)

Este pacote leva junto a 0.10.8 (som padrão nos alertas), que não tinha sido publicada.

O que mudou:
- Borda nas letras em todo lugar com texto (editor, Multichat, Alertas, vitrine da Loja): liga, cor e espessura.
- Contador de espectadores em "Só o total": "Visual do total" com bolinha vermelha, ícones do YouTube e da Twitch
  ou só o número.
- Multichat: "Barra colorida à esquerda da mensagem" com "Cor da barra" pela plataforma, pela cor do nome ou uma cor só.
- Multichat: "Mensagens somem após" (padrão 10 s em chats novos; 0 = não somem). Corrigido: com animação de entrada
  as mensagens não sumiam.
- Alertas: "Aplicar estas configurações em todos os tipos" (pede confirmação; aviso com Desfazer).

Esta versão mexe no servidor (ele confere os campos novos ao salvar). Publique o site e depois o servidor:

```
cd servidor
npx.cmd wrangler deploy
```

Para conferir: https://SEU-SERVIDOR/api/health mostra `"fase": 11`. Nenhum segredo novo, nenhuma permissão nova.
Depois de publicar, aperte Ctrl+F5 no site e "Atualizar cache da página atual" na fonte de navegador do OBS.
## 26. Versão 0.11.1: quem não ganha pontos e página Ranking

O que mudou:
- Pontos > "Quem não ganha pontos": você mesmo, bots, moderadores, VIPs, subs/membros e uma lista de nomes. Cada
  opção vale sozinha. Quem está marcado não ganha pontos e some do ranking e do !top (os pontos antigos ficam).
  Por padrão já vêm marcados: você (dono do canal) e bots.
- Nova página Ranking (menu Espectadores): pontos ganhos, mensagens, tempo assistido, subs/membros, bits e Super
  Chats, por hoje/semana/mês/sempre e por plataforma. Os números contam a partir desta versão.
- A página Privacidade explica o que é guardado para o ranking.

Esta versão mexe no servidor. Publique o site e depois o servidor:

```
cd servidor
npx.cmd wrangler deploy
```

Para conferir: https://SEU-SERVIDOR/api/health mostra `"fase": 11.1`. Nenhum segredo novo, nenhuma permissão nova.
Depois de publicar, aperte Ctrl+F5 no site.
## 27. Versão 0.11.2: moderadores (pessoas de confiança)

O que mudou:
- Nova página Moderadores (menu Início). Você digita o login da Twitch (ex.: fantasfor) ou o @ do YouTube da pessoa
  e marca o que ela pode fazer. Pode mudar as marcações ou remover a pessoa a qualquer momento (vale na hora).
- A pessoa entra no StreamFantas com a conta dela, abre a página Moderadores, clica em "Abrir este canal" e passa a
  ver só as páginas liberadas. "Voltar ao meu canal" volta para a conta dela.
- O servidor confere cada pedido: sem a permissão, a resposta é "sem permissão" (403). Moderadores nunca mexem em
  contas, endereços do OBS, arquivos, configurações de alertas/TTS/pontos, na lista de moderadores nem excluem dados.
- Atenção: com "Mandar mensagens no chat", a mensagem sai pela conta do seu canal.

Esta versão mexe no servidor. Publique o site e depois o servidor:

```
cd servidor
npx.cmd wrangler deploy
```

Para conferir: https://SEU-SERVIDOR/api/health mostra `"fase": 11.2`. Nenhum segredo novo, nenhuma permissão nova
da Twitch/Google. Depois de publicar, aperte Ctrl+F5 no site.
## Problemas comuns

| O que aparece | O que fazer |
|---|---|
| "O login com Twitch/YouTube ainda não foi configurado no servidor" | Falta o ID ou o secret daquela plataforma (passo 3). Confira o `/api/health`. |
| Twitch: `redirect_mismatch` | A "Volta da Twitch" no app da Twitch tem que ser exatamente igual à da tabela (sem barra no fim). |
| Google: `Erro 400: redirect_uri_mismatch` | Mesma coisa no cliente OAuth do Google (passo 2.7). |
| Google: `Erro 403: access_denied` | O e-mail não está na lista de usuários de teste (passo 2.6). |
| "Esta conta do YouTube já está em outro perfil" | Você entrou antes só com o YouTube, e isso criou um perfil separado. Entre com o YouTube, use **Excluir minha conta** no Painel, entre com a Twitch e vincule o YouTube de novo. |
| "Não foi possível falar com o servidor" | O Worker não foi publicado (passo 4) ou está com erro. Veja os logs em dash.cloudflare.com > Workers > `streamfantas-api` > **Logs**. |
| Depois de 7 dias o YouTube pede para vincular de novo | Normal no modo de teste do Google. Some quando o app for verificado. |
| Multichat mostra "tempo real indisponível" | O servidor publicado é o da Fase 1. Rode `npx.cmd wrangler deploy` de novo (passo 8). |
| "A Twitch recusou ligar o chat" | Confira se autorizou as permissões de chat e tente de novo. Veja os logs do Worker (linha `OVL_EVENTSUB`). |
| "Nenhuma live ativa encontrada no YouTube" | A live precisa estar no ar (não só agendada) na conta Google vinculada. |
| O OBS mostra "Este link de overlay não vale mais" | A chave foi trocada ou o overlay foi excluído. Copie a URL nova no editor. |
| Alertas: "A Twitch recusou: channel.follow..." | Autorize de novo em **Alertas** > **Autorizar alertas da Twitch** e clique em **Ativar** outra vez. Veja os logs do Worker (linha `OVL_EVENTSUB_ALERT`). |
| O alerta aparece mas não toca o som | O link precisa ser `https://` e apontar direto para o arquivo de áudio. No OBS, confira o volume da fonte de navegador no mixer. |
| Os comandos !pontos não respondem na Twitch | Falta a permissão de chat (envio). Autorize em **Alertas** ou no **Multichat**. |
| Ninguém ganha pontos por tempo | A live não está ativa para o site: ative os alertas da Twitch, leia o chat do YouTube ou marque **Estou ao vivo** em **Pontos**. |
| "Muitos pedidos seguidos" | O servidor limita pedidos repetidos. Espere um minuto. |
| `/api/health` mostra "faltando ..." | Coloque o segredo que falta (passo 3.3) e abra o endereço de novo. |
