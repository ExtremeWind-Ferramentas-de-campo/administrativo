/* ===========================================================================
   PERCENTUAIS DO RDO NO STATUS RDO  (v1.23.0 — 17/12/2026)
   ---------------------------------------------------------------------------
   Cada card do Status RDO mostra os mesmos números do quadro do RDO na
   Reunião Diária: % Planejado, Avanço, dias realizados, Data início, Data
   prev. fim, e Stand by / Produtivo / Setup / Garantia.

   NÃO HÁ REGRA PRÓPRIA AQUI. O miolo deste arquivo (entre as marcas
   "INÍCIO DO CÓDIGO DA RD" e "FIM DO CÓDIGO DA RD") é COPIADO, sem mudar
   nada, de www/dashboard-reuniao-diaria.html (Reunião Diária @@VERSAO_RD@@),
   pelo gerador gera_pct.js. Os dados também são os mesmos que a RD lê:
     - API pública da RD (relatorios, atividades, classificacao);
     - abas "analise" e "Reparos" da planilha do RDO, pelo mesmo gviz público.
   Mudou a regra na RD? Rode o gerador de novo e cole este arquivo inteiro.
   Não edite o miolo à mão: a RD e o portal passariam a dar números diferentes.

   Custo: uma leitura da API da RD (2,8 MB) e das duas abas a cada 10 min,
   e só quando alguém abre o Status RDO. RDO novo que ainda não está na conta
   força uma releitura, no máximo uma a cada 2 min.
   Falha em qualquer leitura = card sem percentuais (o resto da tela segue).
   =========================================================================== */

const PCT_RDO_CACHE = 'pct_rdo_v1';
const PCT_RDO_CACHE_SEG = 600;
const PCT_RDO_RELEITURA_MS = 120000;
const PCT_RDO_DIAS = 60;

/* Dados da API da RD: uma leitura por execução (Validação e Percentuais usam a mesma). */
let RD_API_MEMO_ = null;
function rdApiDados_() {
  if (RD_API_MEMO_) return RD_API_MEMO_;
  const r = UrlFetchApp.fetch(RD_API_URL + '?_=' + Date.now(), { muteHttpExceptions: true, followRedirects: true });
  const d = JSON.parse(r.getContentText());
  if (!d || !Array.isArray(d.relatorios)) throw new Error('RD sem a lista de relatórios');
  RD_API_MEMO_ = d;
  return d;
}

