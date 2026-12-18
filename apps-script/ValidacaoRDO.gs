/* ===========================================================================
   VALIDAÇÃO DO RDO PELO LÍDER DE HUB  (v1.22.0 — 17/12/2026; stand-by v1.25.0; stop-work v1.26.0)
   ---------------------------------------------------------------------------
   No Status RDO, cada RDO novo ganha o botão "Validar". Só valida quem:
     1. tem "Líder de HUB" na coluna FUNÇÃO da MINI MASTER; e
     2. é o SUPERVISOR do parque daquele RDO no card da Reunião Diária
        (campo Supervisor do card, lido da API pública da RD).
   Ninguém mais valida, nem ADMIN nem DIRETORIA (decisão de 17/12/2026).
   Exceção (18/12/2026): quem está em RDO_VALIDA_TODOS (matrícula 166, Robson)
   decide os RDOs de TODOS os parques.

   Decisões (v1.25.0 e v1.26.0 — 18/12/2026), sem motivo escrito (o botão já diz):
     VALIDAR (verde) · STAND-BY (laranja) · STOP-WORK EW e STOP-WORK CLIENTE (vermelho).
   Sem decisão = aguardando (amarelo). A coluna "validado" guarda SIM, STANDBY,
   STOP_EW ou STOP_CLIENTE. A coluna "motivo" ficou de registros antigos.

   Unidade = um RDO (a linha da aba Relatorios, pelo ID "AAAAMMDD-HHMMSS-MAT").
   Um parque pode mandar mais de um RDO no mesmo dia (turbinas diferentes ou
   RDO sobrescrito), por isso não é por parque + dia como no EHS.

   "Novos" = RDOs enviados a partir de RDO_VALID_INICIO (data que está no ID).
   Os anteriores não têm validação e não ganham indicador na Reunião Diária.

   Onde fica: aba RDO_VALIDACOES da planilha do PORTAL (nasce sozinha). A
   planilha do RDO é de outro setor e não recebe escrita nossa. Uma linha por
   RDO validado; desfazer apaga a linha; o LOG guarda o histórico.

   A Reunião Diária lê por GET (?acao=rdoValidacoes): só ID, data e parque dos
   últimos 21 dias + a data de início. Não sai nome nem matrícula.

   Propriedade opcional do script:
     RDO_VALID_INICIO  aaaa-mm-dd (padrão: RDO_VALID_INICIO_PADRAO abaixo)

   Teste no editor: testarValidacaoRdo()  (mostra os Líderes de HUB achados e
   os parques de cada um, sem gravar nada).
   =========================================================================== */

const ABA_RDO_VALID = 'RDO_VALIDACOES';
const COLUNAS_RDO_VALID = ['id_rdo', 'data', 'parque', 'validado', 'matricula', 'nome', 'validado_em', 'motivo'];
const RDO_VALIDA_TODOS = ['166'];             // decidem os RDOs de todos os parques
const RDO_DECISOES = ['SIM', 'STANDBY', 'STOP_EW', 'STOP_CLIENTE'];
const RDO_VALID_INICIO_PADRAO = '2026-12-18';
const RDO_VALID_DIAS_PUBLICO = 21;
const RDO_VALID_CACHE_PUB = 'rdo_validacoes_pub_v1';

/* API pública da Reunião Diária (a mesma que a página da RD lê). Só leitura. */
const RD_API_URL = 'https://script.google.com/macros/s/AKfycbwIsF277Wg6QTnUDVU019h5QDzowR3ShJEdBVeNixVmWM8b_Wp-chTO0dNrcV3FVmY/exec';
const RD_SUP_CACHE = 'rd_supervisores_v1';
const RD_SUP_RESERVA = 'RD_SUPERVISORES_ULTIMO';   // última leitura boa, nas Propriedades
const LIDERES_HUB_CACHE = 'minimaster_lideres_hub_v1';

/* Mesmos apelidos que a RD usa (PARK_NAME_ALIAS_GROUPS no dashboard): o card
   tem um nome e a equipe preenche o RDO com outro. */
const RD_ALIAS_PARQUE = [
  ['oitis 1', 'oitis mcu 1'],
  ['oitis 2', 'oitis mcu 2'],
  ['uniao dos ventos 1', 'udv 1'],
  ['uniao dos ventos 2', 'udv 2']
];


