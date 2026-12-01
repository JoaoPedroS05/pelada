// Frontend da Fase 1 — JS puro, sem build. Todo texto entra via textContent (sem innerHTML).
import { quandoBR, horaBR, dataBR, mascaraData, mascaraHora, paraISO } from './datas.js';

const app = document.getElementById('app');
const state = { me: null, dev: false, pixManual: false, timer: null };

const token = () => localStorage.getItem('token');
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === false || kid == null) continue; // `cond && elemento` não pode virar o texto "false"
    el.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return el;
};
const dinheiro = (c) => (c === 0 ? 'Grátis' : `R$ ${(c / 100).toFixed(2).replace('.', ',')}`);
const quando = quandoBR;
const hora = horaBR;

async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token() && { authorization: `Bearer ${token()}` }) },
    body: body && JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && token()) sair();
    throw Object.assign(new Error(j.erro || 'Algo deu errado. Tente novamente.'), { status: r.status, dados: j });
  }
  return j;
}

function sair() {
  localStorage.removeItem('token'); state.me = null; location.hash = '#/entrar'; route();
}

function linkAvisos(atual) {
  const badge = h('span', { class: 'badge', hidden: true });
  const a = h('a', { href: '#/avisos', 'aria-current': atual.startsWith('#/avisos') ? 'page' : null }, 'Avisos', badge);
  if (!atual.startsWith('#/avisos')) api('GET', '/notificacoes').then(({ nao_lidas: n }) => {
    badge.hidden = !n; badge.textContent = n; a.setAttribute('aria-label', n ? `Avisos, ${n} ${n === 1 ? 'novo' : 'novos'}` : 'Avisos');
  }).catch(() => {});
  return a;
}

function mostra(titulo, ...conteudo) {
  clearInterval(state.timer);
  document.title = `${titulo} · Pelada`;
  const atual = location.hash;
  const link = (href, txt) => h('a', { href, 'aria-current': atual.startsWith(href) ? 'page' : null }, txt);
  const topo = h('div', { class: 'topo' }, h('div', { class: 'topo-in' },
    h('a', { class: 'marca', href: '#/peladas' }, 'Pelada'),
    state.me && h('nav', { class: 'menu', 'aria-label': 'Principal' },
      link('#/peladas', 'Peladas'), link('#/nova', 'Nova pelada'), link('#/perfil', 'Meu perfil'), linkAvisos(atual),
      h('button', { type: 'button', onclick: sair }, 'Sair'))));
  const main = h('main', { tabindex: '-1' }, h('h1', {}, titulo), ...conteudo);
  app.replaceChildren(topo, main);
  main.focus({ preventScroll: true });
  return main;
}
const erro = (msg) => h('div', { class: 'aviso erro', role: 'alert' }, msg);
const ok = (msg) => h('div', { class: 'aviso ok', role: 'status' }, msg);

// Envia um formulário mostrando erro acima dos campos
function formulario(campos, rotuloBotao, enviar) {
  const aviso = h('div');
  const btn = h('button', { type: 'submit' }, rotuloBotao);
  const form = h('form', {
    novalidate: false,
    onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true; aviso.replaceChildren();
      try { const fd = new FormData(form); await enviar(Object.fromEntries(fd), fd); }
      catch (err) { aviso.replaceChildren(erro(err.message)); btn.disabled = false; }
    },
  }, aviso, ...campos, btn);
  return form;
}
const campo = (rotulo, nome, attrs = {}) => h('label', {}, rotulo, h('input', { name: nome, ...attrs }));

// ---------- Telas ----------
function telaEntrar(cadastro = false) {
  const main = mostra(cadastro ? 'Criar conta' : 'Entrar',
    h('p', { class: 'sub' }, cadastro ? 'Cadastre-se para entrar nas peladas.' : 'Acesse para ver e entrar nas peladas.'));
  const campos = [
    ...(cadastro ? [
      campo('Nome completo', 'nome', { required: true, autocomplete: 'name' }),
      campo('Apelido', 'apelido', { required: true }),
      h('label', {}, 'Posição principal',
        h('select', { name: 'posicao_principal' }, h('option', { value: 'LINHA' }, 'Linha'), h('option', { value: 'GOLEIRO' }, 'Goleiro'))),
    ] : []),
    campo('E-mail', 'email', { type: 'email', required: true, autocomplete: 'email' }),
    campo('Senha', 'senha', { type: 'password', required: true, minlength: 6, autocomplete: cadastro ? 'new-password' : 'current-password' }),
  ];
  main.append(
    formulario(campos, cadastro ? 'Criar conta' : 'Entrar', async (d) => {
      const r = await api('POST', cadastro ? '/auth/register' : '/auth/login', d);
      localStorage.setItem('token', r.token); state.me = r.user; location.hash = '#/peladas'; route();
    }),
    h('p', { class: 'sub', style: 'margin-top:18px' }, cadastro ? 'Já tem conta? ' : 'Ainda não tem conta? ',
      h('a', { href: cadastro ? '#/entrar' : '#/cadastro' }, cadastro ? 'Entrar' : 'Criar conta')));
}

