/**
 * ============================================================================
 * MÓDULO: FROTA — GESTÃO DE ATIVIDADES
 * Cole como novo arquivo (Arquivo > + > Script, nome "FrotaAtividades") no
 * projeto do portal (Apps Script "Supervisorio"). Usa do Codigo.gs:
 * validarSessao_, registrar_, abaUsuarios_ e acharPorMatricula_.
 *
 * Tudo entra pelo portal (modulos/frota-atividades.html) e fica gravado em
 * 3 abas de uma planilha própria da Frota (FROTA_PLANILHA_ID, conta
 * extreme.wind04), criadas por configurarFrotaAtividades():
 *
 *   FROTA_ATIVIDADES  plano de ação 5W2H (Painel, Quadro e Kanban)
 *     id | atividade | responsavel | prazo | prioridade | status | porque |
 *     onde | como | custo | observacoes | criado_por | criado_em |
 *     atualizado_por | atualizado_em
 *
 *   FROTA_ROTINA      rotina da semana (aba "Atividades semanais")
 *     id | atividade | responsavel | frequencia | dia | observacoes |
 *     atualizado_por | atualizado_em
 *     frequencia = Semanal (aparece no dia escolhido) ou Diária (seg a sex)
 *     dia        = Segunda, Terça, Quarta, Quinta ou Sexta
 *
 *   FROTA_ROTINA_MARCAS  quem marcou o quê como feito
 *     semana | rotina_id | dia | marcado_por | marcado_em
 *     semana = data da segunda-feira; dia = 0 (segunda) a 4 (sexta).
 *     Desmarcar apaga a linha.
 *
 * Na primeira vez, configurarFrotaAtividades() cria as abas e copia as 22
 * atividades e as 18 rotinas que estavam no Painel-de-ATIVIDADES.html
 * (Dropbox, Checklist Sr. Fernando). Só copia se a aba estiver vazia.
 *
 * Quem altera: perfis em PERFIS_EDITAM_FROTA. Os demais só visualizam.
 * ============================================================================
 */

/* Planilha própria da Frota: "FROTA - Gestão de Atividades (Portal)", Drive da extreme.wind04.
   https://docs.google.com/spreadsheets/d/1DzbP7uqBhVheZ6I29uF-5_8XfwhRLDEIEMWO-QAzWSk/edit */
const FROTA_PLANILHA_ID = '1DzbP7uqBhVheZ6I29uF-5_8XfwhRLDEIEMWO-QAzWSk';

function frotaPlanilha_() {
  return SpreadsheetApp.openById(FROTA_PLANILHA_ID);
}

const ABA_FROTA_ATV    = 'FROTA_ATIVIDADES';
const ABA_FROTA_ROT    = 'FROTA_ROTINA';
const ABA_FROTA_MARCAS = 'FROTA_ROTINA_MARCAS';

const COLUNAS_FROTA_ATV = ['id', 'atividade', 'responsavel', 'prazo', 'prioridade', 'status', 'porque',
                           'onde', 'como', 'custo', 'observacoes', 'criado_por', 'criado_em',
                           'atualizado_por', 'atualizado_em'];
const COLUNAS_FROTA_ROT = ['id', 'atividade', 'responsavel', 'frequencia', 'dia', 'observacoes',
                           'atualizado_por', 'atualizado_em'];
const COLUNAS_FROTA_MARCAS = ['semana', 'rotina_id', 'dia', 'marcado_por', 'marcado_em'];

/* Quem pode criar, editar, excluir e marcar. Tire um perfil daqui para ele só ver. */
const PERFIS_EDITAM_FROTA = ['ADMIN', 'SUPERVISOR', 'DIRETORIA', 'USUARIO'];

/* Sempre aparecem na lista de responsáveis, mesmo sem atividade. */
const FROTA_PESSOAS = ['Sandoval Ferreira', 'Robson Lins', 'João Diniz', 'Tiago Sobreiro'];