/* ---------------------------------------------------------------- datas */

function rdoValidInicio_() {
  const v = String(prop_('RDO_VALID_INICIO', '') || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : RDO_VALID_INICIO_PADRAO;
}

/** "20261217-063450-279" -> "2026-12-17" (dia em que o RDO foi ENVIADO). */
function dataDoIdRdo_(id) {
  const m = String(id || '').match(/^(\d{4})(\d{2})(\d{2})-/);
  return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
}

function rdoEhNovo_(id) {
  const d = dataDoIdRdo_(id);
  return !!d && d >= rdoValidInicio_();
}


/* ------------------------------------------------- parque e supervisor (RD) */

/** Mesma normalização da RD: "OITIS MCU - EQ. 2" e "OITIS MCU 2" -> "oitis mcu 2". */
function chaveParqueRdValid_(t) {
  return String(t == null ? '' : t)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\/.*/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/ (?:eq|equipe) (\d+)$/, ' $1');
}

/** -> { chaveParque: { nome: 'NOME NO CARD', sup: ['Supervisor', ...] } } */
function supervisoresPorParque_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(RD_SUP_CACHE);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  let mapa;
  try {
    const d = rdApiDados_();   // PercentuaisRDO.gs: uma leitura por execução
    if (!Array.isArray(d.parques)) throw new Error('RD sem a lista de parques');
    mapa = {};
    d.parques.forEach(function (p) {
      if (!p || p.Placeholder === true || String(p.Placeholder).toLowerCase() === 'true') return;
      const nome = String(p.NomeParque || '').replace(/\s+/g, ' ').trim();
      const sup = String(p.Supervisor || '').replace(/\s+/g, ' ').trim();
      // "TROCA · ..." e "TÉCNICO · ..." são cards auxiliares, não parques.
      if (!nome || !sup || /^(troca|tecnico)\b/.test(chaveTexto_(nome))) return;
      const k = chaveParqueRdValid_(nome);
      if (!k) return;
      const item = mapa[k] || (mapa[k] = { nome: nome, sup: [] });
      if (item.sup.map(chaveTexto_).indexOf(chaveTexto_(sup)) === -1) item.sup.push(sup);
    });
    if (!Object.keys(mapa).length) throw new Error('RD sem parque com supervisor');
    try { PropertiesService.getScriptProperties().setProperty(RD_SUP_RESERVA, JSON.stringify(mapa)); } catch (e) { /* grande demais: segue */ }
  } catch (erro) {
    // RD fora do ar: usa a última leitura boa, para o botão não sumir.
    const reserva = PropertiesService.getScriptProperties().getProperty(RD_SUP_RESERVA);
    if (!reserva) throw new Error('Não deu para ler a Reunião Diária: ' + erro.message);
    mapa = JSON.parse(reserva);
  }
  try { cache.put(RD_SUP_CACHE, JSON.stringify(mapa), 600); } catch (e) { /* sem cache */ }
  return mapa;
}

/** Parque do RDO ("SÃO VITOR 1") -> item do card da RD, ou null. */
function cardDoParqueRdo_(parqueRdo, mapa) {
  const k = chaveParqueRdValid_(parqueRdo);
  if (!k) return null;
  if (mapa[k]) return mapa[k];
  const grupo = RD_ALIAS_PARQUE.filter(function (g) { return g.indexOf(k) > -1; })[0];
  if (grupo) {
    for (let i = 0; i < grupo.length; i++) if (mapa[grupo[i]]) return mapa[grupo[i]];
  }
  // Card sem número de equipe ("SANTO AGOSTINHO") vale para "SANTO AGOSTINHO 1".
  const semNum = k.replace(/ \d+$/, '');
  if (semNum !== k && mapa[semNum]) return mapa[semNum];
  return null;
}


/* ------------------------------------------------------ Líder de HUB (MINI MASTER) */

const PALAVRAS_SOLTAS_NOME = ['de', 'da', 'do', 'das', 'dos', 'e'];
function partesDoNome_(t) {
  return chaveTexto_(t).replace(/[^a-z ]/g, ' ').split(/\s+/)
    .filter(function (w) { return w && PALAVRAS_SOLTAS_NOME.indexOf(w) === -1; });
}