const PctRDO_ = (function () {
  /* Estado que na página da RD é global. */
  let DATA = {};
  let ANALISE_POR_TURBINA = {};
  let PLANO_REPAROS = null;
  let ATIVIDADES_REPAROS_PLANILHA = {};
  let _classifLookup = null;

  /* Mesma leitura do gviz da RD (com o mesmo anti-cache), mas síncrona. */
  function fetchGvizComRetry(url, tentativas) {
    tentativas = tentativas || 3;
    let ultimoErro;
    for (let i = 0; i < tentativas; i++) {
      try {
        const urlFresca = url + (url.indexOf('?') === -1 ? '?' : '&') + '_=' + Date.now() + '_' + i;
        const r = UrlFetchApp.fetch(urlFresca, { muteHttpExceptions: true, followRedirects: true });
        let txt = r.getContentText();
        if (r.getResponseCode() !== 200) throw new Error('gviz respondeu status ' + r.getResponseCode());
        txt = txt.replace(/^[^(]*\(/, '').replace(/\);?\s*$/, '');
        return JSON.parse(txt);
      } catch (err) {
        ultimoErro = err;
        if (i < tentativas - 1) Utilities.sleep(800 * (i + 1));
      }
    }
    throw ultimoErro;
  }

  /* ======================= INÍCIO DO CÓDIGO DA RD ======================= */
@@CODIGO_RD@@
  /* ========================= FIM DO CÓDIGO DA RD ========================= */

  /* Os números do quadro, na mesma ordem de activityRowHtml() da RD, sem o HTML. */
  function numerosDoRdo(a) {
    const chaveRdo = dataExpParaChave(normalizeDateExp(a.Data_exp));
    const analiseLinha = buscarAnaliseTurbina(a.Turbina, chaveRdo, a.Blade, a.Tipo_reparo, a.Parque);
    let semHistorico = false;
    let dadosDia = analiseLinha;
    if (analiseLinha && analiseLinha.dataChave && analiseLinha.dataChave !== chaveRdo) {
      const sit = situacaoNaDataRdo(analiseLinha, chaveRdo);
      if (sit) {
        dadosDia = sit;
      } else {
        dadosDia = { dataInicio: analiseLinha.dataInicio, dataFimPrev: null, diasRealizados: null, planejado: null, avanco: null };
        semHistorico = true;
      }
    }
    const stats = computeRdoStats(a.Parque, [a.ID]);
    return {
      av: dadosDia ? pctGvizParaInteiro(dadosDia.avanco) : null,
      pl: dadosDia ? pctGvizParaInteiro(dadosDia.planejado) : null,
      di: (dadosDia && dadosDia.dataInicio) ? dadosDia.dataInicio : null,
      df: (dadosDia && dadosDia.dataFimPrev) ? dadosDia.dataFimPrev : null,
      dr: (dadosDia && dadosDia.diasRealizados) ? dadosDia.diasRealizados : null,
      semHist: semHistorico,
      st: stats   // { standby, produtivo, setup, garantia } ou null = "Sem atividades lançadas"
    };
  }

  /** dadosRd = resposta da API da RD; desdeIso = 'aaaa-mm-dd' (Data_exp mínima). -> { id: números } */
  function calcular(dadosRd, desdeIso) {
    DATA = dadosRd; _classifLookup = null;
    ANALISE_POR_TURBINA = {}; PLANO_REPAROS = null; ATIVIDADES_REPAROS_PLANILHA = {};
    if (!loadPlanejadoPorTurbina()) throw new Error('aba analise não respondeu');
    const mapa = {};
    (DATA.relatorios || []).forEach(function (a) {
      const id = String(a.ID == null ? '' : a.ID).trim();
      if (!id || normalizeDateExp(a.Data_exp) < desdeIso) return;
      try { mapa[id] = numerosDoRdo(a); } catch (e) { /* linha quebrada: card sem números */ }
    });
    return mapa;
  }

  return { calcular: calcular };
})();

/** -> { id: números } dos RDOs dos últimos PCT_RDO_DIAS dias. idsNaTela: força releitura se faltar algum. */
function percentuaisRdo_(idsNaTela) {
  let guardado = null;
  try { guardado = JSON.parse(lerGrande_(PCT_RDO_CACHE) || 'null'); } catch (e) { guardado = null; }

  const limite = new Date();
  limite.setDate(limite.getDate() - PCT_RDO_DIAS);
  const desde = Utilities.formatDate(limite, Session.getScriptTimeZone(), 'yyyy-MM-dd');

  if (guardado && guardado.mapa) {
    const faltaAlgum = (idsNaTela || []).some(function (id) {
      return id && dataDoIdRdo_(id) >= desde && !guardado.mapa[id];
    });
    if (!faltaAlgum || Date.now() - guardado.em < PCT_RDO_RELEITURA_MS) return guardado.mapa;
  }

  const mapa = PctRDO_.calcular(rdApiDados_(), desde);
  guardarGrande_(PCT_RDO_CACHE, JSON.stringify({ em: Date.now(), mapa: mapa }), PCT_RDO_CACHE_SEG);
  return mapa;
}

/** Chamado pelo acaoRdoStatus_: r.pct = números do quadro da RD, ou null.
 *  Falha aqui não derruba a tela: devolve o motivo e os cards saem sem números. */
function anotarPercentuaisRdo_(relatorios) {
  let mapa;
  try { mapa = percentuaisRdo_(relatorios.map(function (r) { return r.id; })); }
  catch (e) { relatorios.forEach(function (r) { r.pct = null; }); return 'percentuais: ' + e.message; }
  relatorios.forEach(function (r) { r.pct = (r.id && mapa[r.id]) ? mapa[r.id] : null; });
  return '';
}

/** Rodar no editor: mostra os números de alguns RDOs recentes, para comparar com a RD. */
function testarPercentuaisRdo() {
  CacheService.getScriptCache().remove(PCT_RDO_CACHE + '_n');
  const mapa = percentuaisRdo_([]);
  const ids = Object.keys(mapa).sort().slice(-8);
  Logger.log('RDOs com números: ' + Object.keys(mapa).length);
  ids.forEach(function (id) { Logger.log(id + ' -> ' + JSON.stringify(mapa[id])); });
}
