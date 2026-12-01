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

export async function criarCobranca({ db, pix, pelada, userId, agora, origem = 'DIRETA' }) {
  const txid = randomBytes(13).toString('hex');
  const c = await pix.createCharge({ txid, valorCentavos: pelada.valor_centavos, descricao: `Pelada #${pelada.id}` });
  const expira = agora + PIX_TTL_MS;
  const atual = db.prepare('SELECT id FROM inscricoes WHERE pelada_id=? AND user_id=?').get(pelada.id, userId);
  if (atual) db.prepare(`UPDATE inscricoes SET status='PENDENTE_PAGAMENTO', pix_txid=?, pix_copia_cola=?, pix_expira_em=?, origem=? WHERE id=?`)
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
    await criarCobranca({ db, pix, pelada: p, userId: prox.user_id, agora, origem: 'FILA' });
    db.prepare('DELETE FROM fila_espera WHERE id=?').run(prox.id);
    notifica(db, prox.user_id, p.id,
      `Abriu uma vaga na pelada "${p.local}" e você foi chamado da fila! Pague o PIX em até 15 minutos para garantir seu lugar.`, agora);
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
