import { randomBytes } from 'node:crypto';
import { PIX_TTL_MS, expirarPendentes, vagasOcupadas } from './services.js';
import { notifica } from './notificacoes.js';

// Serializa operações que mexem em vagas/PIX, evitando duas pessoas ocuparem a mesma vaga
// durante o `await` da criação da cobrança (o app roda em um único processo).
let cadeia = Promise.resolve();
export function serializado(fn) {
  const r = cadeia.then(fn);
  cadeia = r.then(() => {}, () => {});
  return r;
}

// Código "copia e cola" atual: no modo manual é recalculado da chave PIX da pelada (se o organizador
// corrigir a chave, quem ainda vai pagar já vê o código certo); nos gateways reais vale o que foi gerado.
export function copiaEColaAtual(db, pix, pelada, inscricao) {
  if (!pix.manual || !inscricao?.pix_txid || !pelada.pix_chave) return inscricao?.pix_copia_cola ?? null;
  const org = db.prepare('SELECT nome FROM users WHERE id=?').get(pelada.organizador_id);
  return pix.payload({ chave: pelada.pix_chave, valorCentavos: pelada.valor_centavos, nome: org?.nome, txid: inscricao.pix_txid });
}

export async function criarCobranca({ db, pix, pelada, userId, agora, origem = 'DIRETA' }) {
  const atual = db.prepare('SELECT id FROM inscricoes WHERE pelada_id=? AND user_id=?').get(pelada.id, userId);
  // Pelada grátis no modo manual: não há o que pagar, a vaga já nasce confirmada.
  if (pix.confirmaGratis && pelada.valor_centavos === 0) {
    if (atual) db.prepare(`UPDATE inscricoes SET status='CONFIRMADO', pix_txid=NULL, pix_copia_cola=NULL, pix_expira_em=NULL, informou_pagamento_em=NULL, origem=? WHERE id=?`).run(origem, atual.id);
    else db.prepare(`INSERT INTO inscricoes (pelada_id,user_id,status,origem) VALUES (?,?, 'CONFIRMADO',?)`).run(pelada.id, userId, origem);
    return { status: 'CONFIRMADO' };
  }
  const txid = randomBytes(13).toString('hex');
  const recebedor = db.prepare('SELECT nome FROM users WHERE id=?').get(pelada.organizador_id);
  const c = await pix.createCharge({ txid, valorCentavos: pelada.valor_centavos, descricao: `Pelada #${pelada.id}`, pelada, recebedorNome: recebedor?.nome });
  const expira = agora + PIX_TTL_MS;
  if (atual) db.prepare(`UPDATE inscricoes SET status='PENDENTE_PAGAMENTO', pix_txid=?, pix_copia_cola=?, pix_expira_em=?, origem=?, informou_pagamento_em=NULL WHERE id=?`)
    .run(txid, c.copiaECola, expira, origem, atual.id);
  else db.prepare(`INSERT INTO inscricoes (pelada_id,user_id,status,pix_txid,pix_copia_cola,pix_expira_em,origem)
    VALUES (?,?, 'PENDENTE_PAGAMENTO',?,?,?,?)`).run(pelada.id, userId, txid, c.copiaECola, expira, origem);
  return { status: 'PENDENTE_PAGAMENTO', pix_copia_cola: c.copiaECola, expira_em: expira };
}

// Fila válida = sem contas excluídas e sem quem já tem vaga/reembolso pendente. Ordem de chegada.
export const filaDaPelada = (db, peladaId) => db.prepare(`
  SELECT f.id, f.user_id, f.criado_em, u.apelido FROM fila_espera f JOIN users u ON u.id=f.user_id
  WHERE f.pelada_id=? AND u.excluido_em IS NULL
    AND NOT EXISTS (SELECT 1 FROM inscricoes i WHERE i.pelada_id=f.pelada_id AND i.user_id=f.user_id
                    AND i.status IN ('CONFIRMADO','PENDENTE_PAGAMENTO','REEMBOLSAR'))
  ORDER BY f.criado_em, f.id`).all(peladaId);

// Chama o próximo da fila para cada vaga livre: gera um PIX novo (15 min) e avisa a pessoa.
// Chamar SEMPRE dentro de serializado().
export async function promoverFila(db, pix, peladaId, agora) {
  let promovidos = 0;
  for (;;) {
    const p = db.prepare('SELECT * FROM peladas WHERE id=?').get(peladaId);
    if (!p || p.status !== 'ABERTA' || agora >= p.limite_sorteio) return promovidos;
    expirarPendentes(db, p.id, agora);
    if (p.vagas - vagasOcupadas(db, p.id) <= 0) return promovidos;
    const prox = filaDaPelada(db, p.id)[0];
    if (!prox) return promovidos;
    let c;
    try { c = await criarCobranca({ db, pix, pelada: p, userId: prox.user_id, agora, origem: 'FILA' }); }
    catch (e) { console.error('[fila] não foi possível chamar o próximo:', e.message); return promovidos; } // segue na fila; tenta de novo depois
    db.prepare('DELETE FROM fila_espera WHERE id=?').run(prox.id);
    notifica(db, prox.user_id, p.id, c.status === 'CONFIRMADO'
      ? `Abriu uma vaga na pelada "${p.local}" e você foi chamado da fila! Sua vaga já está confirmada.`
      : `Abriu uma vaga na pelada "${p.local}" e você foi chamado da fila! Pague o PIX em até 15 minutos para garantir seu lugar.`, agora);
    promovidos++;
  }
}

// Usada pelo job periódico: pega vagas abertas por PIX expirado, mesmo sem ninguém acessando o app.
export async function processarFilas(db, pix, agora) {
  const ids = db.prepare(`SELECT DISTINCT f.pelada_id id FROM fila_espera f JOIN peladas p ON p.id=f.pelada_id WHERE p.status='ABERTA'`).all();
  let total = 0;
  for (const { id } of ids) total += await serializado(() => promoverFila(db, pix, id, agora));
  return total;
}
