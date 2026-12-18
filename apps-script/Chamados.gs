/**
 * ============================================================================
 * MÓDULO: CHAMADOS DE TI / DEV — v1.20.0, 14/12/2026
 * Cole como novo arquivo (Arquivo > + > Script, nome "Chamados") no projeto do
 * portal (Apps Script "Supervisorio"). Usa do Codigo.gs: validarSessao_,
 * registrar_, abaUsuarios_ e acharPorMatricula_. Usa do Notificacoes.gs:
 * notifSincronizar_, notificar_ e notifResolver_ (avisos no sino).
 *
 * Quem precisa de algo de TI (computador, celular, acesso, internet...) ou de
 * DEV (portal, app de campo, dashboards, planilhas, sistema novo) abre o
 * pedido pela tela modulos/chamados.html. Quem atende responde ali mesmo.
 *
 * LIGAR NO doPost do Codigo.gs (5 linhas, junto dos outros "case"):
 *   case 'chamadosCarregar':  resposta = acaoChamadosCarregar_(corpo);  break;
 *   case 'chamadosAbrir':     resposta = acaoChamadosAbrir_(corpo);     break;
 *   case 'chamadosCriar':     resposta = acaoChamadosCriar_(corpo);     break;
 *   case 'chamadosSalvar':    resposta = acaoChamadosSalvar_(corpo);    break;
 *   case 'chamadosAnexo':     resposta = acaoChamadosAnexo_(corpo);     break;
 * Depois rode configurarChamados() uma vez e publique Nova versão.
 *
 * ABAS (planilha do portal), criadas por configurarChamados():
 *   CHAMADOS       um chamado por linha
 *     id | codigo | aberto_em | solicitante_mat | solicitante_nome |
 *     solicitante_setor | tipo | categoria | prioridade | titulo | descricao |
 *     anexos | status | atendente_mat | atendente_nome | atualizado_em |
 *     ultima_por | concluido_em
 *   CHAMADOS_MSG   conversa e histórico de cada chamado
 *     chamado_id | quando | matricula | nome | papel | texto | anexos
 *     papel = SOLICITANTE, ATENDENTE ou SISTEMA (mudança de status etc.)
 *
 * Anexos (prints e PDFs) vão para a pasta do Drive "Extreme Wind — Anexos de
 * Chamados", sem compartilhamento: a tela baixa pelo Web App, que confere se
 * a pessoa pode ver aquele chamado.
 *
 * QUEM ATENDE
 *   As matrículas de CHAMADOS_ATENDENTES_PADRAO, ou, se existir, a propriedade
 *   do script CHAMADOS_ATENDENTES (matrículas separadas por vírgula, ex.:
 *   "166,9001"). Quem atende vê e mexe em todos os chamados; os demais veem
 *   só os que eles mesmos abriram.
 *
 * STATUS
 *   Aberto -> Em atendimento -> Aguardando solicitante -> Concluído
 *   (ou Cancelado). Quem abriu pode cancelar enquanto não terminou e reabrir
 *   depois de concluído, explicando o motivo.
 *
 * AVISOS NO SINO
 *   Chamado novo ............... para quem atende
 *   Resposta de quem abriu ..... para o atendente do chamado
 *   Aguardando solicitante ..... para quem abriu (tem algo para ele fazer)
 *   Assumido / resposta / concluído: aviso informativo para quem abriu, que
 *   sai do contador quando ele abre o chamado.
 * ============================================================================
 */

const CHAMADOS_ATENDENTES_PADRAO = ['166'];

const ABA_CHAMADOS = 'CHAMADOS';
const ABA_CHAMADOS_MSG = 'CHAMADOS_MSG';
const COLUNAS_CHAMADOS = ['id', 'codigo', 'aberto_em', 'solicitante_mat', 'solicitante_nome',
  'solicitante_setor', 'tipo', 'categoria', 'prioridade', 'titulo', 'descricao', 'anexos',
  'status', 'atendente_mat', 'atendente_nome', 'atualizado_em', 'ultima_por', 'concluido_em'];
const COLUNAS_CHAMADOS_MSG = ['chamado_id', 'quando', 'matricula', 'nome', 'papel', 'texto', 'anexos'];

