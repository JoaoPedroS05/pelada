import Database from 'better-sqlite3';

export function openDb(file = ':memory:') {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      senha_hash TEXT NOT NULL,
      nome TEXT NOT NULL,
      apelido TEXT NOT NULL,
      posicao_principal TEXT NOT NULL DEFAULT 'LINHA' CHECK (posicao_principal IN ('GOLEIRO','LINHA')),
      posicoes_secundarias TEXT NOT NULL DEFAULT '[]',
      nota_media REAL NOT NULL DEFAULT 3.0,
      partidas INTEGER NOT NULL DEFAULT 0,
      excluido_em INTEGER
    );
    CREATE TABLE IF NOT EXISTS peladas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organizador_id INTEGER NOT NULL REFERENCES users(id),
      local TEXT NOT NULL,
      data_hora INTEGER NOT NULL,
      limite_sorteio INTEGER NOT NULL,
      valor_centavos INTEGER NOT NULL,
      tamanho_time INTEGER NOT NULL,
      vagas INTEGER NOT NULL,
      duracao_min INTEGER NOT NULL DEFAULT 60,
      tipo_sorteio TEXT NOT NULL CHECK (tipo_sorteio IN ('ALEATORIO','NIVEL_TECNICO')),
      status TEXT NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA','SORTEADA','ENCERRADA'))
    );
    CREATE TABLE IF NOT EXISTS times (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pelada_id INTEGER NOT NULL REFERENCES peladas(id),
      nome TEXT NOT NULL,
      media REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inscricoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pelada_id INTEGER NOT NULL REFERENCES peladas(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK (status IN ('PENDENTE_PAGAMENTO','CONFIRMADO','EXPIRADO','CANCELADO','REEMBOLSAR')),
      nivel_organizador REAL,
      time_id INTEGER REFERENCES times(id),
      pix_txid TEXT UNIQUE,
      pix_copia_cola TEXT,
      pix_expira_em INTEGER,
      UNIQUE (pelada_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS avaliacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pelada_id INTEGER NOT NULL REFERENCES peladas(id),
      avaliador_id INTEGER NOT NULL REFERENCES users(id),
      avaliado_id INTEGER NOT NULL REFERENCES users(id),
      nota INTEGER NOT NULL CHECK (nota BETWEEN 1 AND 5),
      criado_em INTEGER NOT NULL,
      UNIQUE (pelada_id, avaliador_id, avaliado_id),
      CHECK (avaliador_id != avaliado_id)
    );
    CREATE TABLE IF NOT EXISTS fila_espera (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pelada_id INTEGER NOT NULL REFERENCES peladas(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      criado_em INTEGER NOT NULL,
      UNIQUE (pelada_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS notificacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      pelada_id INTEGER,
      mensagem TEXT NOT NULL,
      criada_em INTEGER NOT NULL,
      lida INTEGER NOT NULL DEFAULT 0
    );
  `);
  const adiciona = (tabela, coluna, ddl) => {
    if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna))
      db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${ddl}`);
  };
  adiciona('inscricoes', 'origem', "TEXT NOT NULL DEFAULT 'DIRETA'");
  adiciona('times', 'gols', 'INTEGER');
  adiciona('avaliacoes', 'anulada', 'INTEGER NOT NULL DEFAULT 0');
  adiciona('peladas', 'pix_chave', 'TEXT');                // chave PIX do organizador (modo manual)
  adiciona('inscricoes', 'informou_pagamento_em', 'INTEGER'); // "Já paguei": segura a vaga até o organizador conferir
  const colsP = db.prepare('PRAGMA table_info(peladas)').all().map((c) => c.name);
  if (!colsP.includes('duracao_min')) db.exec('ALTER TABLE peladas ADD COLUMN duracao_min INTEGER NOT NULL DEFAULT 60');
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('excluido_em')) db.exec('ALTER TABLE users ADD COLUMN excluido_em INTEGER');
  return db;
}
