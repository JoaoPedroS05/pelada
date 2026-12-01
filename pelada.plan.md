# 📋 Plano de Funcionalidades: App de Pelada & Sorteio Automático (.plan)

## 📌 Visão Geral do Produto
Aplicativo mobile/web para automação da gestão de peladas de futebol. O sistema automatiza a arrecadação via PIX, realiza o sorteio equilibrado de times no horário limite e oferece avaliação técnica pós-jogo entre companheiros de equipe.

---

## ▶️ PONTO DE RETOMADA (leia primeiro)
- **Stack:** Node 22 + Express + better-sqlite3 (ESM); frontend em JS puro (`public/`), servido pelo próprio Express. Testes: `npm test` (39 passando). Depois de atualizar o código rode `npm install` (nova dependência `qrcode`). Rodar: `npm start` e abrir http://localhost:3000.
- **Estado:** Fases 1, 2 e 3 prontas. Pagamento atual = **PIX manual** (padrão, `PIX_PROVIDER=manual`); `PIX_PROVIDER=mock` só para desenvolvimento (botão "Simular pagamento" e `POST /dev/pagar`). Falta o gateway PIX real e notificação *push* de verdade (hoje existem avisos dentro do app).
- **Última rodada (PIX manual, interino):** o organizador informa a **chave PIX** ao criar/editar a pelada (obrigatória se o valor > 0; só ele a enxerga na API). O app monta o BR Code (EMV, CRC16) com o valor exato e mostra **QR Code + copia e cola** (`src/pixmanual.js`; o payload é remontado na hora, então editar a chave vale para pendentes). O jogador paga e toca **"Já paguei"** (`POST /peladas/:id/inscricao/informar-pagamento`): a vaga fica reservada sem expirar e o organizador é avisado. O organizador vê **"Pagamentos a conferir"** e **Confirma** (`POST /peladas/:id/pagamentos/:userId/confirmar`) ou **Recusa** (`.../recusar`, libera a vaga e chama a fila). Quem não toca "Já paguei" continua expirando em 15 min. Pelada grátis confirma direto. Limite: não há conferência automática, então o organizador confirma olhando o extrato (risco de "paguei" falso fica com ele). Se o jogador cancela depois de avisar, o organizador é avisado para devolver.
- **Rodada anterior (Fase 3):**
  - **Fila de espera** (`src/fila.js`, tabela `fila_espera`): só entra quem vê a pelada cheia; ordem de chegada. Quando abre vaga (cancelamento, PIX expirado, mais vagas) o primeiro da fila vira inscrição `PENDENTE_PAGAMENTO` com PIX novo de 15 min (`inscricoes.origem='FILA'`) e recebe um aviso. A fila anda ao consultar a pelada e pelo job de 30 s (`processarFilas`). Quem chega de fora não fura a fila. Operações de vaga/PIX passam por `serializado()` (evita duas pessoas na mesma vaga durante o `await` do gateway).
  - **Cancelar vaga** (`DELETE /peladas/:id/inscricao`, antes do prazo): pendente vira `CANCELADO`; vaga paga com valor > 0 vira `REEMBOLSAR` e o organizador é avisado; ele devolve o dinheiro por fora e marca `POST /peladas/:id/reembolsos/:userId/concluir`. Quem está em `REEMBOLSAR` não pode se inscrever de novo na mesma pelada.
  - **Avisos no app** (`notificacoes`): fila chamada, times sorteados, reembolso pedido/concluído, avaliações desconsideradas. Menu "Avisos" com contador.
  - **Resultado e estatísticas** (`src/estatisticas.js`): organizador registra o placar de cada time (`PUT /peladas/:id/resultado`, depois do fim da partida, pode corrigir depois). Resultado do time: V = único com mais gols, E = empatou no topo, D = demais (vale com 3+ times). Aproveitamento = (3·V + 1·E) / (3·partidas com placar). `GET /me/estatisticas` e `GET /jogadores/:id/estatisticas` (histórico dos últimos 20 jogos). Telas: "Meu histórico" no perfil e página do jogador (clicar no apelido).
  - **Moderação de notas** (`src/avaliacao.js`): nota por pelada = média aparada (com 4+ votos descarta o maior e o menor); nota do jogador = média das últimas 10 peladas com **nota inicial neutra 3,0 de peso 1** (poucas peladas => nota conservadora; sem votos = 3,0). Votantes suspeitos (3+ votos e todos nota 1, ou desvio médio ≥ 2 estrelas do consenso do time) aparecem só para o organizador, que pode desconsiderar/restaurar os votos da pessoa (`PUT /peladas/:id/moderacao/:avaliadorId {anulada}`); a pessoa é avisada e não vota de novo naquela pelada.
  - Migrações automáticas e idempotentes para bancos antigos (`origem`, `gols`, `anulada`, tabelas novas) — coberto por `test/migracao.test.js`.