const CHAMADOS_TIPOS = {
  TI:  ['Computador / notebook', 'Celular / tablet', 'Internet / rede', 'E-mail, contas e acessos',
        'Impressora / scanner', 'Programa / licença', 'Outro'],
  DEV: ['Portal Administrativo', 'Ferramenta de campo (RDO, app)', 'Dashboards / Reunião Diária',
        'Planilhas e automações', 'Sistema ou tela nova', 'Outro']
};
const CHAMADOS_PRIORIDADES = ['Baixa', 'Média', 'Alta', 'Urgente'];
const CHAMADOS_STATUS = ['Aberto', 'Em atendimento', 'Aguardando solicitante', 'Concluído', 'Cancelado'];
const CHAMADOS_FECHADOS = ['Concluído', 'Cancelado'];

const CHAMADOS_MAX_ANEXOS = 3;
const CHAMADOS_MAX_ANEXO_BYTES = 6 * 1024 * 1024;
const CHAMADOS_TIPOS_ARQUIVO = /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/;
const CHAMADOS_DIAS_FECHADOS_NA_LISTA = 180;
const CHAMADOS_MODULO = 'Chamados TI/DEV';
const CHAMADOS_TZ = 'America/Bahia';


/* ===========================================================================
   INSTALAÇÃO E TESTE: rode pelo editor
   =========================================================================== */

function configurarChamados() {
  chamadosAba_(ABA_CHAMADOS, COLUNAS_CHAMADOS);
  chamadosAba_(ABA_CHAMADOS_MSG, COLUNAS_CHAMADOS_MSG);
  const pasta = chamadosPasta_();
  Logger.log('Abas CHAMADOS e CHAMADOS_MSG prontas. Pasta de anexos: "%s". Quem atende: %s',
    pasta.getName(), chamadosAtendentes_().join(', '));
}

/** Mostra quem atende (com nome) e quantos chamados há em cada status. */
function testarChamados() {
  const nomes = chamadosAtendentes_().map(function (m) {
    const u = acharPorMatricula_(abaUsuarios_(), m);
    return m + ' ' + (u ? u.dados.nome : '(NÃO ESTÁ NO CADASTRO)');
  });
  Logger.log('Quem atende: %s', nomes.join(' | '));
  const cont = {};
  chamadosLer_().forEach(function (c) { cont[c.status] = (cont[c.status] || 0) + 1; });
  Logger.log('Chamados por status: %s', JSON.stringify(cont));
}


/* ===========================================================================
   AÇÕES (chamadas pelo doPost do Codigo.gs)
   =========================================================================== */

/** { } -> { ok, souAtendente, eu, chamados, tipos, prioridades, status } */
function acaoChamadosCarregar_(p) {
  const eu = chamadosQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const limite = Date.now() - CHAMADOS_DIAS_FECHADOS_NA_LISTA * 86400000;
  const lista = chamadosLer_().filter(function (c) {
    if (!eu.atendente && c.solicitante_mat !== eu.matricula) return false;
    if (CHAMADOS_FECHADOS.indexOf(c.status) > -1 && c.atualizado_em &&
        new Date(c.atualizado_em).getTime() < limite) return false;
    return true;
  }).map(chamadosResumo_);
  lista.sort(function (a, b) { return b.id - a.id; });
  return { ok: true, souAtendente: eu.atendente, eu: { matricula: eu.matricula, nome: eu.nome },
           chamados: lista, tipos: CHAMADOS_TIPOS, prioridades: CHAMADOS_PRIORIDADES,
           status: CHAMADOS_STATUS };
}

/** { id } -> { ok, chamado, mensagens } */
function acaoChamadosAbrir_(p) {
  const eu = chamadosQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const c = chamadosAchar_(p.id);
  if (!c) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  if (!chamadosPodeVer_(c, eu)) return { ok: false, motivo: 'SEM_PERMISSAO' };

  // Quem abriu viu o chamado: o aviso informativo sai do contador.
  if (c.solicitante_mat === eu.matricula) {
    const trava = LockService.getScriptLock();
    if (trava.tryLock(5000)) {
      try { notifResolver_(chamadosChaveInfo_(c.id)); } catch (e) { /* sino não derruba a tela */ }
      finally { trava.releaseLock(); }
    }
  }
  const r = chamadosResumo_(c);
  r.descricao = c.descricao;
  r.anexos = chamadosAnexosLista_(c.anexos);
  return { ok: true, chamado: r, mensagens: chamadosMensagens_(c.id) };
}