/** "Evair Sampaio" (RD) é a mesma pessoa que "EVAIR SAMPAIO DE SOUSA" (MINI MASTER)?
 *  Todas as partes do nome da RD têm de estar no nome completo, e:
 *   - o primeiro nome é igual; ou
 *   - a RD usa pelo menos 2 nomes (ex.: "Evair Sampaio" = "FRANCISCO EVAIR SAMPAIO SILVA",
 *     quem é chamado pelo nome do meio). 17/12/2026. */
function mesmaPessoa_(nomeRd, nomeCompleto) {
  const a = partesDoNome_(nomeRd), b = partesDoNome_(nomeCompleto);
  if (!a.length || !b.length) return false;
  if (a[0] !== b[0] && a.length < 2) return false;
  return a.every(function (w) { return b.indexOf(w) > -1; });
}

/** -> [{ matricula, nome }] de quem tem "Líder de HUB" na FUNÇÃO da MINI MASTER. */
function lideresDeHub_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(LIDERES_HUB_CACHE);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  const aba = abaMiniMaster_();
  const ultima = aba.getLastRow(), ultCol = aba.getLastColumn();
  if (ultima < 2) return [];
  const dados = aba.getRange(1, 1, ultima, ultCol).getDisplayValues();
  const cab = dados[0].map(chaveTexto_);
  const iFun = cab.findIndex(function (c) { return /^funcao/.test(c); });
  if (iFun < 0) throw new Error('MINI MASTER sem a coluna FUNÇÃO no cabeçalho.');

  const lista = [];
  dados.slice(1).forEach(function (l) {
    const mat = soNumero_(l[0]);
    const nome = String(l[1] || '').replace(/\s+/g, ' ').trim();
    if (!mat || !nome) return;
    if (chaveTexto_(l[iFun]).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').indexOf('lider de hub') === -1) return;
    lista.push({ matricula: mat, nome: nome });
  });
  try { cache.put(LIDERES_HUB_CACHE, JSON.stringify(lista), 600); } catch (e) { /* sem cache */ }
  return lista;
}

function liderDeHub_(matricula) {
  const m = soNumero_(matricula);
  return lideresDeHub_().filter(function (x) { return x.matricula === m; })[0] || null;
}

/** O líder é supervisor do parque deste RDO na Reunião Diária? */
function liderResponde_(lider, parqueRdo, mapaSup) {
  if (!lider) return false;
  const card = cardDoParqueRdo_(parqueRdo, mapaSup);
  return !!card && card.sup.some(function (s) { return mesmaPessoa_(s, lider.nome); });
}

/** Nomes dos cards da RD em que o líder aparece como supervisor. */
function parquesDoLider_(lider, mapaSup) {
  if (!lider) return [];
  return Object.keys(mapaSup)
    .filter(function (k) { return mapaSup[k].sup.some(function (s) { return mesmaPessoa_(s, lider.nome); }); })
    .map(function (k) { return mapaSup[k].nome; })
    .sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
}


/* --------------------------------------------------------------- a aba */

function abaRdoValid_(criar) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(ABA_RDO_VALID);
  if (!aba && criar) {
    aba = ss.insertSheet(ABA_RDO_VALID);
    aba.getRange(1, 1, 1, COLUNAS_RDO_VALID.length).setValues([COLUNAS_RDO_VALID]).setFontWeight('bold');
    aba.setFrozenRows(1);
    // ID e data como texto: sem isso o Sheets converte "2026-12-17" em Date
    aba.getRange('A:B').setNumberFormat('@');
  }
  // Aba criada antes da v1.25.0 não tem a coluna "motivo" no cabeçalho.
  if (aba && criar && aba.getLastColumn() < COLUNAS_RDO_VALID.length) {
    aba.getRange(1, COLUNAS_RDO_VALID.length).setValue(COLUNAS_RDO_VALID[COLUNAS_RDO_VALID.length - 1]).setFontWeight('bold');
  }
  return aba;
}

function validaTodosRdo_(matricula) {
  return RDO_VALIDA_TODOS.indexOf(soNumero_(matricula)) > -1;
}