const FROTA_STATUS = ['Não iniciado', 'Em andamento', 'Acompanhamento', 'Concluído'];
const FROTA_PRIO   = ['Alta', 'Média', 'Baixa'];
const FROTA_DIAS   = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'];
const FROTA_TEXTO_MAX = 2000;


/* ===========================================================================
   INSTALAÇÃO: rode uma vez pelo editor
   =========================================================================== */

function configurarFrotaAtividades() {
  const ss = frotaPlanilha_();
  const atv = frotaAba_(ABA_FROTA_ATV, COLUNAS_FROTA_ATV, true);
  const rot = frotaAba_(ABA_FROTA_ROT, COLUNAS_FROTA_ROT, true);
  frotaAba_(ABA_FROTA_MARCAS, COLUNAS_FROTA_MARCAS, true);

  const agora = new Date();
  let nA = 0, nR = 0;
  if (atv.getLastRow() < 2) {
    const linhas = FROTA_SEMENTE_ATIVIDADES.map(function (r) {
      return [r[0], r[1], r[2], frotaData_(r[3]), r[4], r[5], r[6], r[7], r[8], Number(r[9]) || 0, r[10],
              'Painel-de-ATIVIDADES.html', agora, '', ''];
    });
    atv.getRange(2, 1, linhas.length, COLUNAS_FROTA_ATV.length).setValues(linhas);
    nA = linhas.length;
  }
  if (rot.getLastRow() < 2) {
    const linhas = FROTA_SEMENTE_ROTINA.map(function (w) {
      return [w[0], w[1], w[2], w[3], w[4], w[5], 'Painel-de-ATIVIDADES.html', agora];
    });
    rot.getRange(2, 1, linhas.length, COLUNAS_FROTA_ROT.length).setValues(linhas);
    nR = linhas.length;
  }
  Logger.log('Abas prontas em "%s". Atividades copiadas: %s. Rotinas copiadas: %s.', ss.getName(), nA, nR);
}

/** Confere o módulo sem precisar do portal: mostra o que a tela receberia. */
function testarFrotaAtividades() {
  const d = frotaMontarDados_(frotaSegunda_(new Date()));
  Logger.log('Atividades: %s | Rotinas: %s | Marcações nesta semana: %s | Responsáveis: %s',
    d.atividades.length, d.rotina.length, Object.keys(d.marcas).length, d.pessoas.join(', '));
}


/* ===========================================================================
   AÇÕES (chamadas pelo doPost do Codigo.gs)
   =========================================================================== */

/** { semana } -> { ok, podeEditar, atividades, rotina, marcas, pessoas, semana } */
function acaoFrotaAtvCarregar_(p) {
  const quem = frotaQuem_(p.token);
  if (!quem) return { ok: false, motivo: 'SESSAO' };
  const semana = frotaSegunda_(p.semana || new Date());
  const d = frotaMontarDados_(semana);
  d.ok = true;
  d.podeEditar = quem.podeEditar;
  return d;
}