async function telaLista() {
  const main = mostra('Peladas', h('p', { class: 'sub' }, 'Escolha uma pelada para ver os detalhes e garantir sua vaga.'));
  try {
    const lista = await api('GET', '/peladas');
    if (!lista.length) return main.append(h('p', { class: 'vazio' }, 'Nenhuma pelada marcada ainda. Crie a primeira em “Nova pelada”.'));
    for (const p of lista) main.append(h('a', { class: 'cartao', href: `#/pelada/${p.id}` },
      h('div', { class: 'linha1' }, h('strong', {}, p.local),
        h('span', { class: p.status === 'ABERTA' ? 'etq' : 'etq pend' }, { ABERTA: 'Aberta', SORTEADA: 'Times sorteados', ENCERRADA: 'Encerrada' }[p.status])),
      h('div', { class: 'meta' }, quando(p.data_hora)),
      h('div', { class: 'meta' }, `${dinheiro(p.valor_centavos)} · ${p.vagas_restantes} de ${p.vagas} vagas livres`)));
  } catch (e) { main.append(erro(e.message)); }
}

const valorBR = (c) => (c / 100).toFixed(2).replace('.', ',');

// Data (dd/mm/aaaa) e hora (hh:mm) em campos separados, sempre no horário de Brasília
function campoDataHora(legenda, nome, ms) {
  const ent = (rotulo, sufixo, attrs, mascara, valor) => h('label', {}, rotulo,
    h('input', { name: `${nome}_${sufixo}`, required: true, autocomplete: 'off', inputmode: 'numeric', value: valor ?? '', ...attrs,
      oninput: (e) => { e.target.value = mascara(e.target.value); } }));
  return h('fieldset', { class: 'grupo' }, h('legend', {}, legenda),
    h('div', { class: 'dupla' },
      ent('Data', 'data', { placeholder: 'dd/mm/aaaa', maxlength: 10, pattern: '\\d{2}/\\d{2}/\\d{4}', title: 'Use dd/mm/aaaa' }, mascaraData, ms && dataBR(ms)),
      ent('Hora', 'hora', { placeholder: 'hh:mm', maxlength: 5, pattern: '\\d{2}:\\d{2}', title: 'Use hh:mm (24 horas)' }, mascaraHora, ms && horaBR(ms))));
}

const lembrado = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };

function formPelada(p, rotulo, enviar) {
  const tipo = (v, txt) => h('option', { value: v, selected: p?.tipo_sorteio === v }, txt);
  return formulario([
    campo('Local', 'local', { required: true, value: p?.local ?? '' }),
    campoDataHora('Dia e hora do jogo (horário de Brasília)', 'jogo', p?.data_hora),
    campoDataHora('Prazo para pagar e sortear (horário de Brasília)', 'limite', p?.limite_sorteio),
    h('div', { class: 'dupla' },
      campo('Valor por jogador (R$)', 'valor', { inputmode: 'decimal', required: true, placeholder: '20,00', value: p ? valorBR(p.valor_centavos) : '' }),
      campo('Jogadores por time', 'tamanho_time', { type: 'number', min: 2, required: true, value: p?.tamanho_time ?? 5 })),
    h('div', { class: 'dupla' },
      campo('Total de vagas', 'vagas', { type: 'number', min: 1, value: p?.vagas ?? '', placeholder: 'Padrão: dois times cheios' }),
      campo('Duração do jogo (min)', 'duracao_min', { type: 'number', min: 15, max: 360, required: true, value: p?.duracao_min ?? 60 })),
    state.pixManual && campo('Sua chave PIX (para receber dos jogadores)', 'pix_chave', {
      value: p?.pix_chave ?? lembrado('pix_chave'), placeholder: 'CPF, e-mail, +5581999998888 ou chave aleatória', autocomplete: 'off',
    }),
    state.pixManual && h('p', { class: 'meta' }, 'O app gera o QR Code com o valor certo. Você confere o PIX no seu banco e confirma cada pagamento aqui. Deixe em branco só se a pelada for grátis.'),
    h('label', {}, 'Tipo de sorteio', h('select', { name: 'tipo_sorteio' },
      tipo('NIVEL_TECNICO', 'Equilibrado por nível'), tipo('ALEATORIO', 'Aleatório'))),
  ], rotulo, async (d) => {
    const valor = Math.round(parseFloat(String(d.valor).replace(',', '.')) * 100);
    if (Number.isNaN(valor) || valor < 0) throw new Error('Informe um valor válido, como 20,00.');
    const tamanho = Number(d.tamanho_time);
    await enviar({
      local: d.local, data_hora: paraISO(d.jogo_data, d.jogo_hora), limite_sorteio: paraISO(d.limite_data, d.limite_hora),
      valor_centavos: valor, tamanho_time: tamanho, vagas: d.vagas ? Number(d.vagas) : tamanho * 2, tipo_sorteio: d.tipo_sorteio,
      duracao_min: Number(d.duracao_min),
      ...(state.pixManual && { pix_chave: String(d.pix_chave || '').trim() }),
    });
    if (d.pix_chave) { try { localStorage.setItem('pix_chave', String(d.pix_chave).trim()); } catch {} }
  });
}

