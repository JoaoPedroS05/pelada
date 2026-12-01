import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, cadastra, H } from './helpers.js';
import { openDb } from '../src/db.js';
import { recalcularRating } from '../src/avaliacao.js';

const iso = (ms) => new Date(ms).toISOString();

// 4 jogadores pagos e sorteados em 2 times de 2; o organizador não joga. Partida termina em agora+6h.
async function peladaSorteada({ call, agora }) {
  const org = await cadastra(call, 0);
  const p = (await call('POST', '/peladas', {
    local: 'Q', data_hora: iso(agora() + 5 * H), limite_sorteio: iso(agora() + 2 * H), duracao_min: 60,
    valor_centavos: 1000, tamanho_time: 2, vagas: 4, tipo_sorteio: 'ALEATORIO',
  }, org.token)).body;
  const js = [];
  for (let n = 1; n <= 4; n++) {
    const j = await cadastra(call, n);
    await call('POST', `/peladas/${p.id}/inscricao`, {}, j.token);
    await call('POST', '/dev/pagar', { pelada_id: p.id }, j.token);
    js.push(j);
  }
  await call('POST', `/peladas/${p.id}/sorteio`, {}, org.token);
  const times = (await call('GET', `/peladas/${p.id}/times`, null, org.token)).body.times;
  const porId = Object.fromEntries(js.map((j) => [j.user.id, j]));
  const [a, b] = times[0].jogadores.map((x) => porId[x.id]);
  const [c, d] = times[1].jogadores.map((x) => porId[x.id]);
  return { org, p, a, b, c, d };
}
const nota = (call, p, de, para, n) => call('PUT', `/peladas/${p.id}/avaliacoes/${para.user.id}`, { nota: n }, de.token);

test('janela, elegibilidade (mesmo time), notas e encerramento com recálculo', async () => {
  const ctx = await setup({ devPay: true });
  const { call, avanca, fim } = ctx;
  const { org, p, a, b, c, d } = await peladaSorteada(ctx);

  avanca(5.5 * H); // partida ainda não terminou
  assert.equal((await call('GET', `/peladas/${p.id}/avaliacoes`, null, a.token)).body.estado, 'AGUARDANDO');
  assert.equal((await nota(call, p, a, b, 5)).status, 409);
  assert.equal((await call('POST', `/peladas/${p.id}/encerrar`, {}, org.token)).status, 409);

  avanca(1 * H); // janela aberta
  const g = (await call('GET', `/peladas/${p.id}/avaliacoes`, null, a.token)).body;
  assert.equal(g.estado, 'ABERTA');
  assert.deepEqual(g.companheiros.map((x) => x.user_id), [b.user.id]); // só quem é do mesmo time
  assert.equal((await nota(call, p, a, c, 4)).status, 403);            // outro time
  assert.equal((await nota(call, p, a, a, 4)).status, 400);            // a si mesmo
  assert.equal((await nota(call, p, a, b, 6)).status, 400);
  assert.equal((await nota(call, p, a, b, 0)).status, 400);
  assert.equal((await nota(call, p, org, b, 3)).status, 403);          // quem não jogou
  const o = (await call('GET', `/peladas/${p.id}/avaliacoes`, null, org.token)).body;
  assert.equal(o.joguei, false); assert.deepEqual(o.companheiros, []);

  assert.equal((await nota(call, p, a, b, 3)).status, 200);
  assert.equal((await nota(call, p, a, b, 5)).status, 200);            // pode trocar a nota dentro da janela
  assert.equal((await call('GET', `/peladas/${p.id}/avaliacoes`, null, a.token)).body.companheiros[0].nota_dada, 5);
  await nota(call, p, b, a, 1); await nota(call, p, c, d, 4); await nota(call, p, d, c, 2);

  assert.equal((await call('POST', `/peladas/${p.id}/encerrar`, {}, a.token)).status, 403);
  assert.equal((await call('POST', `/peladas/${p.id}/encerrar`, {}, org.token)).status, 200);
  assert.equal((await call('POST', `/peladas/${p.id}/encerrar`, {}, org.token)).status, 409);
  assert.equal((await nota(call, p, a, b, 2)).status, 409);

  const me = async (j) => (await call('GET', '/me', null, j.token)).body;
  // 1 pelada avaliada + nota inicial neutra (3.0, peso 1): (voto + 3) / 2
  assert.deepEqual([(await me(b)).nota_media, (await me(a)).nota_media, (await me(d)).nota_media, (await me(c)).nota_media], [4, 2, 3.5, 2.5]);
  assert.equal((await me(b)).partidas, 1);
  const enc = (await call('GET', `/peladas/${p.id}/avaliacoes`, null, b.token)).body;
  assert.deepEqual(enc.minha_nota, { media: 5, votos: 1 });

  // excluir a pelada encerrada desfaz o efeito nas notas
  assert.equal((await call('DELETE', `/peladas/${p.id}?forcar=1`, null, org.token)).status, 200);
  assert.equal((await me(b)).nota_media, 3);
  fim();
});

test('passadas 24h a pelada encerra sozinha e ninguém mais avalia', async () => {
  const ctx = await setup({ devPay: true });
  const { call, avanca, fim } = ctx;
  const { p, a, b } = await peladaSorteada(ctx);
  avanca(6.5 * H);
  await nota(call, p, a, b, 4);
  avanca(24 * H);
  assert.equal((await call('GET', `/peladas/${p.id}/avaliacoes`, null, a.token)).body.estado, 'ENCERRADA');
  assert.equal((await call('GET', `/peladas/${p.id}`, null, a.token)).body.status, 'ENCERRADA');
  assert.equal((await nota(call, p, a, b, 5)).status, 409);
  const eu = (await call('GET', '/me', null, b.token)).body;
  assert.deepEqual([eu.nota_media, eu.partidas], [3.5, 1]);
  fim();
});

test('média móvel usa só as últimas 10 peladas encerradas', () => {
  const db = openDb();
  const novo = (n) => db.prepare('INSERT INTO users (email,senha_hash,nome,apelido) VALUES (?,?,?,?)').run(`u${n}@x`, 'x', 'N', 'N').lastInsertRowid;
  const alvo = novo(1), votante = novo(2);
  for (let i = 0; i < 12; i++) {
    const pid = db.prepare(`INSERT INTO peladas (organizador_id,local,data_hora,limite_sorteio,valor_centavos,tamanho_time,vagas,tipo_sorteio,status)
      VALUES (?,?,?,?,?,?,?,?,'ENCERRADA')`).run(votante, 'L', 1000 + i, 500, 0, 2, 4, 'ALEATORIO').lastInsertRowid;
    db.prepare('INSERT INTO avaliacoes (pelada_id,avaliador_id,avaliado_id,nota,criado_em) VALUES (?,?,?,?,0)').run(pid, votante, alvo, i < 2 ? 1 : 5);
  }
  recalcularRating(db, alvo);
  // as 2 mais antigas (nota 1) ficam de fora: 10 peladas nota 5 + peso inicial 1 de nota 3 => 53/11
  const nota = db.prepare('SELECT nota_media FROM users WHERE id=?').get(alvo).nota_media;
  assert.ok(Math.abs(nota - 53 / 11) < 1e-9, String(nota));
});