/** { atividade:{ id?, atividade, responsavel, prazo, prioridade, status, porque, onde, como, custo, observacoes } } */
function acaoFrotaAtvSalvar_(p) {
  const quem = frotaQuem_(p.token);
  if (!quem) return { ok: false, motivo: 'SESSAO' };
  if (!quem.podeEditar) return { ok: false, motivo: 'SEM_PERMISSAO' };

  const a = p.atividade || {};
  const titulo = frotaTexto_(a.atividade, 300);
  if (!titulo) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  const status = FROTA_STATUS.indexOf(a.status) > -1 ? a.status : 'Não iniciado';
  const prio = FROTA_PRIO.indexOf(a.prioridade) > -1 ? a.prioridade : 'Média';
  const custo = Math.max(0, Math.round((Number(String(a.custo).replace(',', '.')) || 0) * 100) / 100);

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = frotaAba_(ABA_FROTA_ATV, COLUNAS_FROTA_ATV, true);
    const agora = new Date();
    let id = Number(a.id) || 0;
    let linha = id ? frotaLinhaDoId_(aba, id) : 0;
    if (id && !linha) return { ok: false, motivo: 'NAO_ENCONTRADA' };

    const valores = [titulo, frotaTexto_(a.responsavel, 120), frotaData_(a.prazo), prio, status,
                     frotaTexto_(a.porque), frotaTexto_(a.onde, 300), frotaTexto_(a.como),
                     custo, frotaTexto_(a.observacoes)];
    if (linha) {
      aba.getRange(linha, 2, 1, valores.length).setValues([valores]);
      aba.getRange(linha, 14, 1, 2).setValues([[quem.nome, agora]]);
    } else {
      id = frotaProximoId_(aba);
      aba.appendRow([id].concat(valores, [quem.nome, agora, quem.nome, agora]));
      linha = aba.getLastRow();
    }
    registrar_(quem.matricula, 'frotaAtvSalvar', 'OK', id + ' ' + titulo.slice(0, 60));
    return { ok: true, atividade: frotaLinhaAtv_(aba.getRange(linha, 1, 1, COLUNAS_FROTA_ATV.length).getValues()[0]) };
  } finally {
    trava.releaseLock();
  }
}

/** { id } */
function acaoFrotaAtvExcluir_(p) {
  const quem = frotaQuem_(p.token);
  if (!quem) return { ok: false, motivo: 'SESSAO' };
  if (!quem.podeEditar) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = frotaAba_(ABA_FROTA_ATV, COLUNAS_FROTA_ATV, true);
    const linha = frotaLinhaDoId_(aba, Number(p.id));
    if (!linha) return { ok: true };   // já tinha sido excluída por outra pessoa
    const titulo = aba.getRange(linha, 2).getValue();
    aba.deleteRow(linha);
    registrar_(quem.matricula, 'frotaAtvExcluir', 'OK', p.id + ' ' + String(titulo).slice(0, 60));
    return { ok: true };
  } finally {
    trava.releaseLock();
  }
}

/** { rotina:{ id?, atividade, responsavel, frequencia, dia (0-4), observacoes } } */
function acaoFrotaRotinaSalvar_(p) {
  const quem = frotaQuem_(p.token);
  if (!quem) return { ok: false, motivo: 'SESSAO' };
  if (!quem.podeEditar) return { ok: false, motivo: 'SEM_PERMISSAO' };

  const w = p.rotina || {};
  const titulo = frotaTexto_(w.atividade, 300);
  if (!titulo) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  const freq = w.frequencia === 'Diária' ? 'Diária' : 'Semanal';
  const dia = Math.min(4, Math.max(0, Number(w.dia) || 0));

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = frotaAba_(ABA_FROTA_ROT, COLUNAS_FROTA_ROT, true);
    const agora = new Date();
    let id = Number(w.id) || 0;
    let linha = id ? frotaLinhaDoId_(aba, id) : 0;
    if (id && !linha) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const valores = [titulo, frotaTexto_(w.responsavel, 120), freq, FROTA_DIAS[dia],
                     frotaTexto_(w.observacoes), quem.nome, agora];
    if (linha) {
      aba.getRange(linha, 2, 1, valores.length).setValues([valores]);
    } else {
      id = frotaProximoId_(aba);
      aba.appendRow([id].concat(valores));
      linha = aba.getLastRow();
    }
    registrar_(quem.matricula, 'frotaRotinaSalvar', 'OK', id + ' ' + titulo.slice(0, 60));
    return { ok: true, rotina: frotaLinhaRot_(aba.getRange(linha, 1, 1, COLUNAS_FROTA_ROT.length).getValues()[0]) };
  } finally {
    trava.releaseLock();
  }
}