function telaNova() {
  const main = mostra('Nova pelada', h('p', { class: 'sub' }, 'O sorteio roda sozinho no horário limite.'));
  main.append(formPelada(null, 'Criar pelada', async (dados) => {
    const p = await api('POST', '/peladas', dados);
    location.hash = `#/pelada/${p.id}`;
  }));
}

async function telaEditar(id) {
  const main = mostra('Editar pelada');
  try {
    const p = await api('GET', `/peladas/${id}`);
    if (!p.sou_organizador || p.status !== 'ABERTA') return main.append(erro('Só o organizador pode editar, e apenas antes do sorteio.'));
    main.append(
      h('p', { class: 'sub' }, p.inscritos.length ? 'Já há inscritos: o valor fica travado e o total de vagas não pode ficar abaixo do número de inscritos.' : 'Você pode ajustar tudo enquanto ninguém se inscreveu.'),
      formPelada(p, 'Salvar alterações', async (dados) => {
        await api('PATCH', `/peladas/${id}`, dados);
        location.hash = `#/pelada/${id}`;
      }),
      h('p', { style: 'margin-top:16px' }, h('a', { href: `#/pelada/${id}` }, 'Cancelar e voltar')));
  } catch (e) { main.append(erro(e.message)); }
}

async function excluirPelada(p) {
  if (!confirm('Excluir esta pelada? Essa ação não pode ser desfeita.')) return 'cancelado';
  try { await api('DELETE', `/peladas/${p.id}`); }
  catch (e) {
    if (e.status !== 409 || !e.dados?.pagamentos_confirmados) throw e;
    if (!confirm(`${e.message}\n\nExcluir mesmo assim?`)) return 'cancelado';
    await api('DELETE', `/peladas/${p.id}?forcar=1`);
  }
  location.hash = '#/peladas';
  return 'saiu';
}

// ---------- Perfil ----------
const SECUNDARIAS = [['ZAGA', 'Zaga'], ['MEIO', 'Meio-campo'], ['ATAQUE', 'Ataque']];

function telaPerfil() {
  const me = state.me;
  const main = mostra('Meu perfil', h('p', { class: 'sub' }, me.email));
  const msg = h('div', { role: 'status' });
  const pos = (v, t) => h('option', { value: v, selected: me.posicao_principal === v }, t);

  main.append(msg, formulario([
    campo('Nome completo', 'nome', { required: true, value: me.nome, autocomplete: 'name' }),
    campo('Apelido', 'apelido', { required: true, value: me.apelido }),
    h('label', {}, 'Posição principal', h('select', { name: 'posicao_principal' }, pos('LINHA', 'Linha'), pos('GOLEIRO', 'Goleiro'))),
    h('fieldset', { class: 'grupo' }, h('legend', {}, 'Outras posições que você joga'),
      SECUNDARIAS.map(([v, t]) => h('label', { class: 'chk' },
        h('input', { type: 'checkbox', name: 'sec', value: v, checked: me.posicoes_secundarias.includes(v) }), t))),
  ], 'Salvar dados', async (d, fd) => {
    state.me = await api('PATCH', '/me', {
      nome: d.nome, apelido: d.apelido, posicao_principal: d.posicao_principal, posicoes_secundarias: fd.getAll('sec'),
    });
    msg.replaceChildren(ok('Dados salvos.'));
    window.scrollTo({ top: 0 });
  }));

  const hist = h('div'); main.append(h('h2', {}, 'Meu histórico'), hist);
  api('GET', '/me/estatisticas').then((e) => estatisticas(hist, e)).catch((e) => hist.append(erro(e.message)));

  main.append(h('h2', {}, 'Trocar senha'), formulario([
    campo('Senha atual', 'senha_atual', { type: 'password', required: true, autocomplete: 'current-password' }),
    campo('Nova senha (mínimo 6 caracteres)', 'nova_senha', { type: 'password', required: true, minlength: 6, autocomplete: 'new-password' }),
  ], 'Trocar senha', async (d) => {
    await api('PATCH', '/me/senha', d);
    msg.replaceChildren(ok('Senha alterada.'));
    document.querySelectorAll('input[type=password]').forEach((i) => { i.value = ''; });
    window.scrollTo({ top: 0 });
  }));

  main.append(h('h2', {}, 'Excluir conta'),
    h('p', { class: 'meta' }, 'Seus dados pessoais são apagados e você não consegue mais entrar. O nome some das peladas antigas, mas os times continuam registrados. Não é possível excluir se você organiza peladas abertas ou tem vaga paga em uma pelada ainda aberta.'),
    h('div', { class: 'perigo' }, formulario([
      campo('Confirme com sua senha', 'senha', { type: 'password', required: true, autocomplete: 'current-password' }),
    ], 'Excluir minha conta', async (d) => {
      if (!confirm('Excluir sua conta de forma definitiva?')) return;
      await api('DELETE', '/me', { senha: d.senha });
      sair();
    })));
}

