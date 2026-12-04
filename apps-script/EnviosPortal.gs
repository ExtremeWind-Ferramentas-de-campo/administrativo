/**
 * ============================================================================
 * ENVIOS DO PORTAL — situação de cada requisição da Solicitação de Materiais
 * (04/12/2026, pedido do Robson)
 *
 * Cole como mais um script no projeto do portal (nome "EnviosPortal"), acrescente
 * o encaixe no doGet do Codigo.gs e rode  configurarEnviosPortal()  uma vez.
 *
 * O QUE FAZ
 *  Grava, na própria planilha do portal, a situação de cada card do quadro de
 *  materiais e de cada requisição do almoxarifado ligada a ele:
 *   - aba ENVIOS_PORTAL: uma linha por requisição (situação atual);
 *   - aba ENVIOS_PORTAL_HIST: uma linha por mudança (quando, o quê, de → para).
 *  Um acionador a cada 10 minutos refaz a aba; só grava quando algo mudou.
 *  O dashboard "Envios Logísticos" (Painel Geral) lê esse resumo por
 *  GET ?acao=enviosPortal, que devolve só códigos, projeto, situação e datas.
 *
 * DE ONDE VEM CADA REQUISIÇÃO DE UM CARD
 *  - o próprio código do card (a planilha da Logística usa "PAINEL REQ-xxx-2026");
 *  - nomes dos anexos do card com REQ-nnn-ETA/EFE/MCO-aaaa;
 *  - pasta REQUISICOES PARA CARDS/ENVIADAS (RequisicoesCards.gs), que liga
 *    requisições (inclusive as numéricas, como 4124) ao card.
 *
 * NADA DISTO ALTERA CARDS, A PLANILHA DA LOGÍSTICA OU O DROPBOX: só lê e grava
 * nas duas abas acima.
 *
 * ENCAIXE NO Codigo.gs (dentro de doGet(e), junto dos outros "acao"):
 *   if (e && e.parameter && e.parameter.acao === 'enviosPortal') {
 *     let rp;
 *     try { rp = enviosPortalPublico_(); } catch (erro) { rp = { ok: false, motivo: 'ERRO_INTERNO' }; }
 *     return ContentService.createTextOutput(JSON.stringify(rp)).setMimeType(ContentService.MimeType.JSON);
 *   }
 * ============================================================================
 */

const EP_ABA = 'ENVIOS_PORTAL';
const EP_ABA_HIST = 'ENVIOS_PORTAL_HIST';
const EP_CACHE_PUB = 'envios_portal_pub_v1';
const EP_CACHE_SEG = 120;
const EP_COLUNAS = [
  'requisicao', 'tipo', 'card', 'card_id', 'projeto', 'coluna', 'status', 'status_final',
  'foto', 'foto_validada_em', 'assinatura', 'assinatura_em',
  'em_envio_desde', 'em_deslocamento_desde', 'concluido_em', 'cancelado_em',
  'ligacao', 'primeira_vez', 'atualizado_em'
];
const EP_COLUNAS_HIST = ['quando', 'requisicao', 'card', 'campo', 'de', 'para'];
/* mudanças nestes campos entram no histórico */
const EP_CAMPOS_HIST = ['status', 'foto', 'assinatura'];
const EP_NOME_COLUNA = {
  nova: 'Nova solicitação', separacao: 'Separação', envio: 'Envio (Logística)',
  deslocamento: 'Em deslocamento', concluido: 'Concluído', cancelado: 'Cancelado'
};
const EP_REQ_ANEXO = /(REQ|MCO)-(\d+)-(EFE|ETA|MCO)-(\d{4})/gi;


/* ===========================================================================
   INSTALAÇÃO
   =========================================================================== */

/** Rode uma vez: cria as abas, o acionador de 10 minutos e faz a primeira carga. */
function configurarEnviosPortal() {
  epAba_(EP_ABA, EP_COLUNAS);
  epAba_(EP_ABA_HIST, EP_COLUNAS_HIST);
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'atualizarEnviosPortal'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('atualizarEnviosPortal').timeBased().everyMinutes(10).create();
  const r = atualizarEnviosPortal();
  Logger.log('Envios do portal: acionador de 10 min criado. ' + JSON.stringify(r));
  return r;
}

function epAba_(nome, colunas) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(nome);
  if (!aba) aba = ss.insertSheet(nome);
  if (aba.getLastRow() === 0) {
    aba.getRange(1, 1, 1, colunas.length).setValues([colunas]).setFontWeight('bold');
    aba.setFrozenRows(1);
  }
  return aba;
}


/* ===========================================================================
   ATUALIZAÇÃO (acionador de 10 minutos)
   =========================================================================== */

