import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { criaToken } from '../src/auth.js';

test('token válido de usuário inexistente (ex.: banco recriado) retorna 401, não 500', async () => {
  const { call, agora, fim } = await setup();
  const token = criaToken(999, 's', undefined, agora());
  for (const [m, rota] of [['GET', '/me'], ['GET', '/peladas'], ['PATCH', '/me'], ['DELETE', '/me']]) {
    const r = await call(m, rota, m === 'GET' ? null : {}, token);
    assert.equal(r.status, 401, `${m} ${rota}`);
  }
  fim();
});