/** { tipo, categoria, prioridade, titulo, descricao, anexos:[{nome,tipo,base64}] } -> { ok, id, codigo } */
function acaoChamadosCriar_(p) {
  const eu = chamadosQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const tipo = CHAMADOS_TIPOS[p.tipo] ? p.tipo : '';
  const categoria = tipo && CHAMADOS_TIPOS[tipo].indexOf(p.categoria) > -1 ? p.categoria : '';
  const prioridade = CHAMADOS_PRIORIDADES.indexOf(p.prioridade) > -1 ? p.prioridade : 'Média';
  const titulo = chamadosTexto_(p.titulo, 140);
  const descricao = chamadosTexto_(p.descricao, 5000);
  if (!tipo || !categoria || !titulo || !descricao) return { ok: false, motivo: 'DADOS_INVALIDOS' };

  const anexos = chamadosSalvarAnexos_(p.anexos, eu);
  if (anexos.erro) return { ok: false, motivo: anexos.erro };

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = chamadosAba_(ABA_CHAMADOS, COLUNAS_CHAMADOS);
    const todos = chamadosLer_();
    const id = todos.reduce(function (m, c) { return Math.max(m, c.id); }, 0) + 1;
    const agora = new Date();
    const c = {
      id: id, codigo: chamadosCodigo_(id), aberto_em: agora, solicitante_mat: eu.matricula,
      solicitante_nome: eu.nome, solicitante_setor: eu.setor, tipo: tipo, categoria: categoria,
      prioridade: prioridade, titulo: titulo, descricao: descricao,
      anexos: anexos.lista.length ? JSON.stringify(anexos.lista) : '', status: 'Aberto',
      atendente_mat: '', atendente_nome: '', atualizado_em: agora, ultima_por: 'SOLICITANTE',
      concluido_em: ''
    };
    aba.appendRow(chamadosLinha_(c));
    todos.push(c);
    chamadosSincronizarSino_(todos);
    registrar_(eu.matricula, 'CHAMADO_CRIAR', 'OK', c.codigo + ' ' + tipo + ' / ' + categoria + ' / ' + prioridade);
    return { ok: true, id: id, codigo: c.codigo };
  } finally {
    trava.releaseLock();
  }
}

/**
 * Resposta e mudanças num chamado que já existe, tudo numa chamada só:
 *   { id, texto?, anexos?, status?, prioridade?, assumir? }
 * Quem atende: qualquer status, prioridade, assumir. Quem abriu: responder,
 * Cancelado (enquanto aberto) e reabrir (status "Aberto", com texto).
 */
