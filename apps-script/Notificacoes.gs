/**
 * ============================================================================
 * NOTIFICAÇÕES DO PORTAL (sino no topo) — v1.18.0, 14/12/2026
 * Cole como novo arquivo (Arquivo > + > Script, nome "Notificacoes") no projeto
 * do portal (Apps Script "Supervisorio"). Usa do Codigo.gs: validarSessao_,
 * abaUsuarios_, acharPorMatricula_ e registrar_.
 *
 * Central única de avisos. Qualquer módulo pode avisar alguém chamando
 * notificar_() ou, melhor, notifSincronizar_() (ver abaixo). A tela é o sino
 * (assets/notificacoes.js), que aparece no portal e nos módulos.
 *
 * Aba NOTIFICACOES (planilha do portal), criada sozinha na primeira vez:
 *   id | criado_em | atualizado_em | modulo | chave | para_tipo | para |
 *   titulo | texto | link | nivel | resolvida_em | lidas
 *
 *   para_tipo  MATRICULA (para = '166' ou '166,9001'), SETOR (para = 'SEGURANCA'),
 *              PERFIL (para = 'ADMIN'), TODOS, ou VARIOS
 *              (para = 'SETOR:COORDENACAO;MATRICULA:166': quem cai em mais de um
 *              recebe uma vez só)
 *   nivel      acao (tem algo para você fazer), alerta (bloqueio/atraso), info
 *   chave      identifica o aviso dentro do módulo. Enquanto a mesma chave
 *              estiver aberta, um aviso novo ATUALIZA o antigo em vez de criar
 *              outro (o sino não lota). Se o texto mudar, volta a "não lido".
 *   resolvida  aviso resolvido sai do contador, mas fica visível por 7 dias
 *              no sino (riscado) e é apagado da aba depois de 60 dias.
 *   lidas      matrículas que já leram, separadas por vírgula.
 *
 * QUEM É DE QUAL SETOR
 *   Vem do campo "setor" do cadastro (aba USUARIOS), comparado com as palavras
 *   de NOTIF_SETORES. Para incluir alguém num setor sem mexer no cadastro,
 *   crie a propriedade do script NOTIF_SETORES_EXTRA com um JSON, por exemplo:
 *     {"SEGURANCA":["9006"],"COORDENACAO":["166","9001"]}
 *   Rode testarNotificacoes() para ver quem cai em cada setor.
 * ============================================================================
 */

const ABA_NOTIF = 'NOTIFICACOES';
const COLUNAS_NOTIF = ['id', 'criado_em', 'atualizado_em', 'modulo', 'chave', 'para_tipo', 'para',
                       'titulo', 'texto', 'link', 'nivel', 'resolvida_em', 'lidas'];
const NOTIF_DIAS_RESOLVIDA_VISIVEL = 7;
const NOTIF_DIAS_GUARDAR = 60;
const NOTIF_MAX_LISTA = 80;

/* Palavras do campo "setor" que colocam a pessoa em cada setor (sem acento,
   maiúsculas, palavra inteira). Acrescente variações aqui se alguém não cair. */
const NOTIF_SETORES = {
  COORDENACAO: { nome: 'Coordenação', palavras: ['COORDENACAO', 'COORDENADOR', 'OPERACOES', 'OPERACAO', 'DIRETORIA', 'GESTAO'] },
  RH:          { nome: 'RH',          palavras: ['RH', 'DP', 'RECURSOS HUMANOS', 'DEPARTAMENTO PESSOAL', 'PESSOAL'] },
  SEGURANCA:   { nome: 'Segurança',   palavras: ['SEGURANCA', 'EHS', 'SST', 'SESMT', 'QSMS', 'MEIO AMBIENTE'] },
  LOGISTICA:   { nome: 'Logística',   palavras: ['LOGISTICA', 'SUPRIMENTOS', 'COMPRAS'] },
  ALMOXARIFADO: { nome: 'Almoxarifado', palavras: ['ALMOXARIFADO', 'ESTOQUE'] },   // prévia v1.22.0: saiu da Logística
  FROTA:       { nome: 'Frota',       palavras: ['FROTA', 'TRANSPORTE'] }
};


/* ===========================================================================
   AÇÕES (chamadas pelo doPost do Codigo.gs)
   =========================================================================== */

/* Valem para os dois sinos: o do Portal manda { token }; o da Ferramenta de Campo
   (sino.js do repositório Claude) manda { tokenCampo } e vê só o que é da matrícula. */

