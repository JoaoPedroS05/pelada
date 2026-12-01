import { openDb } from './db.js';
import { criaGatewayPix } from './pix.js';
import { createApp } from './app.js';
import { sortearVencidas } from './services.js';
import { encerrarVencidas } from './avaliacao.js';
import { processarFilas } from './fila.js';

const db = openDb(process.env.DB_FILE || 'pelada.db');
const pix = criaGatewayPix();
const secret = process.env.AUTH_SECRET || 'dev-secret';
const app = createApp({
  db, pix, secret, devPay: (process.env.PIX_PROVIDER || 'manual') === 'mock',
  webhookSecret: process.env.PIX_WEBHOOK_SECRET || 'dev-webhook',
});

// A cada 30s: chama a fila quando abre vaga, sorteia peladas vencidas e encerra avaliações
setInterval(async () => {
  try { const n = await processarFilas(db, pix, Date.now()); if (n) console.log('[fila] promovidos:', n); }
  catch (e) { console.error('[fila]', e.message); }
  for (const r of sortearVencidas(db, Date.now())) console.log('[sorteio-auto]', r);
  for (const id of encerrarVencidas(db, Date.now())) console.log('[avaliacao-encerrada]', id);
}, 30_000);

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Pelada API em http://localhost:${port}`));