function atualizarEnviosPortal() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) { Logger.log('Envios do portal: ocupado; fica para a próxima.'); return { ok: false, motivo: 'OCUPADO' }; }
  try {
    const agora = new Date();
    const agoraIso = agora.toISOString();
    const novos = epMontar_();
    const aba = epAba_(EP_ABA, EP_COLUNAS);
    const antes = epLerAba_(aba);

    // Carga inicial (aba vazia): a data em que cada card entrou na etapa atual é
    // desconhecida e fica em branco — o portal não guarda esse histórico.
    const cargaInicial = Object.keys(antes).length === 0;
    const DATA_DA_COLUNA = { envio: 'em_envio_desde', deslocamento: 'em_deslocamento_desde',
                             concluido: 'concluido_em', cancelado: 'cancelado_em' };
    const hist = [];
    let mudou = false;
    const linhas = novos.map(function (n) {
      const a = antes[n.requisicao + '|' + n.card_id];
      if (!a) {
        mudou = true;
        n.primeira_vez = agoraIso;
        if (!cargaInicial) hist.push([agora, n.requisicao, n.card, 'novo', '', n.status]);
      } else {
        n.primeira_vez = a.primeira_vez || '';
        EP_CAMPOS_HIST.forEach(function (c) {
          if (String(a[c] || '') !== String(n[c] || '')) hist.push([agora, n.requisicao, n.card, c, String(a[c] || ''), String(n[c] || '')]);
        });
        Object.keys(DATA_DA_COLUNA).forEach(function (col) { n[DATA_DA_COLUNA[col]] = a[DATA_DA_COLUNA[col]] || ''; });
      }
      // data da etapa = quando o card foi visto ENTRANDO nela (mudança de coluna ou requisição nova)
      const campoData = DATA_DA_COLUNA[n.coluna];
      if (campoData && !n[campoData] && ((a && String(a.coluna) !== n.coluna) || (!a && !cargaInicial))) n[campoData] = agoraIso;
      if (n.coluna === 'concluido' && !n.concluido_em && n.foto_validada_em) n.concluido_em = n.foto_validada_em;
      if (a && !mudou) {
        mudou = EP_COLUNAS.some(function (c) { return c !== 'atualizado_em' && String(a[c] == null ? '' : a[c]) !== String(n[c] == null ? '' : n[c]); });
      }
      return n;
    });
    const vistos = {};
    novos.forEach(function (n) { vistos[n.requisicao + '|' + n.card_id] = true; });
    Object.keys(antes).forEach(function (k) {
      if (!vistos[k]) { mudou = true; hist.push([agora, antes[k].requisicao, antes[k].card, 'removido', antes[k].status, '']); }
    });

    if (!mudou && !hist.length) return { ok: true, linhas: linhas.length, mudancas: 0 };

    linhas.forEach(function (n) { n.atualizado_em = agoraIso; });
    const valores = linhas.map(function (n) { return EP_COLUNAS.map(function (c) { return n[c] == null ? '' : String(n[c]); }); });
    if (aba.getLastRow() > 1) aba.getRange(2, 1, aba.getLastRow() - 1, EP_COLUNAS.length).clearContent();
    if (valores.length) {
      aba.getRange(2, 1, valores.length, EP_COLUNAS.length).setNumberFormat('@').setValues(valores);
    }
    if (hist.length) {
      const h = epAba_(EP_ABA_HIST, EP_COLUNAS_HIST);
      h.getRange(h.getLastRow() + 1, 1, hist.length, EP_COLUNAS_HIST.length).setValues(hist);
    }
    CacheService.getScriptCache().remove(EP_CACHE_PUB);
    return { ok: true, linhas: linhas.length, mudancas: hist.length };
  } catch (e) {
    registrar_('AUTOMACAO', 'ENVIOS_PORTAL', 'FALHA', String(e).slice(0, 300));
    throw e;
  } finally {
    trava.releaseLock();
  }
}

/** Lê a aba atual: chave "requisicao|card_id" -> objeto. */
function epLerAba_(aba) {
  const out = {};
  const dados = aba.getDataRange().getValues();
  if (dados.length < 2) return out;
  const cab = dados[0].map(String);
  for (let l = 1; l < dados.length; l++) {
    if (!dados[l][0]) continue;
    const o = {};
    cab.forEach(function (c, i) {
      const v = dados[l][i];
      o[c] = v instanceof Date ? v.toISOString() : v;
    });
    out[String(o.requisicao) + '|' + String(o.card_id)] = o;
  }
  return out;
}

