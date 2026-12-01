import { HttpError } from './services.js';

export const JANELA_MS = 24 * 3600 * 1000; // avaliação fica aberta por 24h após o fim da partida
export const ULTIMAS_PARTIDAS = 10;        // janela da média móvel

export const fimDaPartida = (p) => p.data_hora + p.duracao_min * 60_000;

// INDISPONIVEL (antes do sorteio) | AGUARDANDO (partida em andamento) | ABERTA | ENCERRADA
export function estadoJanela(p, agora) {
  if (p.status === 'ENCERRADA') return 'ENCERRADA';
  if (p.status !== 'SORTEADA') return 'INDISPONIVEL';
  const fim = fimDaPartida(p);
  if (agora < fim) return 'AGUARDANDO';
  return agora < fim + JANELA_MS ? 'ABERTA' : 'ENCERRADA';
}

// Nota = média das médias recebidas em cada uma das últimas N peladas encerradas.
export function recalcularRating(db, userId) {
  const partidas = db.prepare(`SELECT COUNT(*) c FROM inscricoes i JOIN peladas p ON p.id=i.pelada_id
    WHERE i.user_id=? AND i.time_id IS NOT NULL AND p.status='ENCERRADA'`).get(userId).c;
  const { a } = db.prepare(`SELECT AVG(m) a FROM (
      SELECT AVG(av.nota) m FROM avaliacoes av JOIN peladas p ON p.id=av.pelada_id
      WHERE av.avaliado_id=? AND p.status='ENCERRADA'
      GROUP BY av.pelada_id ORDER BY MAX(p.data_hora) DESC LIMIT ?)`).get(userId, ULTIMAS_PARTIDAS);
  db.prepare('UPDATE users SET nota_media=?, partidas=? WHERE id=?').run(a ?? 3.0, partidas, userId);
}

export function encerrarPelada(db, peladaId) {
  const jogadores = db.prepare('SELECT user_id FROM inscricoes WHERE pelada_id=? AND time_id IS NOT NULL').all(peladaId);
  db.transaction(() => {
    db.prepare(`UPDATE peladas SET status='ENCERRADA' WHERE id=? AND status='SORTEADA'`).run(peladaId);
    for (const { user_id } of jogadores) recalcularRating(db, user_id);
  })();
}

// Fechamento "preguiçoso": se o prazo de 24h passou, encerra e recalcula na hora.
export function fecharSeVencida(db, pelada, agora) {
  if (pelada.status === 'SORTEADA' && estadoJanela(pelada, agora) === 'ENCERRADA') {
    encerrarPelada(db, pelada.id);
    return db.prepare('SELECT * FROM peladas WHERE id=?').get(pelada.id);
  }
  return pelada;
}

export function encerrarVencidas(db, agora) {
  const ids = [];
  for (const p of db.prepare(`SELECT * FROM peladas WHERE status='SORTEADA'`).all())
    if (estadoJanela(p, agora) === 'ENCERRADA') { encerrarPelada(db, p.id); ids.push(p.id); }
  return ids;
}

export function avaliar(db, pelada, avaliadorId, avaliadoId, nota, agora) {
  const estado = estadoJanela(pelada, agora);
  if (estado === 'INDISPONIVEL') throw new HttpError(409, 'A avaliação só existe depois do sorteio dos times');
  if (estado === 'AGUARDANDO') throw new HttpError(409, 'A avaliação abre quando a partida terminar');
  if (estado === 'ENCERRADA') throw new HttpError(409, 'O prazo de 24 horas para avaliar já acabou');
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw new HttpError(400, 'A nota deve ser um número inteiro de 1 a 5');
  if (avaliadorId === avaliadoId) throw new HttpError(400, 'Você não pode avaliar a si mesmo');
  const time = (uid) => db.prepare('SELECT time_id FROM inscricoes WHERE pelada_id=? AND user_id=?').get(pelada.id, uid)?.time_id;
  const meu = time(avaliadorId);
  if (!meu || meu !== time(avaliadoId))
    throw new HttpError(403, 'Você só pode avaliar quem jogou no seu time nesta pelada');
  db.prepare(`INSERT INTO avaliacoes (pelada_id,avaliador_id,avaliado_id,nota,criado_em) VALUES (?,?,?,?,?)
    ON CONFLICT(pelada_id,avaliador_id,avaliado_id) DO UPDATE SET nota=excluded.nota, criado_em=excluded.criado_em`)
    .run(pelada.id, avaliadorId, avaliadoId, nota, agora);
}