function acaoChamadosSalvar_(p) {
  const eu = chamadosQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const texto = chamadosTexto_(p.texto, 5000);
  const anexos = chamadosSalvarAnexos_(p.anexos, eu);
  if (anexos.erro) return { ok: false, motivo: anexos.erro };

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const todos = chamadosLer_();
    const c = todos.filter(function (x) { return x.id === Number(p.id); })[0];
    if (!c) return { ok: false, motivo: 'NAO_ENCONTRADO' };
    if (!chamadosPodeVer_(c, eu)) return { ok: false, motivo: 'SEM_PERMISSAO' };

    // Quem está na lista de atendentes age sempre como atendente, até no
    // chamado que ele mesmo abriu (para poder fechar o que registrou).
    const papel = eu.atendente ? 'ATENDENTE' : 'SOLICITANTE';
    const fechado = CHAMADOS_FECHADOS.indexOf(c.status) > -1;
    const sistema = [];
    const antes = { status: c.status, atendente: c.atendente_mat, prioridade: c.prioridade };
    let novoStatus = p.status && CHAMADOS_STATUS.indexOf(p.status) > -1 ? p.status : '';

    if (papel === 'ATENDENTE') {
      if (p.assumir || (texto && !c.atendente_mat) || (novoStatus && novoStatus !== 'Aberto' && !c.atendente_mat)) {
        if (c.atendente_mat !== eu.matricula) {
          c.atendente_mat = eu.matricula; c.atendente_nome = eu.nome;
          sistema.push(eu.nome + ' assumiu o chamado.');
        }
        if (!novoStatus && c.status === 'Aberto') novoStatus = 'Em atendimento';
      }
      if (p.prioridade && CHAMADOS_PRIORIDADES.indexOf(p.prioridade) > -1 && p.prioridade !== c.prioridade) {
        sistema.push('Prioridade: ' + c.prioridade + ' → ' + p.prioridade + '.');
        c.prioridade = p.prioridade;
      }
      if (fechado && texto && !novoStatus) return { ok: false, motivo: 'FECHADO' };
    } else {
      // Quem abriu só cancela, reabre ou responde.
      if (novoStatus === 'Cancelado') {
        if (fechado) return { ok: false, motivo: 'FECHADO' };
      } else if (novoStatus === 'Aberto') {
        if (!fechado) novoStatus = '';
        else if (!texto) return { ok: false, motivo: 'MOTIVO_REABRIR' };
        else novoStatus = c.atendente_mat ? 'Em atendimento' : 'Aberto';
      } else if (novoStatus) {
        return { ok: false, motivo: 'SEM_PERMISSAO' };
      } else if (fechado) {
        return { ok: false, motivo: 'FECHADO' };
      }
      // Respondeu o que foi pedido: volta para quem atende.
      if (!novoStatus && texto && c.status === 'Aguardando solicitante') {
        novoStatus = c.atendente_mat ? 'Em atendimento' : 'Aberto';
      }
    }

    if (novoStatus && novoStatus !== c.status) {
      const reabriu = CHAMADOS_FECHADOS.indexOf(c.status) > -1 && CHAMADOS_FECHADOS.indexOf(novoStatus) < 0;
      sistema.push(reabriu ? 'Chamado reaberto por ' + eu.nome + '.' : 'Status: ' + c.status + ' → ' + novoStatus + '.');
      c.status = novoStatus;
      c.concluido_em = CHAMADOS_FECHADOS.indexOf(novoStatus) > -1 ? new Date() : '';
    }

    if (!texto && !anexos.lista.length && !sistema.length) return { ok: true, semMudanca: true };

    const agora = new Date();
    const msgs = chamadosAba_(ABA_CHAMADOS_MSG, COLUNAS_CHAMADOS_MSG);
    const novas = [];
    if (texto || anexos.lista.length) {
      novas.push([c.id, agora, chamadosCelula_(eu.matricula), eu.nome, papel, chamadosCelula_(texto),
                  anexos.lista.length ? JSON.stringify(anexos.lista) : '']);
    }
    sistema.forEach(function (s) {
      novas.push([c.id, agora, chamadosCelula_(eu.matricula), eu.nome, 'SISTEMA', s, '']);
    });
    msgs.getRange(msgs.getLastRow() + 1, 1, novas.length, COLUNAS_CHAMADOS_MSG.length).setValues(novas);

    c.atualizado_em = agora;
    if (texto || anexos.lista.length) c.ultima_por = papel;
    const aba = chamadosAba_(ABA_CHAMADOS, COLUNAS_CHAMADOS);
    aba.getRange(c._linha, 1, 1, COLUNAS_CHAMADOS.length).setValues([chamadosLinha_(c)]);

    chamadosSincronizarSino_(todos);
    if (papel === 'ATENDENTE' && c.solicitante_mat !== eu.matricula) {
      chamadosAvisarSolicitante_(c, antes, !!(texto || anexos.lista.length));
    }
    registrar_(eu.matricula, 'CHAMADO_SALVAR', 'OK', c.codigo + ' ' + papel + ' ' + c.status +
      (sistema.length ? ' | ' + sistema.join(' ') : ''));
    return { ok: true };
  } finally {
    trava.releaseLock();
  }
}

