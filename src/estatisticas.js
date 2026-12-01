import { notaDaPelada } from './avaliacao.js';

export const PONTOS = { V: 3, E: 1, D: 0 };

// Resultado de um time pelo ranking de gols: V = único com mais gols, E = empatou no topo, D = demais.
// Retorna null enquanto algum time da pelada estiver sem placar.
export function resultadoDoTime(golsDoTime, todosOsGols) {
  if (golsDoTime == null || todosOsGols.some((g) => g == null)) return null;
  const max = Math.max(...todosOsGols);
  if (golsDoTime < max) return 'D';
  return todosOsGols.filter((g) => g === max).length === 1 ? 'V' : 'E';
}

export function estatisticasJogador(db, userId, limiteHistorico = 20) {
  const linhas = db.prepare(`SELECT p.id pelada_id, p.local, p.data_hora, t.id time_id, t.nome time_nome, t.gols
      FROM inscricoes i JOIN peladas p ON p.id=i.pelada_id JOIN times t ON t.id=i.time_id
      WHERE i.user_id=? AND p.status='ENCERRADA' ORDER BY p.data_hora DESC, p.id DESC`).all(userId);
  const golsDe = db.prepare('SELECT gols FROM times WHERE pelada_id=?');
  const votos = db.prepare('SELECT nota FROM avaliacoes WHERE pelada_id=? AND avaliado_id=? AND anulada=0');
  const total = { V: 0, E: 0, D: 0 };
  const historico = linhas.map((l) => {
    const resultado = resultadoDoTime(l.gols, golsDe.all(l.pelada_id).map((r) => r.gols));
    if (resultado) total[resultado]++;
    const notas = votos.all(l.pelada_id, userId).map((v) => v.nota);
    return {
      pelada_id: l.pelada_id, local: l.local, data_hora: l.data_hora, time: l.time_nome, gols_time: l.gols,
      resultado, nota: notas.length ? notaDaPelada(notas) : null, votos: notas.length,
    };
  });
  const comResultado = total.V + total.E + total.D;
  const u = db.prepare('SELECT nota_media FROM users WHERE id=?').get(userId);
  return {
    partidas: linhas.length,
    com_resultado: comResultado,
    vitorias: total.V, empates: total.E, derrotas: total.D,
    aproveitamento: comResultado ? Math.round(((total.V * PONTOS.V + total.E * PONTOS.E) / (comResultado * PONTOS.V)) * 100) : null,
    nota_media: u?.nota_media ?? 3,
    avaliacoes_recebidas: historico.reduce((s, h) => s + h.votos, 0),
    historico: historico.slice(0, limiteHistorico),
  };
}