/** { id }: apaga a rotina e as marcações dela */
function acaoFrotaRotinaExcluir_(p) {
  const quem = frotaQuem_(p.token);
  if (!quem) return { ok: false, motivo: 'SESSAO' };
  if (!quem.podeEditar) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const id = Number(p.id);
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = frotaAba_(ABA_FROTA_ROT, COLUNAS_FROTA_ROT, true);
    const linha = frotaLinhaDoId_(aba, id);
    if (linha) aba.deleteRow(linha);
    const marcas = frotaAba_(ABA_FROTA_MARCAS, COLUNAS_FROTA_MARCAS, true);
    if (marcas.getLastRow() > 1) {
      const ids = marcas.getRange(2, 2, marcas.getLastRow() - 1, 1).getValues();
      for (let i = ids.length - 1; i >= 0; i--) {
        if (Number(ids[i][0]) === id) marcas.deleteRow(i + 2);
      }
    }
    registrar_(quem.matricula, 'frotaRotinaExcluir', 'OK', String(id));
    return { ok: true };
  } finally {
    trava.releaseLock();
  }
}

/** { semana, rotinaId, dia (0-4), marcado:true|false } -> { ok, marca|null } */
function acaoFrotaRotinaMarcar_(p) {
  const quem = frotaQuem_(p.token);
  if (!quem) return { ok: false, motivo: 'SESSAO' };
  if (!quem.podeEditar) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const semana = frotaSegunda_(p.semana);
  const rid = Number(p.rotinaId);
  const dia = Number(p.dia);
  if (!semana || !rid || !(dia >= 0 && dia <= 4)) return { ok: false, motivo: 'DADOS_INVALIDOS' };

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = frotaAba_(ABA_FROTA_MARCAS, COLUNAS_FROTA_MARCAS, true);
    let linha = 0;
    if (aba.getLastRow() > 1) {
      const v = aba.getRange(2, 1, aba.getLastRow() - 1, 3).getValues();
      for (let i = 0; i < v.length; i++) {
        if (frotaIso_(v[i][0]) === semana && Number(v[i][1]) === rid && Number(v[i][2]) === dia) { linha = i + 2; break; }
      }
    }
    if (p.marcado) {
      const agora = new Date();
      if (!linha) aba.appendRow([frotaData_(semana), rid, dia, quem.nome, agora]);
      registrar_(quem.matricula, 'frotaRotinaMarcar', 'OK', semana + ' ' + rid + ' ' + dia);
      return { ok: true, marca: { por: quem.nome, em: frotaQuando_(agora) } };
    }
    if (linha) aba.deleteRow(linha);
    registrar_(quem.matricula, 'frotaRotinaMarcar', 'DESMARCOU', semana + ' ' + rid + ' ' + dia);
    return { ok: true, marca: null };
  } finally {
    trava.releaseLock();
  }
}


/* ===========================================================================
   LEITURA
   =========================================================================== */

function frotaMontarDados_(semana) {
  const atividades = frotaLer_(ABA_FROTA_ATV, COLUNAS_FROTA_ATV).map(frotaLinhaAtv_);
  const rotina = frotaLer_(ABA_FROTA_ROT, COLUNAS_FROTA_ROT).map(frotaLinhaRot_);
  const marcas = {};
  frotaLer_(ABA_FROTA_MARCAS, COLUNAS_FROTA_MARCAS).forEach(function (l) {
    if (frotaIso_(l[0]) !== semana) return;
    marcas[Number(l[1]) + '|' + Number(l[2])] = { por: String(l[3] || ''), em: frotaQuando_(l[4]) };
  });
  const vistos = {};
  FROTA_PESSOAS.forEach(function (n) { vistos[n] = 1; });
  atividades.concat(rotina).forEach(function (r) { if (r.responsavel) vistos[r.responsavel] = 1; });
  const pessoas = Object.keys(vistos).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
  return { semana: semana, atividades: atividades, rotina: rotina, marcas: marcas, pessoas: pessoas };
}