/** { id, arquivo } -> { ok, base64, nome, tipo } — só anexo daquele chamado. */
function acaoChamadosAnexo_(p) {
  const eu = chamadosQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const c = chamadosAchar_(p.id);
  if (!c) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  if (!chamadosPodeVer_(c, eu)) return { ok: false, motivo: 'SEM_PERMISSAO' };

  // O arquivo precisa estar no chamado ou numa mensagem dele: sem isso, um id
  // qualquer transformaria o Web App em leitor do Drive inteiro.
  const alvo = String(p.arquivo || '');
  const conhecidos = chamadosAnexosLista_(c.anexos);
  chamadosMensagens_(c.id).forEach(function (m) { conhecidos.push.apply(conhecidos, m.anexos); });
  const a = conhecidos.filter(function (x) { return x.id === alvo; })[0];
  if (!a) return { ok: false, motivo: 'SEM_PERMISSAO' };
  try {
    const arquivo = DriveApp.getFileById(alvo);
    if (arquivo.isTrashed()) return { ok: false, motivo: 'NAO_ENCONTRADO' };
    const blob = arquivo.getBlob();
    return { ok: true, base64: Utilities.base64Encode(blob.getBytes()), nome: a.nome, tipo: blob.getContentType() };
  } catch (e) {
    return { ok: false, motivo: 'NAO_ENCONTRADO' };
  }
}


/* ===========================================================================
   AVISOS NO SINO (chamar com a trava pega)
   =========================================================================== */

/** Pendências que dependem de alguém agir: o sino fica igual ao estado atual. */
function chamadosSincronizarSino_(todos) {
  const atendentes = chamadosAtendentes_().join(',');
  const desejados = [];
  todos.forEach(function (c) {
    if (!c.id || CHAMADOS_FECHADOS.indexOf(c.status) > -1) return;
    const link = 'modulos/chamados.html?id=' + c.id;
    const urgente = c.prioridade === 'Urgente' || c.prioridade === 'Alta';
    if (c.status === 'Aberto' && !c.atendente_mat) {
      desejados.push({ chave: 'CHM-P-' + c.id + '-novo', para_tipo: 'MATRICULA', para: atendentes,
        titulo: 'Chamado novo ' + c.codigo + ' (' + c.tipo + ')',
        texto: c.prioridade + ' · ' + c.titulo + ' — ' + c.solicitante_nome,
        link: link, nivel: urgente ? 'alerta' : 'acao' });
    } else if (c.status !== 'Aguardando solicitante' && c.ultima_por === 'SOLICITANTE') {
      desejados.push({ chave: 'CHM-P-' + c.id + '-resp', para_tipo: 'MATRICULA',
        para: c.atendente_mat || atendentes,
        titulo: 'Resposta no chamado ' + c.codigo,
        texto: c.solicitante_nome + ' respondeu: ' + c.titulo,
        link: link, nivel: urgente ? 'alerta' : 'acao' });
    }
    if (c.status === 'Aguardando solicitante') {
      desejados.push({ chave: 'CHM-P-' + c.id + '-sol', para_tipo: 'MATRICULA', para: c.solicitante_mat,
        titulo: 'O TI precisa de você · ' + c.codigo,
        texto: c.titulo + ' — responda no chamado para ele andar.',
        link: link, nivel: 'acao' });
    }
  });
  try {
    notifSincronizar_(CHAMADOS_MODULO, 'CHM-P-', desejados);
  } catch (e) {
    registrar_('', 'CHAMADO_SINO', 'FALHA', String(e));
  }
}