- **Próximo passo:** (1) gateway PIX real (substitui a confirmação manual), ver "Decisão: InfinitePay" abaixo (aguardando confirmação do dono do projeto e a InfiniteTag); (2) PWA instalável (service worker); (3) notificação push de verdade; (4) rate limit, troca de e-mail, login Google/WhatsApp.
- **Decisões de design:** valores em centavos; datas em epoch ms no banco, ISO 8601 na API; interface sempre em dd/mm/aaaa e 24h no fuso de Brasília (`public/datas.js`); nº de times = max(2, floor(jogadores/tamanho_time)); goleiros excedentes viram linha; só `CONFIRMADO` entra no sorteio; PIX pago após expirar e sem vaga => `REEMBOLSAR`; sorteio automático via `setInterval` de 30 s; frontend usa hash-routing e nunca `innerHTML`; o sorteio limpa a fila.
- **Regras de gestão:** editar pelada só antes do sorteio (com inscritos o valor fica travado e `vagas` não cai abaixo das ocupadas; aumentar vagas chama a fila); excluir pelada com pagamentos exige `?forcar=1`; excluir conta anonimiza, sai das filas e é bloqueado com pelada aberta organizada ou vaga paga em pelada aberta.
- **Pendências conhecidas:** o organizador é "juiz" da moderação e vê quem deu cada nota (a pessoa é avisada quando é desconsiderada); não há apelação. Reembolso é manual. Quem cancelou vaga paga não volta à mesma pelada. Fila só existe até o sorteio. Frontend sem teste automatizado no repositório (validado com simulação jsdom fora do repo). Token no `localStorage`.
- **Git:** todos os commits usam a identidade do dono do projeto (JoaoPedroS05, configurada no `.git/config` local). Em 01/12/2026 o histórico foi reescrito para trocar o autor antigo "Pelada Dev"; os hashes mudaram e a branch `backup-antes-da-reescrita` guarda o histórico anterior. Depois do `git push --force-with-lease`, essa branch pode ser apagada.

---

## 🎯 Escopo por Módulo

### 1. Módulo de Autenticação & Usuários
- [x] Cadastro/Login com e-mail e senha (scrypt + token HMAC) — `src/auth.js`
- [ ] Login com Google ou WhatsApp/Telefone.
- [x] Perfil do Jogador: nome, apelido, posição principal, posições secundárias, nota média e partidas jogadas.
- [x] Edição de perfil: tela "Meu perfil" (`PATCH /me`) com nome, apelido, posição principal e outras posições.
- [x] Trocar senha — `PATCH /me/senha`.
- [x] Excluir conta (anonimização) — `DELETE /me`.
- [ ] Trocar e-mail.

### 2. Módulo de Criação & Configuração de Peladas (Organizador)
- [x] Criação do evento: local, data/hora, horário limite, valor da cota, tamanho do time, nº de vagas, tipo de sorteio (`ALEATORIO` | `NIVEL_TECNICO`) — `POST /peladas`
- [x] Nível técnico pré-cadastrado pelo organizador — `PATCH /peladas/:id/jogadores/:userId/nivel`
- [x] Editar configurações da pelada (antes do sorteio) — `PATCH /peladas/:id` + tela "Editar pelada".
- [x] Excluir pelada — `DELETE /peladas/:id` (com confirmação extra se há pagamentos).
- [x] Datas e horas em dd/mm/aaaa e 24h, horário de Brasília.

### 3. Módulo de Inscrição & Pagamento Instantâneo
- [x] Detalhes da pelada e vagas restantes — `GET /peladas/:id`
- [x] Geração de PIX Copia e Cola (mock) — `POST /peladas/:id/inscricao`
- [x] Webhook de confirmação → `CONFIRMADO` — `POST /webhooks/pix`
- [x] Expiração do PIX pendente em 15 min liberando a vaga
- [ ] QR Code (imagem) do PIX
- [x] Fila de espera: entrar/sair, promoção automática com PIX novo e aviso no app — `src/fila.js`
- [x] Cancelar a própria vaga; reembolso pendente com conclusão pelo organizador
- [x] Avisos dentro do app (menu "Avisos")
- [ ] Notificação push de verdade (celular)