function frotaLinhaAtv_(l) {
  return {
    id: Number(l[0]), atividade: String(l[1] || ''), responsavel: String(l[2] || ''), prazo: frotaIso_(l[3]),
    prioridade: String(l[4] || 'Média'), status: String(l[5] || 'Não iniciado'), porque: String(l[6] || ''),
    onde: String(l[7] || ''), como: String(l[8] || ''), custo: Number(l[9]) || 0, observacoes: String(l[10] || ''),
    atualizadoPor: String(l[13] || l[11] || ''), atualizadoEm: frotaQuando_(l[14] || l[12])
  };
}

function frotaLinhaRot_(l) {
  const dia = FROTA_DIAS.indexOf(String(l[4] || '').trim());
  return {
    id: Number(l[0]), atividade: String(l[1] || ''), responsavel: String(l[2] || ''),
    frequencia: String(l[3]) === 'Diária' ? 'Diária' : 'Semanal', dia: dia < 0 ? 0 : dia,
    observacoes: String(l[5] || '')
  };
}

function frotaLer_(nome, colunas) {
  const aba = frotaAba_(nome, colunas, false);
  if (!aba || aba.getLastRow() < 2) return [];
  return aba.getRange(2, 1, aba.getLastRow() - 1, colunas.length).getValues()
    .filter(function (l) { return String(l[0]) !== ''; });
}


/* ===========================================================================
   AUXILIARES
   =========================================================================== */

function frotaAba_(nome, colunas, criar) {
  const ss = frotaPlanilha_();
  let aba = ss.getSheetByName(nome);
  if (!aba && criar) {
    aba = ss.insertSheet(nome);
    aba.getRange(1, 1, 1, colunas.length).setValues([colunas])
       .setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
    aba.setFrozenRows(1);
    if (nome === ABA_FROTA_ATV) {
      aba.getRange('D:D').setNumberFormat('dd/mm/yyyy');
      aba.getRange('J:J').setNumberFormat('"R$" #,##0.00');
      aba.getRange('M:M').setNumberFormat('dd/mm/yyyy hh:mm');
      aba.getRange('O:O').setNumberFormat('dd/mm/yyyy hh:mm');
    } else if (nome === ABA_FROTA_ROT) {
      aba.getRange('H:H').setNumberFormat('dd/mm/yyyy hh:mm');
    } else {
      aba.getRange('A:A').setNumberFormat('dd/mm/yyyy');
      aba.getRange('E:E').setNumberFormat('dd/mm/yyyy hh:mm');
    }
  }
  return aba;
}

/** Sessão + nome e perfil do cadastro. null = sessão inválida. */
function frotaQuem_(token) {
  const matricula = validarSessao_(token);
  if (!matricula) return null;
  let nome = 'Matrícula ' + matricula, perfil = '';
  try {
    const u = acharPorMatricula_(abaUsuarios_(), matricula);
    if (u) { nome = u.dados.nome || nome; perfil = String(u.dados.perfil || '').toUpperCase(); }
  } catch (e) { /* sem cadastro legível: segue só com a matrícula */ }
  return { matricula: matricula, nome: nome, perfil: perfil, podeEditar: PERFIS_EDITAM_FROTA.indexOf(perfil) > -1 };
}

function frotaLinhaDoId_(aba, id) {
  if (!id || aba.getLastRow() < 2) return 0;
  const ids = aba.getRange(2, 1, aba.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (Number(ids[i][0]) === id) return i + 2;
  return 0;
}

function frotaProximoId_(aba) {
  if (aba.getLastRow() < 2) return 1;
  const ids = aba.getRange(2, 1, aba.getLastRow() - 1, 1).getValues();
  return ids.reduce(function (m, l) { return Math.max(m, Number(l[0]) || 0); }, 0) + 1;
}

function frotaTexto_(t, max) {
  return String(t == null ? '' : t).trim().slice(0, max || FROTA_TEXTO_MAX);
}

/** Date, 'aaaa-mm-dd' ou 'dd/mm/aaaa' -> 'aaaa-mm-dd' ('' se vazio/inválido) */
function frotaIso_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const s = String(v == null ? '' : v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}

/** 'aaaa-mm-dd' -> Date ao meio-dia (evita virar o dia por fuso) ou '' */
function frotaData_(v) {
  const s = frotaIso_(v);
  if (!s) return '';
  const p = s.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12, 0, 0);
}

