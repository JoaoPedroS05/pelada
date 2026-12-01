import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { hashSenha, verificaSenha, criaToken, verificaToken } from './auth.js';
import {
  HttpError, PIX_TTL_MS, expirarPendentes, vagasOcupadas, realizarSorteio, escalacao, textoWhatsApp,
} from './services.js';
import { fecharSeVencida, estadoJanela, fimDaPartida, JANELA_MS, avaliar, encerrarPelada, recalcularRating } from './avaliacao.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const exige = (cond, msg, status = 400, dados) => { if (!cond) throw new HttpError(status, msg, dados); };

// Valida os campos de uma pelada; em edição, `base` traz os valores atuais.
function dadosPelada(b, base = {}) {
  const d = {
    local: typeof b.local === 'string' ? b.local.trim() : base.local,
    data_hora: b.data_hora !== undefined ? Date.parse(b.data_hora) : base.data_hora,
    limite_sorteio: b.limite_sorteio !== undefined ? Date.parse(b.limite_sorteio) : base.limite_sorteio,
    valor_centavos: b.valor_centavos ?? base.valor_centavos,
    tamanho_time: b.tamanho_time ?? base.tamanho_time,
    tipo_sorteio: b.tipo_sorteio ?? base.tipo_sorteio,
    duracao_min: b.duracao_min ?? base.duracao_min ?? 60,
  };
  d.vagas = b.vagas ?? base.vagas ?? d.tamanho_time * 2;
  exige(d.local, 'Local obrigatório');
  exige(!Number.isNaN(d.data_hora) && !Number.isNaN(d.limite_sorteio) && d.data_hora && d.limite_sorteio, 'Datas inválidas (use ISO 8601)');
  exige(d.limite_sorteio <= d.data_hora, 'O horário limite deve ser anterior ao jogo');
  exige(Number.isInteger(d.valor_centavos) && d.valor_centavos >= 0, 'valor_centavos inválido');
  exige(Number.isInteger(d.tamanho_time) && d.tamanho_time >= 2, 'tamanho_time inválido');
  exige(['ALEATORIO', 'NIVEL_TECNICO'].includes(d.tipo_sorteio), 'tipo_sorteio inválido');
  exige(Number.isInteger(d.vagas) && d.vagas >= 1, 'vagas inválido');
  exige(Number.isInteger(d.duracao_min) && d.duracao_min >= 15 && d.duracao_min <= 360, 'A duração deve ficar entre 15 e 360 minutos');
  return d;
}
const pub = ({ senha_hash, ...u }) => ({ ...u, posicoes_secundarias: JSON.parse(u.posicoes_secundarias) });