async function telaPelada(id) {
  const main = mostra('Pelada');
  const corpo = h('div'); main.append(corpo);
  const recarrega = async () => {
    try {
      const p = await api('GET', `/peladas/${id}`);
      const novo = h('div', {}, await detalhe(p, recarrega));
      corpo.replaceChildren(novo);
      main.querySelector('h1').textContent = p.local;
      clearInterval(state.timer);
      if (p.minha_inscricao?.status === 'PENDENTE_PAGAMENTO' || (p.status === 'ABERTA' && !p.sou_organizador))
        state.timer = setInterval(() => { if (document.activeElement?.tagName !== 'INPUT') recarrega(); }, 5000);
    } catch (e) { corpo.replaceChildren(erro(e.message)); }
  };
  recarrega();
}

async function detalhe(p, recarrega) {
  const f = h('div');
  const acao = (rotulo, fn, cls = '') => {
    const b = h('button', { type: 'button', class: cls, onclick: async () => {
      b.disabled = true;
      try { if (await fn() !== 'saiu') await recarrega(); } catch (e) { f.prepend(erro(e.message)); b.disabled = false; }
    } }, rotulo);
    return b;
  };

  f.append(
    h('p', { class: 'sub' }, `${quando(p.data_hora)} · ${dinheiro(p.valor_centavos)} · ${p.tipo_sorteio === 'NIVEL_TECNICO' ? 'times equilibrados por nível' : 'sorteio aleatório'}`),
    h('p', { class: 'meta' }, `Pagamento e sorteio até ${quando(p.limite_sorteio)}. Duração: ${p.duracao_min} min. ${p.vagas_restantes} de ${p.vagas} vagas livres.`));

  // --- Minha vaga ---
  const m = p.minha_inscricao;
  f.append(h('h2', {}, 'Sua vaga'));
  const aberta = p.status === 'ABERTA' && Date.now() < p.limite_sorteio;
  const cancelar = () => acao('Cancelar minha vaga', async () => {
    const pago = m.status === 'CONFIRMADO' && p.valor_centavos > 0;
    if (!confirm(pago ? 'Sua vaga já foi paga. Se cancelar, o organizador precisa devolver o valor e você não poderá voltar a esta pelada. Cancelar mesmo assim?' : 'Cancelar sua vaga?')) return 'cancelado';
    await api('DELETE', `/peladas/${p.id}/inscricao`);
  }, 'perigo');
  if (m?.status === 'CONFIRMADO') f.append(ok('Pagamento confirmado. Você está na pelada!'), aberta && h('div', { class: 'acoes' }, cancelar()));
  else if (m?.status === 'REEMBOLSAR') f.append(erro('Seu pagamento será reembolsado pelo organizador (cancelamento ou pagamento fora do prazo). Você não pode se inscrever de novo nesta pelada.'));
  else if (m?.status === 'PENDENTE_PAGAMENTO') {
    const codigo = h('textarea', { readonly: true, rows: 3, 'aria-label': 'Código PIX copia e cola' }, m.pix_copia_cola);
    if (m.origem === 'FILA') f.append(ok('Abriu uma vaga e você foi chamado da fila de espera!'));
    const avisou = Boolean(m.informou_pagamento_em);
    f.append(h('div', { class: 'pix' },
      h('span', { class: 'valor' }, dinheiro(p.valor_centavos)),
      state.pixManual && m.pix_qr && h('img', { class: 'qr', src: m.pix_qr, alt: 'QR Code PIX para pagar a pelada', width: 220, height: 220 }),
      avisou
        ? h('p', {}, 'Você avisou que pagou. Sua vaga está reservada até o organizador conferir o PIX e confirmar.')
        : h('p', {}, state.pixManual
            ? `Escaneie o QR Code ou use o copia e cola. Depois de pagar, toque em "Já paguei". Sem isso a vaga volta para a lista às ${hora(m.pix_expira_em)}.`
            : `Pague com PIX até ${hora(m.pix_expira_em)} para garantir a vaga. Depois disso ela volta para a lista.`),
      codigo,
      h('div', { class: 'acoes' },
        h('button', { type: 'button', onclick: async (e) => { await navigator.clipboard?.writeText(m.pix_copia_cola); e.target.textContent = 'Código copiado'; } }, 'Copiar código'),
        state.pixManual && !avisou && acao('Já paguei', () => api('POST', `/peladas/${p.id}/inscricao/informar-pagamento`, {})),
        state.dev && acao('Simular pagamento (teste)', () => api('POST', '/dev/pagar', { pelada_id: p.id }), 'sec'),
        aberta && cancelar())));
  } else if (p.status === 'ABERTA' && Date.now() < p.limite_sorteio) {
    if (m?.status === 'EXPIRADO') f.append(erro('Seu PIX anterior expirou. Gere um novo para tentar de novo.'));
    if (p.minha_posicao_fila) f.append(
      h('p', {}, `Você está na fila de espera, na posição ${p.minha_posicao_fila} de ${p.fila_tamanho}. Se abrir uma vaga, você é chamado automaticamente e tem 15 minutos para pagar o PIX.`),
      h('div', { class: 'acoes' }, acao('Sair da fila', () => api('DELETE', `/peladas/${p.id}/fila`), 'sec')));
    else if (p.vagas_restantes > 0)
      f.append(acao(`Entrar e pagar ${dinheiro(p.valor_centavos)}`, () => api('POST', `/peladas/${p.id}/inscricao`, {})));
    else f.append(
      h('p', {}, `Todas as vagas estão ocupadas${p.fila_tamanho ? `, e ${p.fila_tamanho} ${p.fila_tamanho === 1 ? 'pessoa espera' : 'pessoas esperam'} na fila` : ''}. Quando alguém desistir ou não pagar o PIX, a vaga vai para o primeiro da fila.`),
      h('div', { class: 'acoes' }, acao('Entrar na fila de espera', () => api('POST', `/peladas/${p.id}/fila`, {}))));
  } else f.append(h('p', { class: 'meta' }, 'As inscrições desta pelada estão encerradas.'));

  // --- Inscritos ---
  f.append(h('h2', {}, `Inscritos (${p.inscritos.length})`));
  if (!p.inscritos.length) f.append(h('p', { class: 'vazio' }, 'Ninguém entrou ainda.'));
  else f.append(h('ul', { class: 'lista' }, p.inscritos.map((i) => h('li', {},
    h('span', {}, h('a', { href: `#/jogador/${i.user_id}` }, i.apelido), ' ', i.posicao === 'GOLEIRO' ? h('span', { class: 'gk' }, 'goleiro') : ''),
    h('span', { class: i.status === 'CONFIRMADO' ? 'etq' : 'etq pend' }, i.status === 'CONFIRMADO' ? 'Pago' : (i.informou_pagamento ? 'Avisou que pagou' : 'Aguardando PIX')),
    p.sou_organizador && p.status === 'ABERTA' && p.tipo_sorteio === 'NIVEL_TECNICO' && nivelEditor(p, i)))));

  // --- Organizador ---
  if (p.sou_organizador) {
    f.append(h('h2', {}, 'Organização'));
    if (p.status === 'ABERTA') f.append(
      h('p', { class: 'meta' }, 'O sorteio acontece sozinho no horário limite. Só entram jogadores com pagamento confirmado.'),
      h('div', { class: 'acoes' },
        h('a', { class: 'btn sec', href: `#/pelada/${p.id}/editar` }, 'Editar pelada'),
        acao('Sortear times agora', async () => {
          if (!confirm('Sortear agora? Pagamentos pendentes serão cancelados.')) return 'cancelado';
          await api('POST', `/peladas/${p.id}/sorteio`, {});
        })));
    const conferir = p.status === 'ABERTA' ? p.inscritos.filter((i) => i.status === 'PENDENTE_PAGAMENTO' && i.informou_pagamento) : [];
    if (state.pixManual && conferir.length) f.append(h('h3', {}, `Pagamentos a conferir (${conferir.length})`),
      h('p', { class: 'meta' }, `Veja no seu banco se chegou ${dinheiro(p.valor_centavos)} de cada um. Se não chegou, recuse para liberar a vaga.`),
      h('ul', { class: 'lista' }, conferir.map((i) => h('li', {}, h('span', {}, i.apelido),
        h('span', { class: 'acoes' },
          acao('Confirmar', () => api('POST', `/peladas/${p.id}/pagamentos/${i.user_id}/confirmar`, {})),
          acao('Recusar', () => api('POST', `/peladas/${p.id}/pagamentos/${i.user_id}/recusar`, {}), 'perigo'))))));
    if (p.fila?.length) f.append(h('h3', {}, `Fila de espera (${p.fila.length})`),
      h('ol', { class: 'lista-ord' }, p.fila.map((x) => h('li', {}, x.apelido))));
    if (p.reembolsos?.length) f.append(h('h3', {}, 'Reembolsos pendentes'),
      h('p', { class: 'meta' }, 'Devolva o valor pelo seu app de pagamento e depois marque como concluído. A pessoa é avisada.'),
      h('ul', { class: 'lista' }, p.reembolsos.map((r) => h('li', {}, h('span', {}, r.apelido),
        acao('Marcar como reembolsado', () => api('POST', `/peladas/${p.id}/reembolsos/${r.user_id}/concluir`, {}), 'sec')))));
    f.append(h('div', { class: 'acoes' }, acao('Excluir pelada', () => excluirPelada(p), 'perigo')));
  }

  // --- Times ---
  if (p.status !== 'ABERTA') {
    const { times, texto_whatsapp } = await api('GET', `/peladas/${p.id}/times`);
    f.append(h('h2', {}, 'Times'),
      h('div', { class: 'times' }, times.map((t) => h('section', { class: 'time', 'aria-label': t.nome },
        h('header', {}, h('strong', {}, t.nome), t.gols != null ? h('span', { class: 'gols', 'aria-label': `${t.gols} gols` }, String(t.gols)) : h('span', {}, `nível ${t.media.toFixed(1).replace('.', ',')}`)),
        h('ul', {}, t.jogadores.map((j) => h('li', {}, h('a', { href: `#/jogador/${j.id}` }, j.apelido), j.posicao === 'GOLEIRO' ? h('span', { class: 'gk' }, 'goleiro') : '')))))),
      h('div', { class: 'acoes' }, h('button', { type: 'button', onclick: async (e) => {
        await navigator.clipboard?.writeText(texto_whatsapp); e.target.textContent = 'Texto copiado';
      } }, 'Copiar para o WhatsApp')));
  }
  if (p.status !== 'ABERTA' && p.sou_organizador && Date.now() >= p.data_hora + p.duracao_min * 60_000) {
    const { times } = await api('GET', `/peladas/${p.id}/times`);
    const aviso = h('div', { role: 'status' });
    f.append(h('h2', {}, 'Resultado do jogo'), h('p', { class: 'meta' }, 'O placar alimenta o histórico de vitórias dos jogadores. Você pode corrigir depois.'), aviso,
      formulario(times.map((t) => campo(`Gols do ${t.nome}`, `gols_${t.id}`, { type: 'number', min: 0, max: 99, required: true, value: t.gols ?? '', inputmode: 'numeric' })),
        'Salvar placar', async (d) => {
          await api('PUT', `/peladas/${p.id}/resultado`, { placares: times.map((t) => ({ time_id: t.id, gols: Number(d[`gols_${t.id}`]) })) });
          aviso.replaceChildren(ok('Placar salvo.'));
        }));
  }
  await secaoAvaliacao(p, f, acao);
  return f;
}