/** Segunda-feira da semana de uma data, em 'aaaa-mm-dd' */
function frotaSegunda_(v) {
  const d = v instanceof Date ? new Date(v.getTime()) : frotaData_(v);
  if (!d) return '';
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return frotaIso_(d);
}

function frotaQuando_(v) {
  return v instanceof Date && !isNaN(v) ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm') : '';
}


/* ===========================================================================
   DADOS INICIAIS (copiados do Painel-de-ATIVIDADES.html em 07/12/2026)
   Usados só por configurarFrotaAtividades(), e só com a aba vazia.
   Atividade: [id, atividade, responsável, prazo, prioridade, status, por quê, onde, como, custo, obs]
   Rotina:    [id, atividade, responsável, frequência, dia, obs]
   =========================================================================== */

const FROTA_SEMENTE_ATIVIDADES = [[1,"Revisão vencida – TYD9F24","Sandoval Ferreira","2026-11-27","Alta","Não iniciado","Última revisão aos 24.698 km e o veículo está com 34.940 km (vencida em 242 km)","São Vitor/BA (Mattheaus A. P. Costa), Localiza","Agendar a revisão na locadora e acompanhar a execução",0,"Cliente Siemens. Fonte: ACOMPANHAMENTO, WK48"],
  [2,"Corretiva de óleo, radiador e freios – TYD9F24","Sandoval Ferreira","2026-11-27","Alta","Não iniciado","Checklist da WK48 marcou \"Nível de óleo, radiador e freios\" como não conforme, sem descrição","São Vitor/BA (Mattheaus A. P. Costa)","Levar à oficina junto com a revisão e registrar o diagnóstico",0,""],
  [3,"Revisão próxima – UVN9J44 (faltam 789 km)","Sandoval Ferreira","2026-12-02","Média","Não iniciado","Faltam 789 km para a revisão dos 10.000 km","LDV 2/PI (Samuel Santos), Unidas","Agendar com a Unidas antes de atingir a quilometragem",0,""],
  [4,"Revisão próxima – NC7492D (faltam 974 km)","Sandoval Ferreira","2026-12-02","Média","Não iniciado","Faltam 974 km para a revisão","Dolores 2/MEX (Mateus Gomes), Localiza","Agendar a revisão no México antes de atingir a quilometragem",0,"Cliente Nordex"],
  [5,"Revisão próxima – NC7495D (faltam cerca de 1.000 km)","Sandoval Ferreira","2026-12-04","Média","Não iniciado","Faltam cerca de 1.000 km para a revisão","Dolores 1/MEX (Felipe Serpa), Localiza","Agendar a revisão no México antes de atingir a quilometragem",0,"Cliente Nordex"],
  [6,"Para-brisa trincado – UVN2B79","Sandoval Ferreira","2026-12-04","Alta","Não iniciado","Trinca desde a WK44 que se agravou; não é item de estética","Oitis 2/PI (Lennon Almeida), Localiza","Solicitar a troca à locadora e agendar a execução",0,""],
  [7,"Para-brisa trincado e arranhão no para-choque – UHS5E92","Sandoval Ferreira","2026-12-04","Alta","Não iniciado","Para-brisa trincado desde a WK47; arranhão no para-choque esquerdo já coberto pelo seguro","Oitis 1/PI (Sandrelino Maciel), Localiza","Solicitar a troca do para-brisa à locadora e agendar a execução",0,""],
  [8,"Para-brisa trincado – TYD9F24","Sandoval Ferreira","2026-12-04","Alta","Não iniciado","Condutor novo recebeu o veículo com trinca no para-brisa","São Vitor/BA (Mattheaus A. P. Costa), Localiza","Solicitar a troca à locadora; fazer junto com a revisão",0,"Lataria traseira amassada fica só como aviso"],
  [9,"Para-brisa trincado e tampa traseira amassada – UVN9J75","Sandoval Ferreira","2026-12-04","Alta","Não iniciado","Trinca no para-brisa registrada desde a WK47; amassado na tampa traseira","LDV 1/PI (Carlos Eduardo), Unidas","Solicitar a troca à Unidas; avaliar o amassado junto",0,""],
  [10,"Para-brisa com pequena trinca – TZL6G42","Sandoval Ferreira","2026-12-11","Média","Não iniciado","Pequena trinca no para-brisa e lente da lanterna traseira esquerda quebrada","Tucano 1/BA (João Paulo), Localiza","Acompanhar a trinca; trocar a lente e avaliar a troca do vidro",0,""],
  [11,"Para-brisa trincado – UWD1H82","Sandoval Ferreira","2026-12-04","Alta","Não iniciado","Para-brisa trincado no checklist da WK48","UDV 2 (Eduardo Oliveira), Unidas","Solicitar a troca à Unidas e agendar a execução",0,""],
  [12,"Avaliar disco, suspensão e temperatura alta – TYQ5C48","Sandoval Ferreira","2026-11-30","Alta","Não iniciado","Disco e suspensão pedem nova avaliação; temperatura alta constante relatada desde a WK46","Tucano 2/BA (Jeferson), Localiza","Levar à oficina, avaliar disco, suspensão e arrefecimento e registrar o resultado",0,"Cliente Siemens"],
  [13,"Ar-condicionado fraco e filtro de ar – UHS5E92","Sandoval Ferreira","2026-12-11","Média","Não iniciado","Condutor relatou que o veículo não gela e precisa trocar o filtro de ar (WK46)","Oitis 1/PI (Sandrelino Maciel)","Verificar o filtro e o sistema de ar-condicionado na próxima ida à oficina",0,""],
  [14,"Estepe extra que não cabe no carro – UVN2B79","Sandoval Ferreira","2026-12-11","Baixa","Não iniciado","O pneu extra (Maxtrek) não encaixa nos furos da roda; na WK48 estava na borracharia","Oitis 2/PI (Lennon Almeida)","Trocar por pneu compatível e controlar o estepe extra",0,""],
  [15,"Avarias administrativas e seguro – TXY8H30","Sandoval Ferreira","2026-12-11","Média","Não iniciado","Retrovisor/pisca direito quebrado e banco queimado (coberto pelo seguro); calota quebrada descontada do condutor","Baixa do Feijão/RN (Francisco Elinaldo)","Acionar o seguro e formalizar o desconto da calota ao condutor",0,"Estepes com sulco baixo seguem em acompanhamento"],
  [16,"Substituição por quilometragem (40.000 km) – TXY8H30","Tiago Sobreiro","2026-12-04","Alta","Acompanhamento","Veículo está com 40.199 km, acima do ponto de troca de 40.000 km","Baixa do Feijão/RN (Francisco Elinaldo), Localiza","Solicitar veículo substituto à Localiza, programar a entrega e a devolução do atual",0,"Cliente Siemens"],
  [17,"Estouro de contrato – UVN2B79 (R$ 4.712,50)","Tiago Sobreiro","2026-12-04","Alta","Acompanhamento","Saldo de km negativo (3.142 km): estouro previsto de R$ 4.712,50","Oitis 2/PI (Lennon Almeida), Localiza","Conferir o valor com a locadora e avaliar remanejamento ou aditivo de km antes do fechamento",4712.5,""],
  [18,"Estouro de contrato – NC7492D (R$ 3.048,00)","Tiago Sobreiro","2026-12-04","Alta","Acompanhamento","Saldo de km negativo (2.032 km): estouro previsto de R$ 3.048,00","Dolores 2/MEX (Mateus Gomes), Localiza","Conferir o valor com a locadora e avaliar remanejamento ou aditivo de km antes do fechamento",3048.0,"Cliente Nordex"],
  [19,"Estouro de contrato – UVN9J75 (R$ 2.538,33)","Tiago Sobreiro","2026-12-04","Alta","Acompanhamento","Saldo de km negativo (2.538 km): estouro previsto de R$ 2.538,33","LDV 1/PI (Carlos Eduardo), Unidas","Conferir o valor com a locadora e avaliar remanejamento ou aditivo de km antes do fechamento",2538.33,""],
  [20,"Estouro de contrato – UHS5E92 (R$ 367,00)","Tiago Sobreiro","2026-12-11","Média","Acompanhamento","Saldo de km negativo (245 km): estouro previsto de R$ 367,00","Oitis 1/PI (Sandrelino Maciel), Localiza","Conferir o valor com a locadora e avaliar remanejamento ou aditivo de km antes do fechamento",367.0,""],
  [21,"Estouro de contrato – UVN9J44 (R$ 133,33)","Tiago Sobreiro","2026-12-11","Média","Acompanhamento","Saldo de km negativo (133 km): estouro previsto de R$ 133,33","LDV 2/PI (Samuel Santos), Unidas","Conferir o valor com a locadora e avaliar remanejamento ou aditivo de km antes do fechamento",133.33,""],
  [22,"Estouro de contrato – UWD1H88 (R$ 121,50)","Tiago Sobreiro","2026-12-11","Média","Acompanhamento","Saldo de km negativo (81 km): estouro previsto de R$ 121,50","São Vitor 2/BA (Vitor Hugo), Unidas","Conferir o valor com a locadora e avaliar remanejamento ou aditivo de km antes do fechamento",121.5,""]];

