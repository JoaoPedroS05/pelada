import { cadastra, H } from './helpers.js';

export const iso = (ms) => new Date(ms).toISOString();

export async function criaPelada({ call, agora }, org, extra = {}) {
  return (await call('POST', '/peladas', {
    local: 'Quadra F3', data_hora: iso(agora() + 5 * H), limite_sorteio: iso(agora() + 2 * H), duracao_min: 60,
    valor_centavos: 1000, tamanho_time: 2, vagas: 4, tipo_sorteio: 'ALEATORIO', ...extra,
  }, org.token)).body;
}

export async function inscreveEPaga({ call }, p, j) {
  const r = await call('POST', `/peladas/${p.id}/inscricao`, {}, j.token);
  await call('POST', '/dev/pagar', { pelada_id: p.id }, j.token);
  return r;
}

// Cria N jogadores (j1..jN), todos pagos e sorteados; o organizador não joga.
export async function peladaSorteada(ctx, n = 4, extra = {}) {
  const { call } = ctx;
  const org = await cadastra(call, 0);
  const p = await criaPelada(ctx, org, { vagas: n, tamanho_time: n / 2, ...extra });
  const js = [];
  for (let i = 1; i <= n; i++) { const j = await cadastra(call, i); await inscreveEPaga(ctx, p, j); js.push(j); }
  await call('POST', `/peladas/${p.id}/sorteio`, {}, org.token);
  const times = (await call('GET', `/peladas/${p.id}/times`, null, org.token)).body.times;
  const porId = Object.fromEntries(js.map((j) => [j.user.id, j]));
  return { org, p, js, times, doTime: times.map((t) => t.jogadores.map((x) => porId[x.id])) };
}