/** -> { id: { decisao: (uma de RDO_DECISOES), data, parque, matricula, nome, em, motivo } } */
function lerValidacoesRdo_() {
  const aba = abaRdoValid_(false);
  const mapa = {};
  if (!aba || aba.getLastRow() < 2) return mapa;
  aba.getRange(2, 1, aba.getLastRow() - 1, COLUNAS_RDO_VALID.length).getDisplayValues()
    .forEach(function (l) {
      const id = String(l[0]).trim();
      const decisao = String(l[3]).trim().toUpperCase();
      if (!id || RDO_DECISOES.indexOf(decisao) === -1) return;
      mapa[id] = { decisao: decisao, data: String(l[1]), parque: String(l[2]), matricula: String(l[4]).replace(/^'/, ''),
                   nome: String(l[5]), em: String(l[6]), motivo: String(l[7] || '') };
    });
  return mapa;
}


/* ------------------------------------------------- encaixe no Status RDO */

/** Acrescenta em cada relatório: novo, decisao {tipo, nome, em} (validado/standby
 *  continuam para quem já lia) e podeValidar. Chamado pelo acaoRdoStatus_. Falha aqui não derruba a tela: volta sem botão. */
function anotarValidacaoRdo_(relatorios, matricula) {
  const todos = validaTodosRdo_(matricula);
  const info = { inicio: rdoValidInicio_(), souLider: false, todos: todos, meusParques: [], erro: '' };
  let valid = {}, lider = null, mapaSup = {};
  try { valid = lerValidacoesRdo_(); } catch (e) { info.erro = 'validações: ' + e.message; }
  if (!todos) {
    try {
      lider = liderDeHub_(matricula);
      if (lider) mapaSup = supervisoresPorParque_();
    } catch (e) { info.erro = e.message; lider = null; }
  }

  info.souLider = !!lider;
  info.meusParques = parquesDoLider_(lider, mapaSup);
  relatorios.forEach(function (r) {
    r.novo = rdoEhNovo_(r.id);
    const v = r.id ? valid[r.id] : null;
    r.decisao = v ? { tipo: v.decisao, nome: v.nome, em: v.em } : null;
    r.validado = v && v.decisao === 'SIM' ? { nome: v.nome, em: v.em } : null;
    r.standby = v && v.decisao === 'STANDBY' ? { nome: v.nome, em: v.em } : null;
    r.podeValidar = r.novo && (todos || liderResponde_(lider, r.parque, mapaSup));
  });
  return info;
}


/* ---------------------------------------------------------- validar / desfazer */

/** { id, valor: 'SIM' | 'STANDBY' | 'STOP_EW' | 'STOP_CLIENTE' | '' } -> { ok, id, decisao, validado, standby } ;
 *  valor vazio = desfazer. */
function acaoRdoValidar_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { ok: false, motivo: 'SESSAO' };

  const id = String(p.id || '').trim();
  const valor = String(p.valor || '').toUpperCase();
  if (!id || (valor && RDO_DECISOES.indexOf(valor) === -1)) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  if (!rdoEhNovo_(id)) return { ok: false, motivo: 'RDO_ANTIGO' };

  // Data e parque vêm da planilha do RDO, não do navegador.
  let rdo;
  try {
    rdo = lerRDO_().filter(function (r) { return r.id === id; })[0];
  } catch (e) {
    return { ok: false, motivo: 'RDO_INDISPONIVEL', detalhe: e.message };
  }
  if (!rdo) return { ok: false, motivo: 'RDO_NAO_ENCONTRADO' };

  let quem;
  if (validaTodosRdo_(matricula)) {
    const u = acharPorMatricula_(abaUsuarios_(), matricula);
    quem = { matricula: soNumero_(matricula), nome: String((u && u.dados && u.dados.nome) || ('matrícula ' + matricula)) };
  } else {
    quem = liderDeHub_(matricula);
    if (!quem) return { ok: false, motivo: 'SO_LIDER_HUB' };
    let mapaSup;
    try { mapaSup = supervisoresPorParque_(); } catch (e) { return { ok: false, motivo: 'RD_INDISPONIVEL', detalhe: e.message }; }
    if (!liderResponde_(quem, rdo.parque, mapaSup)) return { ok: false, motivo: 'OUTRO_SUPERVISOR' };
  }

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = abaRdoValid_(true);
    let linha = -1;
    if (aba.getLastRow() >= 2) {
      const ids = aba.getRange(2, 1, aba.getLastRow() - 1, 1).getDisplayValues();
      for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) { linha = i + 2; break; }
    }
    const agora = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm');
    const nova = [id, rdo.data, rdo.parque, valor, "'" + matricula, quem.nome, agora, ''];
    if (!valor) {
      if (linha > -1) aba.deleteRow(linha);
    } else if (linha > -1) {
      aba.getRange(linha, 1, 1, nova.length).setValues([nova]);
    } else {
      aba.appendRow(nova);
    }
    CacheService.getScriptCache().remove(RDO_VALID_CACHE_PUB);
    registrar_(matricula, 'RDO_VALIDAR', 'OK', id + ' | ' + rdo.parque + ' | ' + (valor || 'DESFEITO'));
    return { ok: true, id: id,
             decisao: valor ? { tipo: valor, nome: quem.nome, em: agora } : null,
             validado: valor === 'SIM' ? { nome: quem.nome, em: agora } : null,
             standby: valor === 'STANDBY' ? { nome: quem.nome, em: agora } : null };
  } finally {
    trava.releaseLock();
  }
}