const FROTA_SEMENTE_ROTINA = [[1, "Uso do final de semana (conferir)", "Sandoval Ferreira", "Semanal", "Segunda", ""], [2, "Checklist de campo (registro de ocorrências)", "Sandoval Ferreira", "Semanal", "Segunda", ""], [3, "Acompanhamento de campo", "Sandoval Ferreira", "Semanal", "Terça", ""], [4, "Plano de ação (manutenção e seguros)", "Sandoval Ferreira", "Semanal", "Segunda", ""], [5, "Controle e compras (pneus e estepes)", "Sandoval Ferreira", "Semanal", "Quarta", ""], [6, "Bloqueios de final de semana (liberação de uso)", "Sandoval Ferreira", "Semanal", "Sexta", ""], [7, "Supervisão do setor de frotas", "João Diniz", "Semanal", "Segunda", ""], [8, "Envios de materiais", "João Diniz", "Semanal", "Terça", ""], [9, "Compras de passagens (mob/desmob)", "João Diniz", "Semanal", "Quarta", ""], [10, "Plataformas e carrocinhas", "João Diniz", "Semanal", "Terça", ""], [11, "Reservas de veículos", "Tiago Sobreiro", "Semanal", "Segunda", ""], [12, "Tratativas com locadoras (Unidas e Localiza)", "Tiago Sobreiro", "Semanal", "Terça", ""], [13, "Boletos e multas (enviar por e-mail)", "Tiago Sobreiro", "Semanal", "Quarta", ""], [14, "Reabastecimento de combustíveis (Ticket-Log)", "Tiago Sobreiro", "Semanal", "Segunda", ""], [15, "Combustíveis México (reembolso)", "Tiago Sobreiro", "Semanal", "Sexta", "Toda sexta-feira. Anotações: recibo/NF do posto, hodômetro antes e depois, bomba e combustível, envio por e-mail."], [16, "Suporte aos bloqueios (finais de semana)", "Tiago Sobreiro", "Semanal", "Sexta", ""], [17, "Conferir avarias abertas por placa", "Robson Lins", "Semanal", "Segunda", ""], [18, "Acompanhar manutenções preventivas agendadas", "Robson Lins", "Semanal", "Terça", ""]];