/** { } -> { ok, naoLidas, abertas } — o sino confere o contador por aqui. */
function acaoNotifResumo_(p) {
  const eu = notifQuemPediu_(p);
  if (eu.motivo) return { ok: false, motivo: eu.motivo };
  const cache = CacheService.getScriptCache();
  const chave = 'notifres_' + notifVersao_() + '_' + (eu.campo ? 'campo_' : '') + eu.matricula;
  const guardado = cache.get(chave);
  if (guardado) return JSON.parse(guardado);
  let naoLidas = 0, abertas = 0;
  notifDoUsuario_(eu).forEach(function (n) {
    if (n.resolvida) return;
    abertas++;
    if (!n.lida) naoLidas++;
  });
  const r = { ok: true, naoLidas: naoLidas, abertas: abertas };
  cache.put(chave, JSON.stringify(r), 120);
  return r;
}

/** { } -> { ok, itens:[{id, quando, modulo, titulo, texto, link, nivel, lida, resolvida}] } */
function acaoNotifListar_(p) {
  const eu = notifQuemPediu_(p);
  if (eu.motivo) return { ok: false, motivo: eu.motivo };
  const itens = notifDoUsuario_(eu)
    .sort(function (a, b) {
      if (a.resolvida !== b.resolvida) return a.resolvida ? 1 : -1;   // abertas primeiro
      return b.quando < a.quando ? -1 : b.quando > a.quando ? 1 : 0;
    })
    .slice(0, NOTIF_MAX_LISTA);
  return { ok: true, itens: itens, setores: eu.setores };
}

/** { ids:[...] } ou { todas:true } -> { ok, marcadas } */
function acaoNotifMarcarLidas_(p) {
  const eu = notifQuemPediu_(p);
  if (eu.motivo) return { ok: false, motivo: eu.motivo };
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = notifAba_();
    const n = aba.getLastRow() - 1;
    if (n < 1) return { ok: true, marcadas: 0 };
    const dados = aba.getRange(2, 1, n, COLUNAS_NOTIF.length).getValues();
    const iId = COLUNAS_NOTIF.indexOf('id'), iLidas = COLUNAS_NOTIF.indexOf('lidas');
    const alvo = {};
    (p.ids || []).forEach(function (id) { alvo[String(id)] = true; });
    let marcadas = 0;
    dados.forEach(function (l, i) {
      const reg = notifRegistro_(l);
      if (!p.todas && !alvo[String(reg.id)]) return;
      if (!notifEhPara_(reg, eu)) return;
      if (reg.lidasLista.indexOf(eu.matricula) > -1) return;
      reg.lidasLista.push(eu.matricula);
      aba.getRange(i + 2, iLidas + 1).setValue(reg.lidasLista.join(','));
      marcadas++;
    });
    if (marcadas) notifMudou_();
    return { ok: true, marcadas: marcadas };
  } finally {
    trava.releaseLock();
  }
}


/* ===========================================================================
   PARA OS OUTROS MÓDULOS
   Chame com a trava do script já pega (LockService.getScriptLock()), como os
   módulos já fazem ao gravar. As funções abaixo não pegam trava sozinhas.
   =========================================================================== */

/**
 * Deixa abertos exatamente os avisos de "desejados" cuja chave começa com
 * "prefixo": cria os novos, atualiza os que mudaram e resolve os que sumiram.
 * É o jeito mais simples de manter o sino certo: o módulo descreve como as
 * coisas estão agora e esta função acerta a aba.
 *   desejados: [{ chave, para_tipo, para, titulo, texto, link, nivel }]
 */
function notifSincronizar_(modulo, prefixo, desejados) {
  notifAplicar_(modulo, function (chave) { return chave.indexOf(prefixo) === 0; }, desejados);
}

/** Um aviso solto (ex.: "fulano recusou"). Mesma chave aberta = atualiza. */
function notificar_(modulo, d) {
  notifAplicar_(modulo, function (chave) { return chave === d.chave; }, [d]);
}

/** Resolve todos os avisos abertos cuja chave começa com o prefixo. */
function notifResolver_(prefixo) {
  notifSincronizar_('', prefixo, []);
}