async function secaoAvaliacao(p, f, acao) {
  if (p.status === 'ABERTA') return;
  const a = await api('GET', `/peladas/${p.id}/avaliacoes`);
  f.append(h('h2', {}, 'Avaliação pós-jogo'));
  if (a.estado === 'AGUARDANDO')
    f.append(h('p', { class: 'meta' }, `A avaliação abre em ${quando(a.abre_em)}, quando a partida termina, e fica aberta por 24 horas.`));
  else if (a.estado === 'ENCERRADA') {
    f.append(h('p', { class: 'meta' }, 'As avaliações desta pelada foram encerradas.'));
    if (a.minha_nota?.votos) f.append(ok(`Sua nota nesta pelada: ${a.minha_nota.media.toFixed(1).replace('.', ',')} (${a.minha_nota.votos} ${a.minha_nota.votos === 1 ? 'avaliação' : 'avaliações'}).`));
  } else if (!a.joguei)
    f.append(h('p', { class: 'meta' }, 'Só quem jogou esta pelada pode avaliar.'));
  else if (a.estado === 'ABERTA') {
    f.append(h('p', { class: 'meta' }, `Dê de 1 a 5 estrelas para quem jogou no seu time, até ${quando(a.fecha_em)}. Suas notas são anônimas e você pode mudá-las até o prazo.`));
    if (!a.companheiros.length) f.append(h('p', { class: 'vazio' }, 'Você não tem companheiros de time para avaliar.'));
    else {
      const aviso = h('p', { class: 'meta', role: 'status' });
      f.append(aviso, h('ul', { class: 'lista' }, a.companheiros.map((c) => linhaAvaliacao(p, c, aviso))));
    }
  }
  if (p.sou_organizador && a.estado !== 'AGUARDANDO') await secaoModeracao(p, f, acao);
  if (p.sou_organizador && a.estado === 'ABERTA')
    f.append(h('div', { class: 'acoes' }, acao('Encerrar avaliações agora', async () => {
      if (!confirm('Encerrar agora? As notas serão contabilizadas e ninguém poderá mais avaliar.')) return 'cancelado';
      await api('POST', `/peladas/${p.id}/encerrar`, {});
    }, 'sec')));
}