### 4. Módulo de Sorteio & Escalação Inteligente
- [x] Filtro automático: apenas `CONFIRMADO`
- [x] Snake draft: goleiros como cabeça de chave → ordenação por nota → serpenteamento — `src/draw.js`
- [x] Sorteio manual (organizador) e automático no horário limite
- [x] Texto formatado para WhatsApp — `GET /peladas/:id/times`
- [ ] Notificação push com a escalação (hoje: botão de copiar texto)
- [ ] Exportar escalação como imagem

### 5. Módulo de Avaliação Pós-Jogo (Fase 2)
- [x] Janela de 24h após o fim da partida (início + `duracao_min`) — `src/avaliacao.js`
- [x] Elegibilidade: só quem jogou, e só avalia o mesmo `time_id` — `GET/PUT /peladas/:id/avaliacoes`
- [x] Interface de 1 a 5 estrelas (acessível, `role=radiogroup`) no detalhe da pelada
- [x] Recálculo por média móvel das últimas 10 peladas encerradas
- [x] Encerramento automático e manual (`POST /peladas/:id/encerrar`)
- [x] Moderação de notas: média aparada, nota inicial neutra, detecção de votantes suspeitos e anulação pelo organizador

---

## 🚀 Fases de Implementação (Roadmap)

### Fase 1 — MVP Core (Sorteio + PIX)
- [x] Definição de requisitos e modelagem de dados.
- [x] Autenticação básica de usuários.
- [x] Backend de criação de peladas com parâmetros (`tamanho_time`, `tipo_sorteio`).
- [ ] Integração com gateway PIX real (hoje: `MockPix`).
- [x] Algoritmo de sorteio (Aleatório e por Nível pré-cadastrado pelo organizador).
- [x] Frontend web da Fase 1 (`public/`): login/cadastro, lista, nova pelada, inscrição com PIX, nível por jogador, sorteio, times e cópia para WhatsApp.
- [ ] PWA instalável (manifest já existe; falta service worker).

### Fase 2 — Avaliação Pós-Jogo & Engajamento
- [x] Tela de avaliação 1-5 estrelas pós-jogo.
- [x] Validação de voto restrito ao mesmo `time_id`.
- [x] Média móvel para recalcular o nível dos atletas.
- [x] Exportação da escalação em texto para o WhatsApp.

### Fase 3 — Refinamento & Features Bônus
- [x] Lista de espera e substituição automática.
- [x] Histórico de estatísticas do jogador (peladas, vitórias/empates/derrotas, aproveitamento, notas) — exige o placar registrado pelo organizador.
- [x] Moderação de notas desproporcionais/abuso de avaliações.

---

