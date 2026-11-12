import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, cadastra, H } from './helpers.js';

const nova = (agora, extra = {}) => ({
  local: 'Quadra Z', data_hora: new Date(agora + 5 * H).toISOString(), limite_sorteio: new Date(agora + 2 * H).toISOString(),
  valor_centavos: 1500, tamanho_time: 2, vagas: 4, tipo_sorteio: 'ALEATORIO', ...extra,
});
const paga = async (call, p, j) => {
  await call('POST', `/peladas/${p.id}/inscricao`, {}, j.token);
  await call('POST', '/dev/pagar', { pelada_id: p.id }, j.token);
};

test('editar pelada: só organizador, regras de vagas e valor, só enquanto aberta', async () => {
  const { call, agora, fim } = await setup({ devPay: true });
  const org = await cadastra(call, 0), j = await cadastra(call, 1);
  const p = (await call('POST', '/peladas', nova(agora()), org.token)).body;

  assert.equal((await call('PATCH', `/peladas/${p.id}`, { local: 'X' }, j.token)).status, 403);
  const r = await call('PATCH', `/peladas/${p.id}`, { local: '  Arena Nova ', valor_centavos: 2500, vagas: 6, tipo_sorteio: 'NIVEL_TECNICO' }, org.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.local, 'Arena Nova');
  assert.equal(r.body.valor_centavos, 2500);
  assert.equal(r.body.vagas, 6);
  assert.equal((await call('PATCH', `/peladas/${p.id}`, { limite_sorteio: new Date(agora() + 9 * H).toISOString() }, org.token)).status, 400);

  await paga(call, p, j);
  assert.equal((await call('PATCH', `/peladas/${p.id}`, { valor_centavos: 100 }, org.token)).status, 409);
  assert.equal((await call('PATCH', `/peladas/${p.id}`, { vagas: 0 }, org.token)).status, 400);
  const outro = await cadastra(call, 2);
  await paga(call, p, outro);
  assert.equal((await call('PATCH', `/peladas/${p.id}`, { vagas: 1 }, org.token)).status, 409);
  assert.equal((await call('PATCH', `/peladas/${p.id}`, { vagas: 2, local: 'Final' }, org.token)).status, 200);

  await call('POST', `/peladas/${p.id}/sorteio`, {}, org.token);
  assert.equal((await call('PATCH', `/peladas/${p.id}`, { local: 'Depois' }, org.token)).status, 409);
  fim();
});

test('excluir pelada: exige confirmação quando há pagamentos', async () => {
  const { call, agora, fim } = await setup({ devPay: true });
  const org = await cadastra(call, 0), j = await cadastra(call, 1);
  const p = (await call('POST', '/peladas', nova(agora()), org.token)).body;
  await paga(call, p, j);

  assert.equal((await call('DELETE', `/peladas/${p.id}`, null, j.token)).status, 403);
  const sem = await call('DELETE', `/peladas/${p.id}`, null, org.token);
  assert.equal(sem.status, 409);
  assert.equal(sem.body.pagamentos_confirmados, 1);
  const com = await call('DELETE', `/peladas/${p.id}?forcar=1`, null, org.token);
  assert.deepEqual(com.body, { ok: true, reembolsos_pendentes: 1 });
  assert.equal((await call('GET', `/peladas/${p.id}`, null, org.token)).status, 404);

  const livre = (await call('POST', '/peladas', nova(agora()), org.token)).body;
  assert.equal((await call('DELETE', `/peladas/${livre.id}`, null, org.token)).status, 200);
  fim();
});

test('trocar senha', async () => {
  const { call, fim } = await setup();
  const u = await cadastra(call, 1);
  assert.equal((await call('PATCH', '/me/senha', { senha_atual: 'errada', nova_senha: 'abcdef' }, u.token)).status, 403);
  assert.equal((await call('PATCH', '/me/senha', { senha_atual: '123456', nova_senha: 'abc' }, u.token)).status, 400);
  assert.equal((await call('PATCH', '/me/senha', { senha_atual: '123456', nova_senha: 'abcdef' }, u.token)).status, 200);
  assert.equal((await call('POST', '/auth/login', { email: 'j1@x.com', senha: '123456' })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'j1@x.com', senha: 'abcdef' })).status, 200);
  fim();
});

test('excluir conta: confere senha, bloqueia pendências e anonimiza', async () => {
  const { call, agora, fim } = await setup({ devPay: true });
  const org = await cadastra(call, 0), j = await cadastra(call, 1);
  const p = (await call('POST', '/peladas', nova(agora()), org.token)).body;

  assert.equal((await call('DELETE', '/me', { senha: 'errada' }, j.token)).status, 403);
  assert.equal((await call('DELETE', '/me', { senha: '123456' }, org.token)).status, 409); // organiza pelada aberta

  await paga(call, p, j);
  assert.equal((await call('DELETE', '/me', { senha: '123456' }, j.token)).status, 409); // vaga paga em pelada aberta

  await call('DELETE', `/peladas/${p.id}?forcar=1`, null, org.token);
  assert.equal((await call('DELETE', '/me', { senha: '123456' }, j.token)).status, 200);
  assert.equal((await call('GET', '/me', null, j.token)).status, 401); // token antigo deixa de valer
  assert.equal((await call('POST', '/auth/login', { email: 'j1@x.com', senha: '123456' })).status, 401);
  assert.equal((await call('DELETE', '/me', { senha: '123456' }, org.token)).status, 200); // sem peladas abertas agora
  // e-mail liberado para novo cadastro
  assert.equal((await call('POST', '/auth/register', { email: 'j1@x.com', senha: '123456', nome: 'Novo', apelido: 'Novo' })).status, 201);
  fim();
});
