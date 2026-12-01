import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, cadastra, H } from './helpers.js';
import { criaPelada, inscreveEPaga } from './fase3-helpers.js';
import { MockPix } from '../src/pix.js';
import { processarFilas } from '../src/fila.js';

const meus = async (call, p, j) => (await call('GET', `/peladas/${p.id}`, null, j.token)).body;
const avisos = async (call, j) => (await call('GET', '/notificacoes', null, j.token)).body;

test('fila: entra só com pelada cheia, mantém ordem e permite sair', async () => {
  const ctx = await setup({ devPay: true }); const { call, fim } = ctx;
  const org = await cadastra(call, 0);
  const p = await criaPelada(ctx, org, { vagas: 2 });
  const [a, b, c, d] = [await cadastra(call, 1), await cadastra(call, 2), await cadastra(call, 3), await cadastra(call, 4)];
  assert.equal((await call('POST', `/peladas/${p.id}/fila`, {}, c.token)).status, 409); // ainda há vaga
  await inscreveEPaga(ctx, p, a); await inscreveEPaga(ctx, p, b);
  const cheia = await call('POST', `/peladas/${p.id}/inscricao`, {}, c.token);
  assert.equal(cheia.status, 409); assert.equal(cheia.body.fila_disponivel, true);
  assert.equal((await call('POST', `/peladas/${p.id}/fila`, {}, a.token)).status, 409); // quem tem vaga não entra na fila
  assert.deepEqual((await call('POST', `/peladas/${p.id}/fila`, {}, c.token)).body, { posicao: 1 });
  assert.deepEqual((await call('POST', `/peladas/${p.id}/fila`, {}, d.token)).body, { posicao: 2 });
  assert.equal((await call('POST', `/peladas/${p.id}/fila`, {}, d.token)).status, 409); // já está na fila
  const det = await meus(call, p, d);
  assert.equal(det.minha_posicao_fila, 2); assert.equal(det.fila_tamanho, 2); assert.equal('fila' in det, false); // lista só p/ organizador
  assert.deepEqual((await meus(call, p, org)).fila.map((f) => f.apelido), ['J3', 'J4']);
  assert.equal((await call('DELETE', `/peladas/${p.id}/fila`, null, c.token)).status, 200);
  assert.equal((await call('DELETE', `/peladas/${p.id}/fila`, null, c.token)).status, 404);
  assert.equal((await meus(call, p, d)).minha_posicao_fila, 1);
  fim();
});

test('cancelar vaga paga chama o próximo da fila com PIX novo e avisa todo mundo', async () => {
  const ctx = await setup({ devPay: true }); const { call, fim } = ctx;
  const org = await cadastra(call, 0);
  const p = await criaPelada(ctx, org, { vagas: 2 });
  const [a, b, c, intruso] = [await cadastra(call, 1), await cadastra(call, 2), await cadastra(call, 3), await cadastra(call, 4)];
  await inscreveEPaga(ctx, p, a); await inscreveEPaga(ctx, p, b);
  await call('POST', `/peladas/${p.id}/fila`, {}, c.token);

  const cancel = await call('DELETE', `/peladas/${p.id}/inscricao`, null, a.token);
  assert.deepEqual(cancel.body, { ok: true, reembolso: true });
  assert.equal((await call('DELETE', `/peladas/${p.id}/inscricao`, null, a.token)).status, 404);

  const dc = await meus(call, p, c);
  assert.equal(dc.minha_inscricao.status, 'PENDENTE_PAGAMENTO'); assert.equal(dc.minha_inscricao.origem, 'FILA');
  assert.ok(dc.minha_inscricao.pix_copia_cola); assert.equal(dc.minha_posicao_fila, null);
  const avC = await avisos(call, c);
  assert.equal(avC.nao_lidas, 1); assert.match(avC.itens[0].mensagem, /chamado da fila/);
  assert.match((await avisos(call, org)).itens[0].mensagem, /J1 cancelou a vaga paga/);

  // a vaga já é do primeiro da fila: quem chega de fora não fura a fila
  assert.equal((await call('POST', `/peladas/${p.id}/inscricao`, {}, intruso.token)).status, 409);
  // quem cancelou não consegue reentrar enquanto o reembolso estiver pendente
  assert.equal((await call('POST', `/peladas/${p.id}/inscricao`, {}, a.token)).status, 409);

  // organizador vê e conclui o reembolso
  assert.deepEqual((await meus(call, p, org)).reembolsos.map((r) => r.apelido), ['J1']);
  assert.equal((await call('POST', `/peladas/${p.id}/reembolsos/${a.user.id}/concluir`, {}, c.token)).status, 403);
  assert.equal((await call('POST', `/peladas/${p.id}/reembolsos/${a.user.id}/concluir`, {}, org.token)).status, 200);
  assert.deepEqual((await meus(call, p, org)).reembolsos, []);
  assert.match((await avisos(call, a)).itens[0].mensagem, /reembolso .* concluído/);

  await call('POST', '/dev/pagar', { pelada_id: p.id }, c.token);
  assert.equal((await meus(call, p, c)).minha_inscricao.status, 'CONFIRMADO');
  await call('POST', '/notificacoes/lidas', {}, c.token);
  assert.equal((await avisos(call, c)).nao_lidas, 0);
  fim();
});