function linhaAvaliacao(p, c, aviso) {
  let atual = c.nota_dada ?? 0;
  const grupo = h('span', { class: 'estrelas', role: 'radiogroup', 'aria-label': `Nota para ${c.apelido}` });
  const pinta = () => grupo.querySelectorAll('button').forEach((b, i) => {
    b.textContent = i < atual ? '★' : '☆';
    b.setAttribute('aria-checked', String(i + 1 === atual));
    b.classList.toggle('on', i < atual);
  });
  for (let n = 1; n <= 5; n++) grupo.append(h('button', {
    type: 'button', role: 'radio', class: 'estrela', 'aria-checked': 'false', 'aria-label': `${n} ${n === 1 ? 'estrela' : 'estrelas'}`,
    onclick: async () => {
      try { await api('PUT', `/peladas/${p.id}/avaliacoes/${c.user_id}`, { nota: n }); atual = n; pinta(); aviso.textContent = `Nota de ${c.apelido} salva: ${n}.`; }
      catch (e) { aviso.textContent = e.message; }
    },
  }, '☆'));
  pinta();
  return h('li', {}, h('span', {}, c.apelido, ' ', c.posicao === 'GOLEIRO' ? h('span', { class: 'gk' }, 'goleiro') : ''), grupo);
}

function nivelEditor(p, i) {
  const campoNivel = h('input', { type: 'number', min: 1, max: 5, step: 0.5, value: i.nivel_organizador ?? '', placeholder: String(i.nota_media), 'aria-label': `Nível de ${i.apelido} (1 a 5)` });
  const b = h('button', { type: 'button', class: 'sec', style: 'padding:6px 12px;font-size:16px', onclick: async () => {
    b.disabled = true;
    try { await api('PATCH', `/peladas/${p.id}/jogadores/${i.user_id}/nivel`, { nivel: Number(campoNivel.value) }); b.textContent = 'Salvo'; }
    catch (e) { alert(e.message); }
    b.disabled = false;
  } }, 'Salvar nível');
  return h('span', { style: 'display:flex;gap:6px' }, campoNivel, b);
}


