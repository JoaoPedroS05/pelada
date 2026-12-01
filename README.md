# ⚽ Pelada

Aplicativo web para organizar peladas de futebol: o organizador cria o jogo, os jogadores se inscrevem e pagam por **PIX**, os times são **sorteados automaticamente** no horário limite e, depois do jogo, os companheiros se **avaliam** e o app guarda o histórico de cada um.

> Interface 100% em português do Brasil: datas em `dd/mm/aaaa`, 24 h, fuso de Brasília.

## Funcionalidades

- **Conta e perfil:** cadastro, login, posição (goleiro/linha), troca de senha e exclusão de conta (os dados são anonimizados).
- **Peladas:** criar, editar e excluir; local, data, prazo, valor, vagas, tamanho do time, duração e tipo de sorteio.
- **Pagamento por PIX:** o organizador informa a chave, o app gera **QR Code + copia e cola** com o valor exato, o jogador avisa que pagou e o organizador confirma ou recusa. (Gateway automático com InfinitePay está planejado.)
- **Fila de espera:** quando a pelada lota, entra-se na fila; ao abrir uma vaga, o primeiro é chamado automaticamente.
- **Sorteio automático:** um goleiro por time, times equilibrados por nível técnico ou aleatórios, texto pronto para o WhatsApp.
- **Avaliação pós-jogo:** nota de 1 a 5 só para quem jogou no mesmo time, em janela de 24 h; nota do jogador = média das últimas 10 peladas, com moderação de votos suspeitos pelo organizador.
- **Placar e estatísticas:** resultado por time, jogos, vitórias/empates/derrotas e aproveitamento por jogador.
- **Avisos dentro do app:** vaga liberada, times sorteados, reembolsos, pagamentos a conferir.

## Tecnologias

Node.js 22 · Express · SQLite (`better-sqlite3`) · JavaScript puro no front-end (sem build) · `node:test`.

## Como rodar

```bash
npm install
cp .env.example .env   # ajuste os segredos
npm start              # http://localhost:3000
npm test               # 39+ testes
```

> O servidor lê variáveis de ambiente do processo. Em desenvolvimento você pode exportá-las no terminal; com Docker use `--env-file .env`.

### Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP |
| `DB_FILE` | `pelada.db` | Arquivo SQLite |
| `AUTH_SECRET` | `dev-secret` | Segredo dos tokens de login. **Troque em produção** |
| `PIX_PROVIDER` | `manual` | `manual` (QR Code da chave do organizador) ou `mock` (só desenvolvimento) |
| `PIX_WEBHOOK_SECRET` | `dev-webhook` | Segredo do webhook de pagamento. **Troque em produção** |

### Docker

```bash
docker run -p 3000:3000 -v pelada-dados:/dados \
  -e DB_FILE=/dados/pelada.db -e AUTH_SECRET=um-segredo-longo \
  ghcr.io/joaopedros05/pelada:latest
```

Ou, a partir do código: `docker build -t pelada .`

## Estrutura

```
src/        API, regras de negócio, banco e PIX (app.js, services.js, fila.js, avaliacao.js, pixmanual.js...)
public/     interface web (app.js, datas.js, style.css, index.html)
test/       testes automatizados
pelada.plan.md   plano, decisões e histórico de desenvolvimento
```

## Documentação do projeto

O roadmap, as decisões de design, o log de commits e a referência rápida da API ficam em [`pelada.plan.md`](pelada.plan.md). Mudanças por versão: [`CHANGELOG.md`](CHANGELOG.md).

## Próximos passos

Gateway PIX real (InfinitePay), PWA instalável, notificações push, limite de requisições e login com Google/WhatsApp.

## Licença

[MIT](LICENSE)