test('PIX expirado abre vaga: o job da fila chama o próximo, mesmo sem ninguém acessando', async () => {
  const ctx = await setup({ devPay: true }); const { call, db, avanca, agora, fim } = ctx;
  const org = await cadastra(call, 0);
  const p = await criaPelada(ctx, org, { vagas: 1 });
  const [x, y] = [await cadastra(call, 1), await cadastra(call, 2)];
  await call('POST', `/peladas/${p.id}/inscricao`, {}, x.token); // não paga
  await call('POST', `/peladas/${p.id}/fila`, {}, y.token);
  assert.equal(await processarFilas(db, new MockPix(), agora()), 0); // PIX do X ainda vale
  avanca(16 * 60_000);
  assert.equal(await processarFilas(db, new MockPix(), agora()), 1);
  assert.equal(db.prepare('SELECT status FROM inscricoes WHERE user_id=?').get(x.user.id).status, 'EXPIRADO');
  assert.equal(db.prepare('SELECT status FROM inscricoes WHERE user_id=?').get(y.user.id).status, 'PENDENTE_PAGAMENTO');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM fila_espera').get().c, 0);
  fim();
});

test('aumentar as vagas chama a fila; cancelar pendente não gera reembolso; sorteio limpa a fila e avisa', async () => {
  const ctx = await setup({ devPay: true }); const { call, db, avanca, fim } = ctx;
  const org = await cadastra(call, 0);
  const p = await criaPelada(ctx, org, { vagas: 2, valor_centavos: 0 });
  const js = []; for (let i = 1; i <= 4; i++) js.push(await cadastra(call, i));
  await inscreveEPaga(ctx, p, js[0]); await inscreveEPaga(ctx, p, js[1]);
  await call('POST', `/peladas/${p.id}/fila`, {}, js[2].token);
  await call('POST', `/peladas/${p.id}/fila`, {}, js[3].token);

  assert.equal((await call('PATCH', `/peladas/${p.id}`, { vagas: 3 }, org.token)).status, 200);
  assert.equal((await meus(call, p, js[2])).minha_inscricao.status, 'PENDENTE_PAGAMENTO');
  assert.equal((await meus(call, p, js[3])).minha_posicao_fila, 1);
  // quem está pendente desiste: sem reembolso, e a vaga vai para o próximo
  assert.deepEqual((await call('DELETE', `/peladas/${p.id}/inscricao`, null, js[2].token)).body, { ok: true, reembolso: false });
  assert.equal((await meus(call, p, js[3])).minha_inscricao.status, 'PENDENTE_PAGAMENTO');

  await call('POST', '/dev/pagar', { pelada_id: p.id }, js[3].token);
  await call('POST', `/peladas/${p.id}/fila`, {}, js[2].token); // volta para a fila (pelada cheia de novo)
  assert.equal((await call('POST', `/peladas/${p.id}/sorteio`, {}, org.token)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM fila_espera').get().c, 0);
  assert.match((await avisos(call, js[0])).itens[0].mensagem, /foram sorteados/);
  assert.equal((await call('POST', `/peladas/${p.id}/fila`, {}, js[2].token)).status, 409);
  assert.equal((await call('DELETE', `/peladas/${p.id}/inscricao`, null, js[0].token)).status, 409); // já sorteada
  fim();
});

test('concorrência: duas pessoas pedindo a última vaga ao mesmo tempo, só uma fica', async () => {
  const ctx = await setup({ devPay: true }); const { call, fim } = ctx;
  const org = await cadastra(call, 0);
  const p = await criaPelada(ctx, org, { vagas: 1 });
  const js = []; for (let i = 1; i <= 6; i++) js.push(await cadastra(call, i));
  const rs = await Promise.all(js.map((j) => call('POST', `/peladas/${p.id}/inscricao`, {}, j.token)));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(rs.filter((r) => r.status === 409).length, 5);
  fim();
});
