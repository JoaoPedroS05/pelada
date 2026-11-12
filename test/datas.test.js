import test from 'node:test';
import assert from 'node:assert/strict';
import { paraISO, dataBR, horaBR, quandoBR, mascaraData, mascaraHora } from '../public/datas.js';

test('paraISO interpreta no horário de Brasília', () => {
  assert.equal(paraISO('06/11/2026', '15:30'), '2026-11-06T15:30:00-03:00');
  assert.equal(Date.parse(paraISO('06/11/2026', '15:30')), Date.UTC(2026, 10, 6, 18, 30));
});
test('ida e volta: ms -> dd/mm/aaaa e hh:mm de Brasília', () => {
  const ms = Date.parse(paraISO('25/12/2026', '00:05'));
  assert.equal(dataBR(ms), '25/12/2026');
  assert.equal(horaBR(ms), '00:05');
  assert.equal(quandoBR(ms), '25/12/2026 às 00:05');
});
test('rejeita datas e horas inexistentes ou mal formatadas', () => {
  for (const [d, h] of [['31/02/2026', '10:00'], ['2026-11-06', '10:00'], ['06/11/2026', '25:00'], ['06/11/2026', '10:60'], ['6/11/2026', '10:00']])
    assert.throws(() => paraISO(d, h));
});
test('máscaras de digitação', () => {
  assert.equal(mascaraData('25122026'), '25/12/2026');
  assert.equal(mascaraData('2512'), '25/12');
  assert.equal(mascaraHora('1930'), '19:30');
  assert.equal(mascaraHora('19a3x0'), '19:30');
});