export function createApp({ db, pix, secret, webhookSecret, now = () => Date.now(), devPay = false }) {
  const app = express();
  app.use(express.json());
  app.use(express.static(join(dirname(fileURLToPath(import.meta.url)), '..', 'public')));
  app.get('/config', (_req, res) => res.json({ dev: devPay }));

  const auth = (req, _res, next) => {
    const p = verificaToken((req.headers.authorization || '').replace('Bearer ', ''), secret, now());
    if (!p) return next(new HttpError(401, 'Não autenticado'));
    const u = db.prepare('SELECT excluido_em FROM users WHERE id=?').get(p.sub);
    if (!u || u.excluido_em) return next(new HttpError(401, 'Não autenticado'));
    req.userId = p.sub; next();
  };
  const getPelada = (id) => {
    const p = db.prepare('SELECT * FROM peladas WHERE id=?').get(id);
    exige(p, 'Pelada não encontrada', 404); return p;
  };
  const soOrganizador = (p, userId) => exige(p.organizador_id === userId, 'Apenas o organizador', 403);

  // ---- Módulo 1: autenticação & perfil ----
  app.post('/auth/register', wrap((req, res) => {
    const { email, senha, nome, apelido, posicao_principal = 'LINHA', posicoes_secundarias = [] } = req.body;
    exige(email && /\S+@\S+\.\S+/.test(email), 'E-mail inválido');
    exige(senha && senha.length >= 6, 'Senha deve ter ao menos 6 caracteres');
    exige(nome && apelido, 'Nome e apelido são obrigatórios');
    exige(['GOLEIRO', 'LINHA'].includes(posicao_principal), 'Posição inválida');
    exige(!db.prepare('SELECT 1 FROM users WHERE email=?').get(email), 'E-mail já cadastrado', 409);
    const { lastInsertRowid: id } = db.prepare(
      'INSERT INTO users (email,senha_hash,nome,apelido,posicao_principal,posicoes_secundarias) VALUES (?,?,?,?,?,?)')
      .run(email, hashSenha(senha), nome, apelido, posicao_principal, JSON.stringify(posicoes_secundarias));
    res.status(201).json({ token: criaToken(id, secret, undefined, now()), user: pub(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
  }));

  app.post('/auth/login', wrap((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(req.body.email);
    exige(u && verificaSenha(req.body.senha || '', u.senha_hash), 'Credenciais inválidas', 401);
    res.json({ token: criaToken(u.id, secret, undefined, now()), user: pub(u) });
  }));

  app.get('/me', auth, wrap((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
    exige(u, 'Não autenticado', 401);
    res.json(pub(u));
  }));

  app.patch('/me', auth, wrap((req, res) => {
    const atual = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
    const b = req.body;
    const nome = b.nome ?? atual.nome, apelido = b.apelido ?? atual.apelido;
    const pos = b.posicao_principal ?? atual.posicao_principal;
    const sec = b.posicoes_secundarias ?? JSON.parse(atual.posicoes_secundarias);
    exige(nome && apelido, 'Nome e apelido são obrigatórios');
    exige(['GOLEIRO', 'LINHA'].includes(pos), 'Posição inválida');
    exige(Array.isArray(sec), 'posicoes_secundarias deve ser uma lista');
    db.prepare('UPDATE users SET nome=?, apelido=?, posicao_principal=?, posicoes_secundarias=? WHERE id=?')
      .run(nome, apelido, pos, JSON.stringify(sec), req.userId);
    res.json(pub(db.prepare('SELECT * FROM users WHERE id=?').get(req.userId)));
  }));

  app.patch('/me/senha', auth, wrap((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
    exige(verificaSenha(req.body.senha_atual || '', u.senha_hash), 'Senha atual incorreta', 403);
    exige(req.body.nova_senha && req.body.nova_senha.length >= 6, 'A nova senha deve ter ao menos 6 caracteres');
    db.prepare('UPDATE users SET senha_hash=? WHERE id=?').run(hashSenha(req.body.nova_senha), u.id);
    res.json({ ok: true });
  }));

  // Exclusão de conta = anonimização (preserva o histórico de times de outras pessoas)
  app.delete('/me', auth, wrap((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
    exige(verificaSenha(req.body?.senha || '', u.senha_hash), 'Senha incorreta', 403);
    const org = db.prepare(`SELECT COUNT(*) c FROM peladas WHERE organizador_id=? AND status='ABERTA'`).get(u.id).c;
    exige(!org, `Você organiza ${org} pelada(s) aberta(s). Exclua ou conclua antes de excluir a conta.`, 409);
    const pagas = db.prepare(`SELECT COUNT(*) c FROM inscricoes i JOIN peladas p ON p.id=i.pelada_id
      WHERE i.user_id=? AND p.status='ABERTA' AND i.status='CONFIRMADO'`).get(u.id).c;
    exige(!pagas, `Você tem vaga paga em ${pagas} pelada(s) aberta(s). Fale com o organizador sobre o reembolso antes de excluir a conta.`, 409);
    db.transaction(() => {
      db.prepare(`UPDATE inscricoes SET status='CANCELADO' WHERE user_id=? AND status='PENDENTE_PAGAMENTO'`).run(u.id);
      db.prepare(`UPDATE users SET email=?, senha_hash=?, nome='Conta excluída', apelido='Ex-jogador',
        posicoes_secundarias='[]', excluido_em=? WHERE id=?`)
        .run(`removido-${u.id}@excluido.invalid`, hashSenha(randomBytes(16).toString('hex')), now(), u.id);
    })();
    res.json({ ok: true });
  }));

  // ---- Módulo 2: criação de peladas ----
  app.post('/peladas', auth, wrap((req, res) => {
    const d = dadosPelada(req.body);
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO peladas
      (organizador_id,local,data_hora,limite_sorteio,valor_centavos,tamanho_time,vagas,tipo_sorteio,duracao_min)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(req.userId, d.local, d.data_hora, d.limite_sorteio, d.valor_centavos, d.tamanho_time, d.vagas, d.tipo_sorteio, d.duracao_min);
    res.status(201).json(getPelada(id));
  }));

  app.patch('/peladas/:id', auth, wrap((req, res) => {
    const p = getPelada(req.params.id); soOrganizador(p, req.userId);
    exige(p.status === 'ABERTA', 'Só é possível alterar peladas abertas (antes do sorteio)', 409);
    expirarPendentes(db, p.id, now());
    const d = dadosPelada(req.body, p);
    const ocupadas = vagasOcupadas(db, p.id);
    exige(d.vagas >= ocupadas, `Já há ${ocupadas} vaga(s) ocupada(s); o total não pode ser menor que isso`, 409);
    exige(d.valor_centavos === p.valor_centavos || ocupadas === 0,
      'O valor não pode mudar depois que há inscritos, pois eles já geraram PIX com o valor atual', 409);
    db.prepare(`UPDATE peladas SET local=?, data_hora=?, limite_sorteio=?, valor_centavos=?, tamanho_time=?, vagas=?, tipo_sorteio=?, duracao_min=? WHERE id=?`)
      .run(d.local, d.data_hora, d.limite_sorteio, d.valor_centavos, d.tamanho_time, d.vagas, d.tipo_sorteio, d.duracao_min, p.id);
    res.json(getPelada(p.id));
  }));

  app.delete('/peladas/:id', auth, wrap((req, res) => {
    const p = getPelada(req.params.id); soOrganizador(p, req.userId);
    const pagos = p.valor_centavos > 0
      ? db.prepare(`SELECT COUNT(*) c FROM inscricoes WHERE pelada_id=? AND status IN ('CONFIRMADO','REEMBOLSAR')`).get(p.id).c : 0;
    exige(pagos === 0 || req.query.forcar === '1',
      `Há ${pagos} pagamento(s) confirmado(s). Ao excluir, o reembolso fica por sua conta.`, 409, { pagamentos_confirmados: pagos });
    const afetados = p.status === 'ENCERRADA'
      ? db.prepare('SELECT user_id FROM inscricoes WHERE pelada_id=? AND time_id IS NOT NULL').all(p.id).map((r) => r.user_id) : [];
    db.transaction(() => {
      db.prepare('DELETE FROM avaliacoes WHERE pelada_id=?').run(p.id);
      db.prepare('DELETE FROM inscricoes WHERE pelada_id=?').run(p.id);
      db.prepare('DELETE FROM times WHERE pelada_id=?').run(p.id);
      db.prepare('DELETE FROM peladas WHERE id=?').run(p.id);
      afetados.forEach((id) => recalcularRating(db, id));
    })();
    res.json({ ok: true, reembolsos_pendentes: pagos });
  }));

  // ---- Módulo 3: detalhes, inscrição e pagamento ----
  app.get('/peladas', auth, wrap((_req, res) => {
    const rows = db.prepare(`SELECT * FROM peladas ORDER BY data_hora DESC LIMIT 50`).all();
    res.json(rows.map((p) => {
      expirarPendentes(db, p.id, now());
      return { ...p, vagas_restantes: p.vagas - vagasOcupadas(db, p.id) };
    }));
  }));

  app.get('/peladas/:id', auth, wrap((req, res) => {
    const p = fecharSeVencida(db, getPelada(req.params.id), now());
    expirarPendentes(db, p.id, now());
    const souOrg = p.organizador_id === req.userId;
    const inscritos = db.prepare(`SELECT i.user_id, i.status, i.nivel_organizador, u.apelido, u.posicao_principal posicao, u.nota_media
      FROM inscricoes i JOIN users u ON u.id=i.user_id
      WHERE i.pelada_id=? AND i.status IN ('CONFIRMADO','PENDENTE_PAGAMENTO') ORDER BY i.id`).all(p.id)
      .map(({ nivel_organizador, ...r }) => (souOrg ? { ...r, nivel_organizador } : r));
    const minha = db.prepare('SELECT status, pix_copia_cola, pix_expira_em FROM inscricoes WHERE pelada_id=? AND user_id=?')
      .get(p.id, req.userId) || null;
    res.json({ ...p, vagas_restantes: p.vagas - vagasOcupadas(db, p.id), inscritos, minha_inscricao: minha, sou_organizador: souOrg });
  }));

  app.post('/peladas/:id/inscricao', auth, wrap(async (req, res) => {
    const p = getPelada(req.params.id);
    const agora = now();
    expirarPendentes(db, p.id, agora);
    exige(p.status === 'ABERTA' && agora < p.limite_sorteio, 'Inscrições encerradas', 409);
    const atual = db.prepare('SELECT * FROM inscricoes WHERE pelada_id=? AND user_id=?').get(p.id, req.userId);
    exige(!atual || atual.status !== 'CONFIRMADO', 'Você já está confirmado', 409);
    if (atual?.status === 'PENDENTE_PAGAMENTO')
      return res.json({ status: atual.status, pix_copia_cola: atual.pix_copia_cola, expira_em: atual.pix_expira_em });
    exige(vagasOcupadas(db, p.id) < p.vagas, 'Sem vagas disponíveis', 409);

    const txid = randomBytes(13).toString('hex');
    const cobranca = await pix.createCharge({ txid, valorCentavos: p.valor_centavos, descricao: `Pelada #${p.id}` });
    const expira = agora + PIX_TTL_MS;
    if (atual) db.prepare(`UPDATE inscricoes SET status='PENDENTE_PAGAMENTO', pix_txid=?, pix_copia_cola=?, pix_expira_em=? WHERE id=?`)
      .run(txid, cobranca.copiaECola, expira, atual.id);
    else db.prepare(`INSERT INTO inscricoes (pelada_id,user_id,status,pix_txid,pix_copia_cola,pix_expira_em)
      VALUES (?,?, 'PENDENTE_PAGAMENTO',?,?,?)`).run(p.id, req.userId, txid, cobranca.copiaECola, expira);
    res.status(201).json({ status: 'PENDENTE_PAGAMENTO', pix_copia_cola: cobranca.copiaECola, expira_em: expira });
  }));

  function confirmarPagamento(txid) {
    const i = db.prepare('SELECT * FROM inscricoes WHERE pix_txid=?').get(txid);
    exige(i, 'Cobrança desconhecida', 404);
    if (i.status === 'CONFIRMADO') return;
    const p = getPelada(i.pelada_id);
    const livre = i.status === 'PENDENTE_PAGAMENTO' || vagasOcupadas(db, p.id) < p.vagas;
    // Pagou após expirar e a vaga já foi tomada => marcar para reembolso
    db.prepare('UPDATE inscricoes SET status=? WHERE id=?').run(p.status !== 'ABERTA' || !livre ? 'REEMBOLSAR' : 'CONFIRMADO', i.id);
  }

  // Webhook chamado pelo gateway quando o PIX é liquidado
  app.post('/webhooks/pix', wrap((req, res) => {
    exige(req.headers['x-webhook-secret'] === webhookSecret, 'Webhook não autorizado', 401);
    if (req.body.status === 'PAGO') confirmarPagamento(req.body.txid);
    else exige(db.prepare('SELECT 1 FROM inscricoes WHERE pix_txid=?').get(req.body.txid), 'Cobrança desconhecida', 404);
    res.json({ ok: true });
  }));

  // Somente com gateway mock: simula a liquidação do PIX do próprio usuário
  if (devPay) app.post('/dev/pagar', auth, wrap((req, res) => {
    const i = db.prepare('SELECT * FROM inscricoes WHERE pelada_id=? AND user_id=?').get(req.body.pelada_id, req.userId);
    exige(i?.pix_txid, 'Sem cobrança para pagar', 404);
    confirmarPagamento(i.pix_txid);
    res.json({ ok: true });
  }));

  app.patch('/peladas/:id/jogadores/:userId/nivel', auth, wrap((req, res) => {
    const p = getPelada(req.params.id); soOrganizador(p, req.userId);
    const nivel = Number(req.body.nivel);
    exige(nivel >= 1 && nivel <= 5, 'nivel deve estar entre 1 e 5');
    const r = db.prepare('UPDATE inscricoes SET nivel_organizador=? WHERE pelada_id=? AND user_id=?').run(nivel, p.id, req.params.userId);
    exige(r.changes, 'Jogador não inscrito', 404);
    res.json({ ok: true });
  }));

  // ---- Módulo 4: sorteio ----
  app.post('/peladas/:id/sorteio', auth, wrap((req, res) => {
    const p = getPelada(req.params.id); soOrganizador(p, req.userId);
    res.json(realizarSorteio(db, p.id, now()));
  }));

  app.get('/peladas/:id/times', auth, wrap((req, res) => {
    const p = getPelada(req.params.id);
    exige(p.status !== 'ABERTA', 'Sorteio ainda não realizado', 409);
    const times = escalacao(db, p.id);
    res.json({ times, texto_whatsapp: textoWhatsApp(p, times) });
  }));

  // ---- Módulo 5: avaliação pós-jogo ----
  const peladaAtual = (id) => fecharSeVencida(db, getPelada(id), now());

  app.get('/peladas/:id/avaliacoes', auth, wrap((req, res) => {
    const p = peladaAtual(req.params.id);
    const fim = fimDaPartida(p);
    const estado = estadoJanela(p, now());
    const eu = db.prepare('SELECT time_id FROM inscricoes WHERE pelada_id=? AND user_id=?').get(p.id, req.userId);
    const joguei = Boolean(eu?.time_id);
    // O jogador só enxerga quem esteve no MESMO time e as próprias notas (voto anônimo)
    const companheiros = joguei ? db.prepare(`SELECT u.id user_id, u.apelido, u.posicao_principal posicao, av.nota nota_dada
      FROM inscricoes i JOIN users u ON u.id=i.user_id
      LEFT JOIN avaliacoes av ON av.pelada_id=i.pelada_id AND av.avaliador_id=? AND av.avaliado_id=u.id
      WHERE i.pelada_id=? AND i.time_id=? AND i.user_id!=? AND u.excluido_em IS NULL ORDER BY u.apelido`)
      .all(req.userId, p.id, eu.time_id, req.userId) : [];
    const minha_nota = estado === 'ENCERRADA' && joguei
      ? db.prepare('SELECT AVG(nota) media, COUNT(*) votos FROM avaliacoes WHERE pelada_id=? AND avaliado_id=?').get(p.id, req.userId) : null;
    res.json({ estado, abre_em: fim, fecha_em: fim + JANELA_MS, joguei, companheiros, minha_nota });
  }));

  app.put('/peladas/:id/avaliacoes/:userId', auth, wrap((req, res) => {
    avaliar(db, peladaAtual(req.params.id), req.userId, Number(req.params.userId), req.body?.nota, now());
    res.json({ ok: true });
  }));

  // Organizador pode encerrar antes das 24h (depois que a partida terminou)
  app.post('/peladas/:id/encerrar', auth, wrap((req, res) => {
    const p = peladaAtual(req.params.id); soOrganizador(p, req.userId);
    exige(p.status === 'SORTEADA', 'A pelada precisa estar sorteada e ainda não encerrada', 409);
    exige(now() >= fimDaPartida(p), 'A partida ainda não terminou', 409);
    encerrarPelada(db, p.id);
    res.json({ ok: true });
  }));

  app.use((_req, _res, next) => next(new HttpError(404, 'Rota não encontrada')));

  app.use((err, _req, res, _next) => {
    if (!(err instanceof HttpError)) console.error(err);
    res.status(err.status || 500).json({ erro: err.status ? err.message : 'Erro interno', ...err.dados });
  });
  return app;
}