const MOTIVOS = {
  TODAS_NOTA_MINIMA: 'Deu nota 1 para todos os companheiros.',
  FORA_DO_CONSENSO: 'Notas muito diferentes das dos outros colegas de time.',
};

async function secaoModeracao(p, f, acao) {
  const { suspeitos } = await api('GET', `/peladas/${p.id}/moderacao`);
  if (!suspeitos.length) return;
  f.append(h('h2', {}, 'Avaliações suspeitas'),
    h('p', { class: 'meta' }, 'Só você vê quem deu cada nota. Ao desconsiderar, essas notas saem do cálculo do nível de todos, a pessoa é avisada e não pode votar de novo nesta pelada. Você pode restaurar depois.'),
    h('ul', { class: 'lista' }, suspeitos.map((s) => h('li', { class: 'susp' },
      h('div', {}, h('strong', {}, s.apelido), ' ', s.anulada ? h('span', { class: 'etq erro' }, 'Desconsiderada') : '',
        ...s.motivos.map((m) => h('p', { class: 'meta' }, MOTIVOS[m] ?? m)),
        h('p', { class: 'meta' }, 'Notas: ' + s.votos.map((v) => `${v.nota} para ${v.apelido}`).join(', '))),
      acao(s.anulada ? 'Restaurar avaliações' : 'Desconsiderar avaliações', async () => {
        if (!s.anulada && !confirm(`Desconsiderar todas as avaliações de ${s.apelido} nesta pelada?`)) return 'cancelado';
        await api('PUT', `/peladas/${p.id}/moderacao/${s.avaliador_id}`, { anulada: !s.anulada });
      }, s.anulada ? 'sec' : 'perigo')))));
}

