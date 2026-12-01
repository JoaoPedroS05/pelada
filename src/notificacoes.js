// Avisos dentro do app (não é push: aparecem no menu "Avisos").
export function notifica(db, userId, peladaId, mensagem, agora) {
  db.prepare('INSERT INTO notificacoes (user_id,pelada_id,mensagem,criada_em) VALUES (?,?,?,?)')
    .run(userId, peladaId, mensagem, agora);
}