/* --------------------------------------------- leitura pública (Reunião Diária) */

function rdoValidacoesPublico_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(RDO_VALID_CACHE_PUB);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  const limite = new Date();
  limite.setDate(limite.getDate() - RDO_VALID_DIAS_PUBLICO);
  const limiteIso = Utilities.formatDate(limite, Session.getScriptTimeZone(), 'yyyy-MM-dd');

  // "validacoes" continua só com os SIM (a Reunião Diária antiga lê só ela);
  // "standby", "stopEw" e "stopCliente" são as outras decisões. Sem nome nem matrícula.
  const mapa = lerValidacoesRdo_();
  const recentes = Object.keys(mapa).filter(function (id) { return dataDoIdRdo_(id) >= limiteIso; });
  const daDecisao = function (d) {
    return recentes.filter(function (id) { return mapa[id].decisao === d; })
      .map(function (id) { return { id: id, data: mapa[id].data, parque: mapa[id].parque }; });
  };

  const r = { ok: true, desde: rdoValidInicio_(), validacoes: daDecisao('SIM'), standby: daDecisao('STANDBY'),
              stopEw: daDecisao('STOP_EW'), stopCliente: daDecisao('STOP_CLIENTE') };
  try { cache.put(RDO_VALID_CACHE_PUB, JSON.stringify(r), 60); } catch (e) { /* sem cache */ }
  return r;
}

function rdoValidacoesResposta_() {
  let r;
  try { r = rdoValidacoesPublico_(); } catch (erro) { r = { ok: false, motivo: 'ERRO_INTERNO' }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}


/* ------------------------------------------------------------------ teste */

/** Rodar no editor. Não grava nada: mostra quem pode validar e o quê. */
function testarValidacaoRdo() {
  CacheService.getScriptCache().removeAll([LIDERES_HUB_CACHE, RD_SUP_CACHE, RDO_VALID_CACHE_PUB]);
  Logger.log('Início das validações (RDOs enviados a partir de): ' + rdoValidInicio_());
  const lideres = lideresDeHub_();
  Logger.log('Líderes de HUB na MINI MASTER: ' + lideres.length);
  const mapa = supervisoresPorParque_();
  lideres.forEach(function (l) {
    const ps = parquesDoLider_(l, mapa);
    Logger.log('  ' + l.matricula + ' ' + l.nome + ' -> ' + (ps.length ? ps.join(', ') : 'NENHUM parque na RD com esse nome de supervisor'));
  });
  const semLider = Object.keys(mapa).filter(function (k) {
    return !lideres.some(function (l) { return mapa[k].sup.some(function (s) { return mesmaPessoa_(s, l.nome); }); });
  }).map(function (k) { return mapa[k].nome + ' (' + mapa[k].sup.join(' / ') + ')'; });
  if (semLider.length) Logger.log('Parques da RD cujo supervisor NÃO é Líder de HUB: ' + semLider.join('; '));
  const gravadas = lerValidacoesRdo_();
  const porTipo = {};
  Object.keys(gravadas).forEach(function (k) { porTipo[gravadas[k].decisao] = (porTipo[gravadas[k].decisao] || 0) + 1; });
  Logger.log('Decisões gravadas: ' + Object.keys(gravadas).length + ' ' + JSON.stringify(porTipo));
  Logger.log('Decidem todos os parques: ' + RDO_VALIDA_TODOS.join(', '));
}