/** Aviso informativo para quem abriu, quando quem atende mexeu no chamado. */
function chamadosAvisarSolicitante_(c, antes, respondeu) {
  if (c.status === 'Aguardando solicitante') return;     // já tem o aviso de ação
  let titulo = '';
  if (c.status === 'Concluído' && antes.status !== 'Concluído') titulo = 'Chamado concluído · ' + c.codigo;
  else if (c.status === 'Cancelado' && antes.status !== 'Cancelado') titulo = 'Chamado cancelado · ' + c.codigo;
  else if (respondeu) titulo = 'Resposta do TI · ' + c.codigo;
  else if (!antes.atendente && c.atendente_mat) titulo = 'Seu chamado está em atendimento · ' + c.codigo;
  else return;
  try {
    notificar_(CHAMADOS_MODULO, {
      chave: chamadosChaveInfo_(c.id), para_tipo: 'MATRICULA', para: c.solicitante_mat,
      titulo: titulo, texto: c.titulo + (c.atendente_nome ? ' — ' + c.atendente_nome : ''),
      link: 'modulos/chamados.html?id=' + c.id, nivel: 'info'
    });
  } catch (e) {
    registrar_('', 'CHAMADO_SINO', 'FALHA', String(e));
  }
}

/* O ponto no fim evita que CHM-I-1. pegue também o 12, o 13... */
function chamadosChaveInfo_(id) { return 'CHM-I-' + id + '.'; }


/* ===========================================================================
   INTERNAS
   =========================================================================== */

function chamadosAtendentes_() {
  const prop = PropertiesService.getScriptProperties().getProperty('CHAMADOS_ATENDENTES');
  const lista = prop ? prop.split(',') : CHAMADOS_ATENDENTES_PADRAO;
  // 18/12/2026: a 166 (Robson) atende sempre, mesmo se a propriedade mudar a lista.
  return lista.concat(['166']).map(function (s) { return String(s).replace(/^'/, '').trim(); })
    .filter(function (s, i, todos) { return s && todos.indexOf(s) === i; });
}

/** Quem está chamando: matrícula, nome, setor e se atende chamados. */
function chamadosQuem_(token) {
  const matricula = validarSessao_(token);
  if (!matricula) return null;
  let nome = 'Matrícula ' + matricula, setor = '';
  try {
    const u = acharPorMatricula_(abaUsuarios_(), matricula);
    if (u) { nome = u.dados.nome || nome; setor = u.dados.setor || ''; }
  } catch (e) { /* sem cadastro legível: segue só com a matrícula */ }
  return { matricula: String(matricula), nome: String(nome), setor: String(setor),
           atendente: chamadosAtendentes_().indexOf(String(matricula)) > -1 };
}

function chamadosPodeVer_(c, eu) {
  return eu.atendente || c.solicitante_mat === eu.matricula;
}

function chamadosAba_(nome, colunas) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(nome);
  if (!aba) {
    aba = ss.insertSheet(nome);
    aba.getRange(1, 1, 1, colunas.length).setValues([colunas])
       .setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
    aba.setFrozenRows(1);
  }
  return aba;
}

function chamadosPasta_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PASTA_CHAMADOS');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* foi apagada: recria abaixo */ }
  }
  const pasta = DriveApp.createFolder('Extreme Wind — Anexos de Chamados');
  props.setProperty('PASTA_CHAMADOS', pasta.getId());
  return pasta;
}

