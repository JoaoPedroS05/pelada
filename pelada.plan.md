# 📋 Plano de Funcionalidades: App de Pelada & Sorteio Automático (.plan)

## 📌 Visão Geral do Produto
Aplicativo mobile/web para automação da gestão de peladas de futebol. O sistema automatiza a arrecadação via PIX, realiza o sorteio equilibrado de times no horário limite e oferece avaliação técnica pós-jogo entre companheiros de equipe.

---

## ▶️ PONTO DE RETOMADA (leia primeiro)
- **Stack:** Node 22 + Express + better-sqlite3 (ESM); frontend em JS puro (`public/`), servido pelo próprio Express. Testes: `npm test` (23 passando). Rodar: `npm start` e abrir http://localhost:3000.
- **Estado:** Fases 1 e 2 prontas, exceto o gateway PIX real (hoje `MockPix` + botão "Simular pagamento (teste)" e `POST /dev/pagar`, só no modo mock).
- **Última rodada (Fase 2):** avaliação pós-jogo. Nova coluna `peladas.duracao_min` (padrão 60) define o fim da partida; janela de avaliação = fim da partida até +24h; só quem tem `time_id` avalia e só o mesmo time; notas 1–5 inteiras, anônimas, editáveis dentro da janela; encerramento automático (job de 30s + fechamento "preguiçoso" ao consultar) ou manual pelo organizador (`POST /peladas/:id/encerrar`, só depois do fim da partida); `users.nota_media` = média das médias por pelada nas **últimas 10 peladas encerradas** (sem votos = 3.0) e `users.partidas` = peladas encerradas em que jogou; excluir pelada encerrada recalcula as notas. A lista de peladas agora mostra também as encerradas.
- **Correção:** a interface escrevia "false" ao lado de inscritos (`cond && elemento` virava texto). `h()` em `public/app.js` agora ignora `false/null`.
- **Próximo passo:** (1) gateway PIX real, ver "Decisão: InfinitePay" abaixo (aguardando confirmação do dono do projeto); (2) PWA instalável (service worker) e QR Code do PIX; (3) Fase 3 (fila de espera, histórico de estatísticas, moderação de notas).
- **Decisões de design:** valores em centavos; datas em epoch ms no banco, ISO 8601 na API; interface sempre em dd/mm/aaaa e 24h no fuso de Brasília (`public/datas.js`); nº de times = max(2, floor(jogadores/tamanho_time)); goleiros excedentes viram linha; só `CONFIRMADO` entra no sorteio; PIX pago após expirar e sem vaga => `REEMBOLSAR`; sorteio automático via `setInterval` de 30s; frontend usa hash-routing e nunca `innerHTML`.
- **Regras de gestão:** editar pelada só antes do sorteio (com inscritos o valor fica travado e `vagas` não cai abaixo das ocupadas); excluir pelada com pagamentos exige `?forcar=1`; excluir conta anonimiza e é bloqueado com pelada aberta organizada ou vaga paga em pelada aberta; migrações automáticas de `users.excluido_em` e `peladas.duracao_min`.
- **Pendências conhecidas:** rate limit; login Google/WhatsApp; fila de espera (hoje 409 sem vagas); troca de e-mail; reembolso automático; moderação de notas (uma única nota 1 ou 5 já move bastante a média de quem tem poucas peladas; considerar mínimo de votos ou nota inicial como "prior"); frontend sem teste automatizado no repositório (validado com simulação jsdom fora do repo); token no `localStorage`.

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
- [ ] Fila de espera com notificação ao próximo (Fase 3)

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
- [ ] Moderação de notas desproporcionais (Fase 3)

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
- [ ] Lista de espera e substituição automática.
- [ ] Histórico de estatísticas do jogador.
- [ ] Moderação de notas desproporcionais/abuso de avaliações.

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
| c0e9c87 | chore: scaffold do projeto (express + better-sqlite3, scripts, env) |
| 62758e6 | feat(db,auth): schema SQLite e autenticação (scrypt + token HMAC) |
| 0cefd4a | feat(draw): sorteio aleatório e snake draft por nível, com testes |
| 954b43e | fix(test): glob de testes compatível com Node 22 |
| 1ba3235 | feat(pix): contrato de gateway PIX + implementação mock |
| 2812c67 | feat(api): peladas, inscrição com PIX + expiração, webhook, sorteio e escalação WhatsApp |
| d5131c2 | test(api): fluxo e2e, expiração do PIX e sorteio automático |
| 06ef16a | feat(api): listagem de peladas, detalhes com inscritos, PATCH /me e pagamento simulado em dev |
| acd4086 | feat(web): frontend da Fase 1 (login, peladas, inscrição com PIX, sorteio e times) |
| b15936e | feat(api): editar e excluir pelada, trocar senha e excluir conta (anonimização) |
| 8ab5384 | feat(web): datas e horas no padrão brasileiro (dd/mm/aaaa, 24h, fuso de Brasília) |
| 8da77b4 | feat(web): tela de perfil, datas em dd/mm/aaaa e hh:mm, editar e excluir pelada |
| 3d382b5 | fix(api): token de usuário inexistente retorna 401 em vez de erro 500 |
| 638dc32 | feat(api): avaliação pós-jogo (janela de 24h, voto só no mesmo time, média móvel das últimas 10) e duração da partida |
| 8e30e10 | feat(web): avaliação por estrelas, duração do jogo e correção do texto 'false' na interface |
| (este commit) | docs(plan): Fase 2 concluída e decisão sobre InfinitePay |

## 🔌 Referência rápida da API
`POST /auth/register` · `POST /auth/login` · `GET /me` · `POST /peladas` · `GET /peladas` · `GET /peladas/:id` (inclui inscritos e `minha_inscricao`) · `PATCH /me` · `PATCH /peladas/:id` · `DELETE /peladas/:id[?forcar=1]` · `PATCH /me/senha` · `DELETE /me` · `GET /peladas/:id/avaliacoes` · `PUT /peladas/:id/avaliacoes/:userId` (body `{nota}`) · `POST /peladas/:id/encerrar` · `POST /dev/pagar` (só modo mock) · `GET /config` · `POST /peladas/:id/inscricao` · `POST /webhooks/pix` (header `x-webhook-secret`) · `PATCH /peladas/:id/jogadores/:userId/nivel` · `POST /peladas/:id/sorteio` · `GET /peladas/:id/times`