function notifAplicar_(modulo, pertence, desejados) {
  const aba = notifAba_();
  const n = aba.getLastRow() - 1;
  const dados = n > 0 ? aba.getRange(2, 1, n, COLUNAS_NOTIF.length).getValues() : [];
  const agora = new Date();
  const querido = {};
  desejados.forEach(function (d) { querido[d.chave] = d; });
  const col = function (nome) { return COLUNAS_NOTIF.indexOf(nome); };
  let mudou = false;

  dados.forEach(function (l, i) {
    const chave = String(l[col('chave')]);
    if (!pertence(chave) || l[col('resolvida_em')]) return;
    const d = querido[chave];
    const linha = i + 2;
    if (!d) {                                             // não está mais pendente
      aba.getRange(linha, col('resolvida_em') + 1).setValue(agora);
      mudou = true;
      return;
    }
    delete querido[chave];
    const novo = [d.para_tipo, String(d.para || ''), d.titulo, d.texto || '', d.link || '', d.nivel || 'acao'];
    const velho = [l[col('para_tipo')], String(l[col('para')]), l[col('titulo')], l[col('texto')], l[col('link')], l[col('nivel')]];
    if (JSON.stringify(novo) === JSON.stringify(velho)) return;
    aba.getRange(linha, col('para_tipo') + 1, 1, 6).setValues([novo]);
    aba.getRange(linha, col('atualizado_em') + 1).setValue(agora);
    if (novo[3] !== velho[3] || novo[2] !== velho[2]) aba.getRange(linha, col('lidas') + 1).setValue('');
    mudou = true;
  });

  const novos = Object.keys(querido).map(function (k) { return querido[k]; });
  if (novos.length) {
    let id = notifProximoId_(dados);
    const linhas = novos.map(function (d) {
      return [id++, agora, agora, modulo, d.chave, d.para_tipo, String(d.para || ''), d.titulo,
              d.texto || '', d.link || '', d.nivel || 'acao', '', ''];
    });
    aba.getRange(aba.getLastRow() + 1, 1, linhas.length, COLUNAS_NOTIF.length).setValues(linhas);
    mudou = true;
  }
  if (mudou) notifMudou_();
}

/** Apaga avisos resolvidos há mais de NOTIF_DIAS_GUARDAR dias. Rode 1x por dia. */
function notifLimpar_() {
  const aba = notifAba_();
  const n = aba.getLastRow() - 1;
  if (n < 1) return 0;
  const dados = aba.getRange(2, 1, n, COLUNAS_NOTIF.length).getValues();
  const limite = Date.now() - NOTIF_DIAS_GUARDAR * 86400000;
  const iRes = COLUNAS_NOTIF.indexOf('resolvida_em');
  const apagar = [];
  dados.forEach(function (l, i) {
    if (l[iRes] && new Date(l[iRes]).getTime() < limite) apagar.push(i + 2);
  });
  apagar.reverse().forEach(function (linha) { aba.deleteRow(linha); });
  if (apagar.length) notifMudou_();
  return apagar.length;
}

/** Setores (chaves de NOTIF_SETORES) de uma pessoa do cadastro. */
function notifSetoresDe_(matricula, setorTexto) {
  const norm = ' ' + notifNormalizar_(setorTexto) + ' ';
  const out = [];
  Object.keys(NOTIF_SETORES).forEach(function (k) {
    const bate = NOTIF_SETORES[k].palavras.some(function (w) { return norm.indexOf(' ' + w + ' ') > -1; });
    if (bate) out.push(k);
  });
  const extra = notifExtras_();
  Object.keys(extra).forEach(function (k) {
    if ((extra[k] || []).map(String).indexOf(String(matricula)) > -1 && out.indexOf(k) < 0) out.push(k);
  });
  return out;
}

function notifNormalizar_(t) {
  return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}


/* ===========================================================================
   TESTE (rode pelo editor)
   =========================================================================== */

/** Mostra em quais setores cada pessoa do cadastro cai e quantos avisos ela vê. */
function testarNotificacoes() {
  notifAba_();
  const aba = abaUsuarios_();
  const dados = aba.getDataRange().getValues();
  const cab = dados[0];
  const iM = cab.indexOf('matricula'), iN = cab.indexOf('nome'), iS = cab.indexOf('setor'), iP = cab.indexOf('perfil');
  const porSetor = {};
  Object.keys(NOTIF_SETORES).forEach(function (k) { porSetor[k] = []; });
  const semSetor = [];
  for (let l = 1; l < dados.length; l++) {
    const mat = String(dados[l][iM]).replace(/^'/, '').trim();
    if (!mat) continue;
    const s = notifSetoresDe_(mat, dados[l][iS]);
    if (!s.length) semSetor.push(mat + ' ' + dados[l][iN] + ' (setor: "' + dados[l][iS] + '")');
    s.forEach(function (k) { porSetor[k].push(mat + ' ' + dados[l][iN]); });
  }
  Object.keys(porSetor).forEach(function (k) {
    Logger.log('%s: %s', NOTIF_SETORES[k].nome, porSetor[k].join(' | ') || '(ninguém)');
  });
  Logger.log('Sem setor reconhecido (não recebem avisos de setor): %s', semSetor.join(' | ') || '(nenhum)');
}


/* ===========================================================================
   INTERNAS
   =========================================================================== */

function notifAba_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(ABA_NOTIF);
  if (!aba) {
    aba = ss.insertSheet(ABA_NOTIF);
    aba.getRange(1, 1, 1, COLUNAS_NOTIF.length).setValues([COLUNAS_NOTIF])
       .setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
    aba.setFrozenRows(1);
    aba.getRange('B:C').setNumberFormat('dd/mm/yyyy hh:mm');
    aba.getRange('L:L').setNumberFormat('dd/mm/yyyy hh:mm');
  }
  return aba;
}