/** Lê todos os chamados como objetos (com _linha para regravar). */
function chamadosLer_() {
  const aba = chamadosAba_(ABA_CHAMADOS, COLUNAS_CHAMADOS);
  const n = aba.getLastRow() - 1;
  if (n < 1) return [];
  return aba.getRange(2, 1, n, COLUNAS_CHAMADOS.length).getValues().map(function (l, i) {
    const c = { _linha: i + 2 };
    COLUNAS_CHAMADOS.forEach(function (col, j) { c[col] = l[j]; });
    c.id = Number(c.id) || 0;
    ['codigo', 'solicitante_mat', 'solicitante_nome', 'solicitante_setor', 'tipo', 'categoria',
     'prioridade', 'titulo', 'descricao', 'anexos', 'status', 'atendente_mat', 'atendente_nome',
     'ultima_por'].forEach(function (k) { c[k] = String(c[k] == null ? '' : c[k]).replace(/^'/, '').trim(); });
    return c;
  }).filter(function (c) { return c.id > 0; });
}

function chamadosAchar_(id) {
  return chamadosLer_().filter(function (c) { return c.id === Number(id); })[0] || null;
}

function chamadosLinha_(c) {
  return COLUNAS_CHAMADOS.map(function (col) {
    const v = c[col];
    if (v instanceof Date || typeof v === 'number') return v;
    return chamadosCelula_(v);
  });
}

function chamadosMensagens_(id) {
  const aba = chamadosAba_(ABA_CHAMADOS_MSG, COLUNAS_CHAMADOS_MSG);
  const n = aba.getLastRow() - 1;
  if (n < 1) return [];
  return aba.getRange(2, 1, n, COLUNAS_CHAMADOS_MSG.length).getValues()
    .filter(function (l) { return Number(l[0]) === Number(id); })
    .map(function (l) {
      return { quando: chamadosData_(l[1]), matricula: String(l[2]).replace(/^'/, ''), nome: String(l[3]),
               papel: String(l[4]), texto: String(l[5]), anexos: chamadosAnexosLista_(l[6]) };
    });
}

function chamadosResumo_(c) {
  return {
    id: c.id, codigo: c.codigo, abertoEm: chamadosData_(c.aberto_em),
    solicitante: c.solicitante_nome, solicitanteMat: c.solicitante_mat, setor: c.solicitante_setor,
    tipo: c.tipo, categoria: c.categoria, prioridade: c.prioridade, titulo: c.titulo,
    status: c.status, atendente: c.atendente_nome, atendenteMat: c.atendente_mat,
    atualizadoEm: chamadosData_(c.atualizado_em), ultimaPor: c.ultima_por,
    concluidoEm: chamadosData_(c.concluido_em),
    temAnexo: !!c.anexos
  };
}

/** Grava os anexos no Drive. -> { lista:[{id,nome,tipo,tamanho}] } ou { erro } */
function chamadosSalvarAnexos_(anexos, eu) {
  const entrada = Array.isArray(anexos) ? anexos : [];
  if (!entrada.length) return { lista: [] };
  if (entrada.length > CHAMADOS_MAX_ANEXOS) return { erro: 'ANEXOS_DEMAIS' };
  const blobs = [];
  for (let i = 0; i < entrada.length; i++) {
    const a = entrada[i] || {};
    const tipo = String(a.tipo || '');
    if (!CHAMADOS_TIPOS_ARQUIVO.test(tipo)) return { erro: 'ANEXO_TIPO' };
    let bytes;
    try { bytes = Utilities.base64Decode(String(a.base64 || '')); } catch (e) { return { erro: 'ANEXO_TIPO' }; }
    if (!bytes.length) return { erro: 'ANEXO_TIPO' };
    if (bytes.length > CHAMADOS_MAX_ANEXO_BYTES) return { erro: 'ANEXO_GRANDE' };
    const nome = chamadosTexto_(a.nome, 120).replace(/[\\/:*?"<>|]/g, '_') || ('anexo-' + (i + 1));
    blobs.push(Utilities.newBlob(bytes, tipo, nome));
  }
  const pasta = chamadosPasta_();
  return { lista: blobs.map(function (b) {
    const f = pasta.createFile(b);
    f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    f.setDescription('Anexo de chamado de TI/DEV. Enviado por ' + eu.matricula + ' ' + eu.nome + '.');
    return { id: f.getId(), nome: b.getName(), tipo: b.getContentType(), tamanho: b.getBytes().length };
  }) };
}

function chamadosAnexosLista_(v) {
  if (!v) return [];
  try {
    const l = JSON.parse(String(v));
    return Array.isArray(l) ? l.map(function (a) {
      return { id: String(a.id), nome: String(a.nome || 'anexo'), tipo: String(a.tipo || ''), tamanho: Number(a.tamanho) || 0 };
    }) : [];
  } catch (e) { return []; }
}

function chamadosCodigo_(id) { return 'CHM-' + ('000' + id).slice(-4); }

function chamadosTexto_(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim().slice(0, max);
}

/* Texto que começa com = + - @ viraria fórmula na planilha: o apóstrofo segura. */
function chamadosCelula_(v) {
  const s = String(v == null ? '' : v);
  return /^[=+\-@]/.test(s) || /^\d+$/.test(s) ? "'" + s : s;
}

function chamadosData_(v) {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, CHAMADOS_TZ, "yyyy-MM-dd'T'HH:mm");
}
