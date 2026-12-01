import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, H } from './helpers.js';
import { peladaSorteada } from './fase3-helpers.js';
import { notaDaPelada } from '../src/avaliacao.js';

test('notaDaPelada: média simples com poucos votos e aparada com 4 ou mais', () => {
  assert.equal(notaDaPelada([1, 2, 3]), 2);
  assert.equal(notaDaPelada([5]), 5);
  assert.equal(notaDaPelada([1, 5, 5, 5]), 5);          // descarta o 1 e um 5
  assert.equal(notaDaPelada([1, 3, 4, 5]), 3.5);
  assert.equal(notaDaPelada([2, 2, 2, 2, 5]), 2);       // um voto alto isolado não pesa
});

test('detecta quem avalia fora do padrão; organizador anula e restaura; nota é refeita', async () => {
  const ctx = await setup({ devPay: true }); const { call, avanca, fim } = ctx;
  const { org, p, doTime } = await peladaSorteada(ctx, 8);
  const [a, b, c, d] = doTime[0];
  const nota = (de, para, n) => call('PUT', `/peladas/${p.id}/avaliacoes/${para.user.id}`, { nota: n }, de.token);

  assert.equal((await call('GET', `/peladas/${p.id}/moderacao`, null, org.token)).status, 200); // sorteada: já existe
  avanca(6 * H);
  for (const [de, para] of [[b, a], [d, a], [a, b], [d, b], [a, d], [b, d], [a, c], [b, c], [d, c]]) await nota(de, para, 5);
  for (const alvo of [a, b, d]) await nota(c, alvo, 1); // c derruba todo mundo

  assert.equal((await call('GET', `/peladas/${p.id}/moderacao`, null, a.token)).status, 403);
  const m = (await call('GET', `/peladas/${p.id}/moderacao`, null, org.token)).body.suspeitos;
  assert.equal(m.length, 1);
  assert.equal(m[0].avaliador_id, c.user.id);
  assert.deepEqual(m[0].motivos.sort(), ['FORA_DO_CONSENSO', 'TODAS_NOTA_MINIMA']);
  assert.equal(m[0].anulada, false); assert.deepEqual(m[0].votos.map((v) => v.nota), [1, 1, 1]);

  // só o organizador anula; precisa informar true/false
  assert.equal((await call('PUT', `/peladas/${p.id}/moderacao/${c.user.id}`, { anulada: true }, a.token)).status, 403);
  assert.equal((await call('PUT', `/peladas/${p.id}/moderacao/${c.user.id}`, {}, org.token)).status, 400);
  assert.equal((await call('PUT', `/peladas/${p.id}/moderacao/${org.user.id}`, { anulada: true }, org.token)).status, 404);
  assert.equal((await call('PUT', `/peladas/${p.id}/moderacao/${c.user.id}`, { anulada: true }, org.token)).status, 200);
  assert.match((await call('GET', '/notificacoes', null, c.token)).body.itens[0].mensagem, /desconsiderou suas avaliações/);
  assert.equal((await nota(c, a, 3)).status, 403); // quem foi anulado não vota de novo

  await call('POST', `/peladas/${p.id}/encerrar`, {}, org.token);
  const rating = async (j) => (await call('GET', '/me', null, j.token)).body.nota_media;
  assert.equal(await rating(a), 4);                                  // votos 5,5 (o 1 foi anulado) => (5+3)/2
  const minha = (await call('GET', `/peladas/${p.id}/avaliacoes`, null, a.token)).body.minha_nota;
  assert.deepEqual(minha, { media: 5, votos: 2 });
  assert.equal((await call('GET', `/peladas/${p.id}/moderacao`, null, org.token)).body.suspeitos[0].anulada, true);

  // restaurar refaz a nota com os votos de volta (5,5,1 => 3,67 => 3,33)
  assert.equal((await call('PUT', `/peladas/${p.id}/moderacao/${c.user.id}`, { anulada: false }, org.token)).status, 200);
  assert.ok(Math.abs((await rating(a)) - (11 / 3 + 3) / 2) < 1e-9);
  fim();
});

test('votos com consenso normal não geram suspeita', async () => {
  const ctx = await setup({ devPay: true }); const { call, avanca, fim } = ctx;
  const { org, p, doTime } = await peladaSorteada(ctx, 8);
  const [a, b, c, d] = doTime[0];
  avanca(6 * H);
  const notas = { [a.user.id]: 4, [b.user.id]: 3, [c.user.id]: 5, [d.user.id]: 2 };
  for (const de of [a, b, c, d]) for (const para of [a, b, c, d]) if (de !== para)
    await call('PUT', `/peladas/${p.id}/avaliacoes/${para.user.id}`, { nota: notas[para.user.id] }, de.token);
  assert.deepEqual((await call('GET', `/peladas/${p.id}/moderacao`, null, org.token)).body.suspeitos, []);
  fim();
});