/** Quem pediu, pelo login do Portal ou da Ferramenta de Campo -> pessoa ou { motivo }.
 *  Do campo vai sem perfil e sem setores: avisos de setor ficam só no Portal. */
function notifQuemPediu_(p) {
  if (!p.tokenCampo) return notifQuem_(p.token) || { motivo: 'SESSAO' };
  let t;
  try { t = tecnicoDoCampo_(p.tokenCampo); }   // MateriaisComprovantes.gs
  catch (e) { return { motivo: 'CAMPO_INDISPONIVEL' }; }
  if (!t) return { motivo: 'SESSAO_CAMPO' };
  return { matricula: String(t.mat), nome: t.nome, perfil: '', setor: '', setores: [], campo: true };
}

/** Quem está chamando: matrícula, perfil e setores. */
function notifQuem_(token) {
  const matricula = validarSessao_(token);
  if (!matricula) return null;
  let nome = 'Matrícula ' + matricula, perfil = '', setor = '';
  try {
    const u = acharPorMatricula_(abaUsuarios_(), matricula);
    if (u) { nome = u.dados.nome || nome; perfil = String(u.dados.perfil || '').toUpperCase(); setor = u.dados.setor || ''; }
  } catch (e) { /* sem cadastro legível: segue só com a matrícula */ }
  return { matricula: String(matricula), nome: nome, perfil: perfil, setor: setor,
           setores: notifSetoresDe_(matricula, setor) };
}

function notifRegistro_(l) {
  const o = {};
  COLUNAS_NOTIF.forEach(function (c, i) { o[c] = l[i]; });
  o.lidasLista = String(o.lidas || '').split(',').map(function (s) { return s.trim(); }).filter(String);
  return o;
}

function notifEhPara_(reg, eu) {
  const tipo = String(reg.para_tipo).toUpperCase();
  const para = String(reg.para).trim();
  if (tipo === 'TODOS') return true;
  if (tipo === 'MATRICULA') return para.split(',').map(function (s) { return s.trim(); }).indexOf(eu.matricula) > -1;
  if (tipo === 'PERFIL') return para.toUpperCase() === eu.perfil;
  if (tipo === 'SETOR') return eu.setores.indexOf(para.toUpperCase()) > -1;
  if (tipo === 'VARIOS') {   // para = "SETOR:COORDENACAO;MATRICULA:166,9001" — um aviso só, sem repetir
    return para.split(';').some(function (parte) {
      const i = parte.indexOf(':');
      return i > 0 && notifEhPara_({ para_tipo: parte.slice(0, i).trim(), para: parte.slice(i + 1).trim() }, eu);
    });
  }
  return false;
}

function notifDoUsuario_(eu) {
  const aba = notifAba_();
  const n = aba.getLastRow() - 1;
  if (n < 1) return [];
  const dados = aba.getRange(2, 1, n, COLUNAS_NOTIF.length).getValues();
  const limite = Date.now() - NOTIF_DIAS_RESOLVIDA_VISIVEL * 86400000;
  const out = [];
  dados.forEach(function (l) {
    const r = notifRegistro_(l);
    if (!r.id || !notifEhPara_(r, eu)) return;
    if (r.resolvida_em && new Date(r.resolvida_em).getTime() < limite) return;
    const quando = r.atualizado_em || r.criado_em;
    out.push({
      id: Number(r.id),
      quando: quando ? Utilities.formatDate(new Date(quando), 'America/Bahia', "yyyy-MM-dd'T'HH:mm") : '',
      modulo: String(r.modulo || ''),
      titulo: String(r.titulo || ''),
      texto: String(r.texto || ''),
      link: String(r.link || ''),
      nivel: String(r.nivel || 'info'),
      lida: r.lidasLista.indexOf(eu.matricula) > -1,
      resolvida: !!r.resolvida_em
    });
  });
  return out;
}

function notifProximoId_(dados) {
  return dados.reduce(function (m, l) { return Math.max(m, Number(l[0]) || 0); }, 0) + 1;
}

function notifExtras_() {
  try {
    return JSON.parse(PropertiesService.getScriptProperties().getProperty('NOTIF_SETORES_EXTRA') || '{}');
  } catch (e) { return {}; }
}

/* O resumo fica 2 min no cache. Qualquer mudança troca a "versão" e o cache
   antigo deixa de ser usado na hora. */
function notifVersao_() {
  return CacheService.getScriptCache().get('notif_versao') || '0';
}
function notifMudou_() {
  CacheService.getScriptCache().put('notif_versao', String(Date.now()), 21600);
}
