import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, H } from './helpers.js';
import { peladaSorteada } from './fase3-helpers.js';
import { resultadoDoTime } from '../src/estatisticas.js';

test('resultadoDoTime: vitória, empate, derrota e placar incompleto', () => {
  assert.equal(resultadoDoTime(3, [3, 1]), 'V');
  assert.equal(resultadoDoTime(1, [3, 1]), 'D');
  assert.equal(resultadoDoTime(2, [2, 2]), 'E');
  assert.equal(resultadoDoTime(3, [3, 1, 0]), 'V');
  assert.equal(resultadoDoTime(1, [3, 1, 3]), 'D');
  assert.equal(resultadoDoTime(3, [3, 3, 1]), 'E');
  assert.equal(resultadoDoTime(null, [3, null]), null);
  assert.equal(resultadoDoTime(3, [3, null]), null);
});

test('placar, histórico e aproveitamento do jogador', async () => {
  const ctx = await setup({ devPay: true }); const { call, avanca, fim } = ctx;
  const { org, p, times, doTime } = await peladaSorteada(ctx, 4);
  const placar = (a, b) => ({ placares: [{ time_id: times[0].id, gols: a }, { time_id: times[1].id, gols: b }] });

  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, placar(3, 1), org.token)).status, 409); // partida em andamento
  avanca(6 * H);
  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, placar(3, 1), doTime[0][0].token)).status, 403);
  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, { placares: [{ time_id: times[0].id, gols: 3 }] }, org.token)).status, 400);
  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, placar(-1, 1), org.token)).status, 400);
  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, { placares: [{ time_id: times[0].id, gols: 1 }, { time_id: times[0].id, gols: 1 }] }, org.token)).status, 400);
  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, placar(3, 1), org.token)).status, 200);
  assert.deepEqual((await call('GET', `/peladas/${p.id}/times`, null, org.token)).body.times.map((t) => t.gols), [3, 1]);

  // encerra e confere as estatísticas
  const [ganhador, perdedor] = [doTime[0][0], doTime[1][0]];
  await call('PUT', `/peladas/${p.id}/avaliacoes/${doTime[0][1].user.id}`, { nota: 5 }, ganhador.token);
  await call('POST', `/peladas/${p.id}/encerrar`, {}, org.token);
  const g = (await call('GET', '/me/estatisticas', null, ganhador.token)).body;
  assert.deepEqual([g.partidas, g.com_resultado, g.vitorias, g.empates, g.derrotas, g.aproveitamento], [1, 1, 1, 0, 0, 100]);
  assert.equal(g.historico[0].resultado, 'V'); assert.equal(g.historico[0].gols_time, 3); assert.equal(g.historico[0].local, 'Quadra F3');
  const par = (await call('GET', '/me/estatisticas', null, doTime[0][1].token)).body;
  assert.equal(par.historico[0].nota, 5); assert.equal(par.avaliacoes_recebidas, 1);
  const d = (await call('GET', '/me/estatisticas', null, perdedor.token)).body;
  assert.deepEqual([d.vitorias, d.derrotas, d.aproveitamento], [0, 1, 0]);

  // placar ainda pode ser corrigido depois de encerrada, e vira empate
  assert.equal((await call('PUT', `/peladas/${p.id}/resultado`, placar(2, 2), org.token)).status, 200);
  const e = (await call('GET', '/me/estatisticas', null, ganhador.token)).body;
  assert.deepEqual([e.vitorias, e.empates, e.aproveitamento], [0, 1, 33]);

  // estatísticas de outro jogador; organizador (não jogou) tem tudo zerado
  const outro = (await call('GET', `/jogadores/${perdedor.user.id}/estatisticas`, null, ganhador.token)).body;
  assert.equal(outro.jogador.apelido, perdedor.user.apelido); assert.equal(outro.partidas, 1); assert.equal('email' in outro.jogador, false);
  assert.equal((await call('GET', '/jogadores/9999/estatisticas', null, ganhador.token)).status, 404);
  const o = (await call('GET', '/me/estatisticas', null, org.token)).body;
  assert.deepEqual([o.partidas, o.aproveitamento, o.historico], [0, null, []]);
  fim();
});

test('sem placar registrado, a partida conta mas não entra em vitórias/derrotas', async () => {
  const ctx = await setup({ devPay: true }); const { call, avanca, fim } = ctx;
  const { org, p, doTime } = await peladaSorteada(ctx, 4);
  avanca(6 * H);
  await call('POST', `/peladas/${p.id}/encerrar`, {}, org.token);
  const s = (await call('GET', '/me/estatisticas', null, doTime[0][0].token)).body;
  assert.deepEqual([s.partidas, s.com_resultado, s.aproveitamento, s.historico[0].resultado], [1, 0, null, null]);
  fim();
});