// ---------- Estatísticas, histórico e avisos ----------
const RESULTADO = { V: ['Vitória', 'etq'], E: ['Empate', 'etq pend'], D: ['Derrota', 'etq erro'] };
const nota1 = (n) => n.toFixed(1).replace('.', ',');

function estatisticas(el, e) {
  const bloco = (rotulo, valor) => h('div', { class: 'stat' }, h('strong', {}, valor), h('span', {}, rotulo));
  el.replaceChildren(
    h('div', { class: 'stats' },
      bloco('Peladas', String(e.partidas)), bloco('Vitórias', String(e.vitorias)), bloco('Empates', String(e.empates)),
      bloco('Derrotas', String(e.derrotas)), bloco('Aproveitamento', e.aproveitamento == null ? '–' : `${e.aproveitamento}%`),
      bloco('Nota', nota1(e.nota_media))),
    h('p', { class: 'meta' }, e.com_resultado < e.partidas
      ? `O aproveitamento conta só as ${e.com_resultado} ${e.com_resultado === 1 ? 'pelada com placar registrado' : 'peladas com placar registrado'} (vitória 3 pontos, empate 1). A nota usa as últimas 10 peladas e começa em 3,0.`
      : 'Vitória vale 3 pontos e empate 1. A nota usa as últimas 10 peladas e começa em 3,0.'),
    e.historico.length
      ? h('ul', { class: 'lista' }, e.historico.map((x) => h('li', {},
        h('span', {}, h('a', { href: `#/pelada/${x.pelada_id}` }, x.local), h('span', { class: 'meta' }, ` · ${dataBR(x.data_hora)} · ${x.time}${x.gols_time != null ? ` · ${x.gols_time} gols` : ''}`)),
        h('span', {}, x.resultado ? h('span', { class: RESULTADO[x.resultado][1] }, RESULTADO[x.resultado][0]) : '', ' ',
          x.nota != null ? h('span', { class: 'meta' }, `nota ${nota1(x.nota)}`) : ''))))
      : h('p', { class: 'vazio' }, 'Ainda não há peladas encerradas no histórico.'));
}

async function telaJogador(id) {
  const main = mostra('Jogador');
  try {
    const e = await api('GET', `/jogadores/${id}/estatisticas`);
    main.querySelector('h1').textContent = e.jogador.apelido;
    const box = h('div'); main.append(h('p', { class: 'sub' }, e.jogador.posicao === 'GOLEIRO' ? 'Goleiro' : 'Linha'), box);
    estatisticas(box, e);
  } catch (err) { main.append(erro(err.message)); }
}

async function telaAvisos() {
  const main = mostra('Avisos');
  try {
    const { itens } = await api('GET', '/notificacoes');
    if (!itens.length) main.append(h('p', { class: 'vazio' }, 'Nenhum aviso por enquanto. Você será avisado quando abrir uma vaga na fila, quando os times forem sorteados e sobre reembolsos.'));
    else main.append(h('ul', { class: 'lista avisos' }, itens.map((n) => h('li', { class: n.lida ? '' : 'nova' },
      h('span', {}, n.pelada_id ? h('a', { href: `#/pelada/${n.pelada_id}` }, n.mensagem) : n.mensagem),
      h('span', { class: 'meta' }, quando(n.criada_em))))));
    if (itens.some((n) => !n.lida)) await api('POST', '/notificacoes/lidas', {});
  } catch (e) { main.append(erro(e.message)); }
}

// ---------- Roteamento ----------
function route() {
  const [, rota, arg, sub] = location.hash.split('/');
  if (!state.me) return rota === 'cadastro' ? telaEntrar(true) : telaEntrar(false);
  if (rota === 'nova') return telaNova();
  if (rota === 'perfil') return telaPerfil();
  if (rota === 'avisos') return telaAvisos();
  if (rota === 'jogador' && arg) return telaJogador(arg);
  if (rota === 'pelada' && arg && sub === 'editar') return telaEditar(arg);
  if (rota === 'pelada' && arg) return telaPelada(arg);
  if (rota === 'entrar' || rota === 'cadastro' || !rota) { location.hash = '#/peladas'; return; }
  return telaLista();
}

(async function iniciar() {
  try { const c = await (await fetch('/config')).json(); state.dev = c.dev; state.pixManual = c.pix_manual; } catch {}
  if (token()) { try { state.me = await api('GET', '/me'); } catch {} }
  window.addEventListener('hashchange', route);
  route();
})();
