import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';

// Esquema da Fase 1 (sem excluido_em, duracao_min, avaliacoes, fila, notificacoes, origem, gols, anulada)
const LEGADO = `
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, senha_hash TEXT NOT NULL, nome TEXT NOT NULL,
    apelido TEXT NOT NULL, posicao_principal TEXT NOT NULL DEFAULT 'LINHA', posicoes_secundarias TEXT NOT NULL DEFAULT '[]',
    nota_media REAL NOT NULL DEFAULT 3.0, partidas INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE peladas (id INTEGER PRIMARY KEY AUTOINCREMENT, organizador_id INTEGER NOT NULL, local TEXT NOT NULL, data_hora INTEGER NOT NULL,
    limite_sorteio INTEGER NOT NULL, valor_centavos INTEGER NOT NULL, tamanho_time INTEGER NOT NULL, vagas INTEGER NOT NULL,
    tipo_sorteio TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ABERTA');
  CREATE TABLE times (id INTEGER PRIMARY KEY AUTOINCREMENT, pelada_id INTEGER NOT NULL, nome TEXT NOT NULL, media REAL NOT NULL);
  CREATE TABLE inscricoes (id INTEGER PRIMARY KEY AUTOINCREMENT, pelada_id INTEGER NOT NULL, user_id INTEGER NOT NULL, status TEXT NOT NULL,
    nivel_organizador REAL, time_id INTEGER, pix_txid TEXT UNIQUE, pix_copia_cola TEXT, pix_expira_em INTEGER, UNIQUE (pelada_id, user_id));
`;

test('banco da versão anterior migra sem perder dados', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pelada-'));
  const arq = join(dir, 'legado.db');
  const velho = new Database(arq);
  velho.exec(LEGADO);
  velho.prepare("INSERT INTO users (email,senha_hash,nome,apelido) VALUES ('a@a.com','x','Ana','Ana')").run();
  velho.prepare("INSERT INTO peladas (organizador_id,local,data_hora,limite_sorteio,valor_centavos,tamanho_time,vagas,tipo_sorteio) VALUES (1,'Quadra',2,1,0,5,10,'ALEATORIO')").run();
  velho.prepare("INSERT INTO times (pelada_id,nome,media) VALUES (1,'Time A',3)").run();
  velho.prepare("INSERT INTO inscricoes (pelada_id,user_id,status) VALUES (1,1,'CONFIRMADO')").run();
  velho.close();

  const db = openDb(arq);
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  assert.ok(cols('users').includes('excluido_em'));
  assert.ok(cols('peladas').includes('duracao_min'));
  assert.ok(cols('inscricoes').includes('origem'));
  assert.ok(cols('times').includes('gols'));
  for (const t of ['avaliacoes', 'fila_espera', 'notificacoes']) assert.ok(cols(t).length > 0, t);
  assert.ok(cols('avaliacoes').includes('anulada'));
  assert.equal(db.prepare('SELECT duracao_min FROM peladas').get().duracao_min, 60);
  assert.equal(db.prepare('SELECT origem FROM inscricoes').get().origem, 'DIRETA');
  assert.equal(db.prepare('SELECT gols FROM times').get().gols, null);
  assert.equal(db.prepare('SELECT apelido FROM users').get().apelido, 'Ana');
  db.close();
  openDb(arq).close(); // abrir de novo (migração idempotente) não pode falhar
  rmSync(dir, { recursive: true, force: true });
});
