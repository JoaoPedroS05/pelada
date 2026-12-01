import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, cadastra, H } from './helpers.js';
import { ManualPix, crc16, montaPayloadPix, CHAVE_PIX_VALIDA } from '../src/pixmanual.js';

test('BR Code: CRC16 de referência e estrutura do payload', () => {
  assert.equal(crc16('123456789'), '29B1');
  const p = montaPayloadPix({ chave: 'a@b.com', valorCentavos: 1550, nome: 'Joao', cidade: 'Recife', txid: 'abc123' });
  assert.match(p, /^000201010211/);
  assert.ok(p.includes('0014br.gov.bcb.pix0107a@b.com'));
  assert.ok(p.includes('540515.50'));
  assert.ok(p.includes('5802BR'));
  assert.equal(crc16(p.slice(0, -4)), p.slice(-4));
  assert.ok(CHAVE_PIX_VALIDA.test('+5581999998888'));
  assert.equal(CHAVE_PIX_VALIDA.test('com espaço'), false);
});

const base = (o = {}) => ({
  local: 'Quadra', data_hora: new Date(Date.parse('2026-11-10T22:00:00Z')).toISOString(),
  limite_sorteio: new Date(Date.parse('2026-11-10T20:00:00Z')).toISOString(),
  valor_centavos: 1000, tamanho_time: 2, vagas: 4, tipo_sorteio: 'ALEATORIO', ...o,
});
const novo = async (extra = {}) => {
  const ctx = await setup({ pix: new ManualPix() });
  const org = await cadastra(ctx.call, 0);
  return { ctx, org, ...extra };
};

test('manual: pelada paga exige chave PIX válida e a chave só aparece ao organizador', async () => {
  const { ctx, org } = await novo(); const { call, fim } = ctx;
  assert.equal((await call('POST', '/peladas', base(), org.token)).status, 400);
  assert.equal((await call('POST', '/peladas', base({ pix_chave: 'com espaço' }), org.token)).status, 400);
  const ok = await call('POST', '/peladas', base({ pix_chave: 'org@x.com' }), org.token);
  assert.equal(ok.status, 201);
  const j = await cadastra(call, 1);
  const id = ok.body.id;
  assert.equal('pix_chave' in (await call('GET', `/peladas/${id}`, null, j.token)).body, false);
  assert.equal((await call('GET', `/peladas/${id}`, null, org.token)).body.pix_chave, 'org@x.com');
  assert.equal((await call('GET', '/config')).body.pix_manual, true);
  fim();
});

test('manual: QR, "já paguei", organizador confirma; recusar libera a vaga', async () => {
  const { ctx, org } = await novo(); const { call, fim, db } = ctx;
  const id = (await call('POST', '/peladas', base({ pix_chave: 'org@x.com', vagas: 2 }), org.token)).body.id;
  const [a, b] = [await cadastra(call, 1), await cadastra(call, 2)];
  const ins = await call('POST', `/peladas/${id}/inscricao`, {}, a.token);
  assert.equal(ins.status, 201);
  assert.match(ins.body.pix_copia_cola, /br\.gov\.bcb\.pix0109org@x\.com/);
  assert.match(ins.body.pix_qr, /^data:image\/svg\+xml/);
  assert.equal((await call('POST', `/peladas/${id}/pagamentos/${a.user.id}/confirmar`, {}, b.token)).status, 403);
  // avisou que pagou: não expira
  assert.equal((await call('POST', `/peladas/${id}/inscricao/informar-pagamento`, {}, a.token)).status, 200);
  ctx.avanca(2 * H);
  const det = (await call('GET', `/peladas/${id}`, null, org.token)).body;
  const ia = det.inscritos.find((i) => i.user_id === a.user.id);
  assert.equal(ia.status, 'PENDENTE_PAGAMENTO'); assert.equal(ia.informou_pagamento, true);
  assert.match((await call('GET', '/notificacoes', null, org.token)).body.itens[0].mensagem, /avisou que pagou/);
  assert.equal((await call('POST', `/peladas/${id}/pagamentos/${a.user.id}/confirmar`, {}, org.token)).status, 200);
  assert.equal(db.prepare('SELECT status FROM inscricoes WHERE user_id=?').get(a.user.id).status, 'CONFIRMADO');
  // b entra e é recusado
  await call('POST', `/peladas/${id}/inscricao`, {}, b.token);
  assert.equal((await call('POST', `/peladas/${id}/pagamentos/${b.user.id}/recusar`, {}, org.token)).status, 200);
  assert.equal(db.prepare('SELECT status FROM inscricoes WHERE user_id=?').get(b.user.id).status, 'CANCELADO');
  assert.equal((await call('POST', `/peladas/${id}/pagamentos/${b.user.id}/confirmar`, {}, org.token)).status, 404);
  fim();
});

test('manual: sem avisar, o pendente expira; editar a chave muda o payload; pelada grátis confirma direto', async () => {
  const { ctx, org } = await novo(); const { call, fim } = ctx;
  const id = (await call('POST', '/peladas', base({ pix_chave: 'org@x.com' }), org.token)).body.id;
  const a = await cadastra(call, 1);
  await call('POST', `/peladas/${id}/inscricao`, {}, a.token);
  const put = await call('PATCH', `/peladas/${id}`, base({ pix_chave: 'nova@x.com' }), org.token);
  assert.equal(put.status, 200);
  const m = (await call('GET', `/peladas/${id}`, null, a.token)).body.minha_inscricao;
  assert.ok(m.pix_copia_cola.includes('nova@x.com'));
  ctx.avanca(H);
  assert.equal((await call('GET', `/peladas/${id}`, null, a.token)).body.minha_inscricao.status, 'EXPIRADO');
  const g = (await call('POST', '/peladas', base({ valor_centavos: 0 }), org.token)).body.id;
  const r = await call('POST', `/peladas/${g}/inscricao`, {}, a.token);
  assert.equal(r.status, 201); assert.equal(r.body.status, 'CONFIRMADO');
  fim();
});
