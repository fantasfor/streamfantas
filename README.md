# Fantasfor Overlay

Plataforma de overlays para lives da Twitch e do YouTube (multichat, alertas, metas, pontos, sorteios com minigames).

- **Arquitetura e plano das fases**: [ARQUITETURA.md](ARQUITETURA.md)
- **O que fazer para pôr no ar** (apps na Twitch e no Google, segredos, deploy): [PASSO-A-PASSO.md](PASSO-A-PASSO.md)

## Estrutura

- `index.html`: entrada do site (SPA com rotas por `#`, igual às wikis)
- `components/sidebar.html`: barra lateral
- `pages/*.html`: páginas (`home`, `entrar`, `painel`, `multichat`, `editor`, `alertas`, `metas`, `pontos`, `moderacao`, `sorteio`, `minigames`, `ajuda`, `privacidade`, `em-breve`)
- `assets/css/`: estilos (`style.css` importa o resto); cores em `base/variables.css`
- `assets/js/`: `main.js` (rotas), `i18n.js` (PT/EN), `session.js` (login), `config.js` (endereço do servidor), `pages/*.js`
- `assets/data/updates.json`: notas de atualização (aparecem na página inicial)
- `servidor/`: Cloudflare Worker `fantasfor-overlay-api` (OAuth, sessões, tempo real, alertas, pontos, sorteios). Testes: `cd servidor; npm.cmd test`
- `tools/dev_server.py`: servidor local sem cache

## Rodar no PC

```powershell
python tools/dev_server.py 8800
```

Servidor local (opcional, para testar o login): `cd servidor; npm.cmd run dev` (porta 8787, usa `servidor/.dev.vars`).

## Padrões

- Textos fixos com `data-i18n="chave"`; chaves em `assets/js/i18n.js` (PT e EN).
- Nova página: `pages/<nome>.html`, link em `components/sidebar.html`, código em `assets/js/pages/<nome>.js` registrado em `PAGE_INIT` no `main.js`.
- Texto de usuário nunca vai para `innerHTML` sem `esc()`. Sem scripts embutidos no HTML (a página tem Content-Security-Policy).
- Nova versão: acrescente no topo de `assets/data/updates.json`.