## 💳 Decisão: gateway PIX = InfinitePay (Checkout Integrado) — proposta, aguardando confirmação
**O que a documentação pública diz** (pesquisado em 30/11/2026; reconferir em https://www.infinitepay.io/checkout-documentacao antes de implementar):
- Criar link: `POST https://api.checkout.infinitepay.io/links` com `handle` (InfiniteTag, sem `$`), `items[{quantity, price em centavos, description}]`, `order_nsu`, `webhook_url`, `redirect_url`. O cliente paga (PIX ou cartão) na página hospedada da InfinitePay.
- Consulta: `POST /payment_check` com `handle`, `order_nsu`, `transaction_nsu`, `slug` → `paid: true/false`.
- Webhook (`invoice_slug`, `order_nsu`, `transaction_nsu`, `receipt_url`, `capture_method`, valores): responder 200 (ok) ou 400 (reenviar), de preferência em menos de 1 s. **Não tem assinatura**, então nunca confiar só no POST.
- Não existe API que devolva PIX copia e cola/QR, nem checkout transparente, nem sandbox, nem estorno via API (estorno é no app/conta web). Integração sem custo extra; só as taxas das vendas.

**Como encaixar neste projeto**
1. Novo contrato no adaptador (`src/pix.js`): `createCharge` devolve `{ txid, checkoutUrl }` (em vez de `copiaECola`) e `verify(txid)` consulta `payment_check`. `order_nsu` = `txid`.
2. Webhook só como gatilho: ao receber, chamar `payment_check` e exigir `paid=true` e valor igual ao da pelada antes de `CONFIRMADO`. Mesmo cuidado no retorno do cliente (`redirect_url`).
3. Rede de segurança: job que consulta `payment_check` das inscrições pendentes a cada ~30 s (cobre webhook perdido e ambiente local sem URL pública).
4. O dinheiro cai na conta de quem tem o `handle`: guardar a InfiniteTag do **organizador** (campo no perfil/pelada). A plataforma não toca no dinheiro.
5. Interface: trocar "copiar código PIX" por botão "Pagar na InfinitePay" (abre o link) quando o provedor for esse; manter o mock para testes.
6. A expiração de 15 min é só nossa (o link da InfinitePay não expira junto): manter a regra existente (pago depois de expirar sem vaga => `REEMBOLSAR`; reembolso manual pelo organizador no app da InfinitePay).
7. Sem sandbox: testar com valor real baixo (ex.: R$ 1,00). Webhook exige URL pública HTTPS (`PUBLIC_URL`; em desenvolvimento usar túnel).

## 🧾 Log de Commits
| Hash | Mensagem |
|------|----------|
| 3f51d5b | chore: scaffold do projeto (express + better-sqlite3, scripts, env) |
| 0836b07 | feat(db,auth): schema SQLite e autenticação (scrypt + token HMAC) |
| ce245c0 | feat(draw): sorteio aleatório e snake draft por nível, com testes |
| a98219a | fix(test): glob de testes compatível com Node 22 |
| 0f17ff6 | feat(pix): contrato de gateway PIX + implementação mock |
| 1db2551 | feat(api): peladas, inscrição com PIX + expiração, webhook, sorteio e escalação WhatsApp |
| 2e6fe6f | test(api): fluxo e2e, expiração do PIX e sorteio automático |
| f7384d8 | feat(api): listagem de peladas, detalhes com inscritos, PATCH /me e pagamento simulado em dev |
| e059444 | feat(web): frontend da Fase 1 (login, peladas, inscrição com PIX, sorteio e times) |
| 574689b | feat(api): editar e excluir pelada, trocar senha e excluir conta (anonimização) |
| 520dcb3 | feat(web): datas e horas no padrão brasileiro (dd/mm/aaaa, 24h, fuso de Brasília) |
| bc3598a | feat(web): tela de perfil, datas em dd/mm/aaaa e hh:mm, editar e excluir pelada |
| e45bab8 | fix(api): token de usuário inexistente retorna 401 em vez de erro 500 |
| 639e132 | feat(api): avaliação pós-jogo (janela de 24h, voto só no mesmo time, média móvel das últimas 10) e duração da partida |
| 7555844 | feat(web): avaliação por estrelas, duração do jogo e correção do texto 'false' na interface |
| 12841ea | docs(plan): Fase 2 concluída e decisão sobre InfinitePay |
| b8b5821 | feat(api): fase 3 - fila de espera, estatísticas e moderação de notas |
| 1bad218 | feat(web): fase 3 - fila, avisos, placar, histórico e moderação na interface |
| 5809b1d | docs(plan): Fase 3 concluída e identidade git configurada |
| 77e3cd0 | docs(plan): atualizar hashes do log após reescrever o histórico com a identidade do dono |
| (este commit) | feat: PIX manual com QR Code e confirmação pelo organizador |

## 🔌 Referência rápida da API
`POST /auth/register` · `POST /auth/login` · `GET /me` · `POST /peladas` · `GET /peladas` · `GET /peladas/:id` (inclui inscritos e `minha_inscricao`) · `PATCH /me` · `PATCH /peladas/:id` · `DELETE /peladas/:id[?forcar=1]` · `PATCH /me/senha` · `DELETE /me` · `GET /peladas/:id/avaliacoes` · `PUT /peladas/:id/avaliacoes/:userId` (body `{nota}`) · `POST /peladas/:id/encerrar` · `POST /peladas/:id/fila` · `DELETE /peladas/:id/fila` · `DELETE /peladas/:id/inscricao` · `POST /peladas/:id/reembolsos/:userId/concluir` · `PUT /peladas/:id/resultado` (body `{placares:[{time_id,gols}]}`) · `GET /me/estatisticas` · `GET /jogadores/:id/estatisticas` · `GET /peladas/:id/moderacao` · `PUT /peladas/:id/moderacao/:avaliadorId` (body `{anulada}`) · `GET /notificacoes` · `POST /notificacoes/lidas` · `POST /peladas/:id/inscricao/informar-pagamento` · `POST /peladas/:id/pagamentos/:userId/confirmar` · `POST /peladas/:id/pagamentos/:userId/recusar` · `POST /dev/pagar` (só modo mock) · `GET /config` · `POST /peladas/:id/inscricao` · `POST /webhooks/pix` (header `x-webhook-secret`) · `PATCH /peladas/:id/jogadores/:userId/nivel` · `POST /peladas/:id/sorteio` · `GET /peladas/:id/times`