/** Situação atual de cada requisição, a partir dos cards e das pastas do Dropbox. */
function epMontar_() {
  const dados = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_MAT_CARDS).getDataRange().getValues();
  const cards = [];
  for (let l = 1; l < dados.length; l++) {
    if (!dados[l][0]) continue;
    let c; try { c = JSON.parse(dados[l][4]); } catch (e) { continue; }
    if (!c || !c.code) continue;
    cards.push(c);
  }
  const porCodigo = {};
  cards.forEach(function (c) { porCodigo[String(c.code).toUpperCase()] = c; });

  // requisições ligadas a cada card
  const reqs = {};   // card.id -> { REQ: origem }
  const ligar = function (card, req, origem) {
    if (!card || !req) return;
    const id = String(card.id);
    if (!reqs[id]) reqs[id] = {};
    if (!reqs[id][req]) reqs[id][req] = origem;
  };
  cards.forEach(function (c) {
    ligar(c, String(c.code).toUpperCase(), 'card');
    (c.attachments || []).forEach(function (a) {
      String(a && a.name || '').replace(EP_REQ_ANEXO, function (m) { ligar(c, m.toUpperCase(), 'anexo'); return m; });
    });
  });
  let ligacoes = {};
  try { ligacoes = vasReqParaCard_(); } catch (e) { ligacoes = {}; }
  Object.keys(ligacoes).forEach(function (req) {
    ligar(porCodigo[String(ligacoes[req]).toUpperCase()], req.toUpperCase(), 'app');
  });

  // assinaturas das requisições (ValidacaoAssinaturas.gs): validada vale mais que pendente
  const assin = {};  // REQ -> { status, em }
  try {
    vasMontarLista_(true).forEach(function (x) {
      const atual = assin[x.req];
      const peso = { validado: 3, pendente: 2, recusado: 1 };
      if (!atual || (peso[x.status] || 0) > (peso[atual.status] || 0)
          || ((peso[x.status] || 0) === (peso[atual.status] || 0) && String(x.em) > String(atual.em))) {
        assin[x.req] = { status: x.status, em: x.em };
      }
    });
  } catch (e) { /* sem Dropbox: segue sem a coluna de assinatura */ }

  const out = [];
  cards.forEach(function (c) {
    const fotoDe = epFoto_(c);
    const coluna = String(c.columnId || '');
    const status = coluna === 'concluido'
      ? (c.finalStatus === 'pendente_assinatura' ? 'Concluído · pendente de assinatura' : 'Entregue')
      : (EP_NOME_COLUNA[coluna] || coluna);
    Object.keys(reqs[String(c.id)] || {}).sort().forEach(function (req) {
      const a = assin[req];
      out.push({
        requisicao: req,
        tipo: req === String(c.code).toUpperCase() ? 'card' : 'requisicao',
        card: String(c.code), card_id: String(c.id),
        projeto: String(c.projeto || ''),
        coluna: coluna, status: status, status_final: String(c.finalStatus || ''),
        foto: fotoDe.status, foto_validada_em: fotoDe.em,
        assinatura: a ? ({ validado: 'validada', pendente: 'pendente', recusado: 'recusada' }[a.status] || a.status) : '',
        assinatura_em: a ? String(a.em || '') : '',
        em_envio_desde: '', em_deslocamento_desde: '', concluido_em: '', cancelado_em: '',
        ligacao: reqs[String(c.id)][req]
      });
    });
  });
  return out;
}

/** Foto do comprovante (MateriaisComprovantes.gs) -> { status, em }. */
function epFoto_(card) {
  if (card.entregaValidada) return { status: 'validada', em: String(card.entregaValidada.em || '') };
  const comps = Array.isArray(card.comprovantes) ? card.comprovantes : [];
  if (comps.some(function (c) { return c && c.status === 'pendente'; })) return { status: 'pendente', em: '' };
  if (comps.length && comps[comps.length - 1].status === 'recusado') return { status: 'recusada', em: '' };
  return { status: '', em: '' };
}


/* ===========================================================================
   LEITURA PÚBLICA — GET ?acao=enviosPortal (dashboard Envios Logísticos)
   Só códigos, projeto, situação e datas: nenhum nome, matrícula ou anexo.
   =========================================================================== */

function enviosPortalPublico_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(EP_CACHE_PUB);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(EP_ABA);
  if (!aba) return { ok: false, motivo: 'NAO_CONFIGURADO' };
  const linhas = epLerAba_(aba);
  const campos = ['requisicao', 'tipo', 'card', 'projeto', 'coluna', 'status', 'foto', 'foto_validada_em',
                  'assinatura', 'assinatura_em', 'em_envio_desde', 'em_deslocamento_desde', 'concluido_em', 'cancelado_em'];
  let atualizado = '';
  const itens = Object.keys(linhas).map(function (k) {
    const o = linhas[k];
    if (String(o.atualizado_em) > atualizado) atualizado = String(o.atualizado_em);
    const r = {};
    campos.forEach(function (c) { r[c] = o[c] == null ? '' : String(o[c]); });
    return r;
  });
  const resp = { ok: true, gerado_em: new Date().toISOString(), atualizado_em: atualizado, itens: itens };
  try { cache.put(EP_CACHE_PUB, JSON.stringify(resp), EP_CACHE_SEG); } catch (e) { /* grande demais: sem cache */ }
  return resp;
}
