import { HttpError } from './services.js';

export const JANELA_MS = 24 * 3600 * 1000; // avaliação fica aberta por 24h após o fim da partida
export const ULTIMAS_PARTIDAS = 10;        // janela da média móvel
export const NOTA_NEUTRA = 3.0;            // nota de quem ainda não foi avaliado
export const PESO_INICIAL = 1;             // a nota neutra vale como 1 pelada: um voto isolado não derruba nem inflaciona
export const MIN_VOTOS_SUSPEITA = 3;       // só analisa quem avaliou ao menos 3 companheiros
export const DESVIO_SUSPEITO = 2.0;        // desvio médio (em estrelas) em relação ao consenso do time

export const fimDaPartida = (p) => p.data_hora + p.duracao_min * 60_000;

// INDISPONIVEL (antes do sorteio) | AGUARDANDO (partida em andamento) | ABERTA | ENCERRADA
export function estadoJanela(p, agora) {
  if (p.status === 'ENCERRADA') return 'ENCERRADA';
  if (p.status !== 'SORTEADA') return 'INDISPONIVEL';
  const fim = fimDaPartida(p);
  if (agora < fim) return 'AGUARDANDO';
  return agora < fim + JANELA_MS ? 'ABERTA' : 'ENCERRADA';
}

// Nota de uma pelada = média dos votos; com 4 votos ou mais, descarta o mais alto e o mais baixo
// (média aparada), para que um único voto exagerado não decida a nota.
export function notaDaPelada(notas) {
  const ordenadas = [...notas].sort((a, b) => a - b);
  const usadas = ordenadas.length >= 4 ? ordenadas.slice(1, -1) : ordenadas;
  return usadas.reduce((s, n) => s + n, 0) / usadas.length;
}

// Nota do jogador = média das notas por pelada nas últimas N peladas encerradas (votos anulados
// ficam de fora), puxada para a nota neutra por um peso inicial: poucas peladas => nota mais conservadora.
export function recalcularRating(db, userId) {
  const partidas = db.prepare(`SELECT COUNT(*) c FROM inscricoes i JOIN peladas p ON p.id=i.pelada_id
    WHERE i.user_id=? AND i.time_id IS NOT NULL AND p.status='ENCERRADA'`).get(userId).c;
  const linhas = db.prepare(`SELECT av.pelada_id, av.nota FROM avaliacoes av JOIN peladas p ON p.id=av.pelada_id
    WHERE av.avaliado_id=? AND av.anulada=0 AND p.status='ENCERRADA' ORDER BY p.data_hora DESC, p.id DESC`).all(userId);
  const porPelada = new Map();
  for (const l of linhas) {
    if (!porPelada.has(l.pelada_id)) porPelada.set(l.pelada_id, []);
    porPelada.get(l.pelada_id).push(l.nota);
  }
  const notas = [...porPelada.values()].slice(0, ULTIMAS_PARTIDAS).map(notaDaPelada);
  const nota = (notas.reduce((s, n) => s + n, 0) + PESO_INICIAL * NOTA_NEUTRA) / (notas.length + PESO_INICIAL);
  db.prepare('UPDATE users SET nota_media=?, partidas=? WHERE id=?').run(nota, partidas, userId);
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
  if (db.prepare('SELECT 1 FROM avaliacoes WHERE pelada_id=? AND avaliador_id=? AND anulada=1').get(pelada.id, avaliadorId))
    throw new HttpError(403, 'Suas avaliações nesta pelada foram desconsideradas pelo organizador');
  db.prepare(`INSERT INTO avaliacoes (pelada_id,avaliador_id,avaliado_id,nota,criado_em) VALUES (?,?,?,?,?)
    ON CONFLICT(pelada_id,avaliador_id,avaliado_id) DO UPDATE SET nota=excluded.nota, criado_em=excluded.criado_em`)
    .run(pelada.id, avaliadorId, avaliadoId, nota, agora);
}

// ---- Moderação ----
// Lista quem avaliou de forma suspeita nesta pelada. Só o organizador vê (isso quebra o anonimato dele de propósito).
export function votantesSuspeitos(db, peladaId) {
  const votos = db.prepare(`SELECT av.avaliador_id, av.avaliado_id, av.nota, av.anulada,
      ua.apelido avaliador, ub.apelido avaliado
    FROM avaliacoes av JOIN users ua ON ua.id=av.avaliador_id JOIN users ub ON ub.id=av.avaliado_id
    WHERE av.pelada_id=? ORDER BY av.avaliador_id, ub.apelido`).all(peladaId);
  const porAvaliador = new Map();
  for (const v of votos) {
    if (!porAvaliador.has(v.avaliador_id)) porAvaliador.set(v.avaliador_id, []);
    porAvaliador.get(v.avaliador_id).push(v);
  }
  const lista = [];
  for (const [avaliadorId, meus] of porAvaliador) {
    const motivos = [];
    if (meus.length >= MIN_VOTOS_SUSPEITA && meus.every((v) => v.nota === 1)) motivos.push('TODAS_NOTA_MINIMA');
    const desvios = [];
    for (const v of meus) {
      const outros = votos.filter((o) => o.avaliado_id === v.avaliado_id && o.avaliador_id !== avaliadorId && !o.anulada);
      if (outros.length >= 2) desvios.push(Math.abs(v.nota - outros.reduce((s, o) => s + o.nota, 0) / outros.length));
    }
    if (desvios.length >= MIN_VOTOS_SUSPEITA && desvios.reduce((s, d) => s + d, 0) / desvios.length >= DESVIO_SUSPEITO)
      motivos.push('FORA_DO_CONSENSO');
    const anulada = meus.every((v) => v.anulada === 1);
    if (motivos.length || anulada)
      lista.push({
        avaliador_id: avaliadorId, apelido: meus[0].avaliador, motivos, anulada,
        votos: meus.map((v) => ({ avaliado_id: v.avaliado_id, apelido: v.avaliado, nota: v.nota })),
      });
  }
  return lista;
}

// Anula (ou restaura) todos os votos de um avaliador numa pelada. Se a pelada já encerrou, refaz as notas.
export function anularVotos(db, pelada, avaliadorId, anulada) {
  const alvos = db.prepare('SELECT avaliado_id FROM avaliacoes WHERE pelada_id=? AND avaliador_id=?').all(pelada.id, avaliadorId);
  if (!alvos.length) throw new HttpError(404, 'Esse jogador não avaliou ninguém nesta pelada');
  db.transaction(() => {
    db.prepare('UPDATE avaliacoes SET anulada=? WHERE pelada_id=? AND avaliador_id=?').run(anulada ? 1 : 0, pelada.id, avaliadorId);
    if (pelada.status === 'ENCERRADA') for (const { avaliado_id } of alvos) recalcularRating(db, avaliado_id);
  })();
}
