/* ===========================================================================
   PERCENTUAIS DO RDO NO STATUS RDO  (v1.23.0 — 17/12/2026)
   ---------------------------------------------------------------------------
   Cada card do Status RDO mostra os mesmos números do quadro do RDO na
   Reunião Diária: % Planejado, Avanço, dias realizados, Data início, Data
   prev. fim, e Stand by / Produtivo / Setup / Garantia.

   NÃO HÁ REGRA PRÓPRIA AQUI. O miolo deste arquivo (entre as marcas
   "INÍCIO DO CÓDIGO DA RD" e "FIM DO CÓDIGO DA RD") é COPIADO, sem mudar
   nada, de www/dashboard-reuniao-diaria.html (Reunião Diária v1.16.0),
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
  const ANALISE_SHEET_ID = '16Mj1fsk9916qWP7KUxbcE33X985gvcd0ei-ZFcMCdb4';

  const ANALISE_GVIZ_URL = 'https://docs.google.com/spreadsheets/d/' + ANALISE_SHEET_ID + '/gviz/tq?tqx=out:json&headers=7&sheet=' + encodeURIComponent('analise');

  const TIPO_TO_BUCKET = {
      // Setup (preparação/fechamento do acesso por corda, integração)
      'integracao':'setup', 'setup inicio':'setup', 'setup final':'setup',
      // Produtivo — Pesagem dos Químicos é sempre hora produtiva, independente de parque/projeto (regra do Robson, 15/09/2026)
      'pesagem dos quimicos':'produtivo',
      // Stand by (parado/aguardando — inclui intervalo e atividades não classificadas)
      'stand by clima':'standby', 'stand by':'standby', 'intervalo':'standby', 'outro':'standby', 'atividade a definir':'standby'
      // Tudo que não estiver mapeado acima (instalação/reparo/inspeção) cai em "produtivo" — ver classificaBucket().
    };

  const ATIVIDADE_TO_TIPO_FALLBACK = {
      'integracao de tecnicos':'Integração',
      'dds + preenchimento de documento':'Setup inicio',
      'moblizacao para turbina':'Setup inicio',
      'isolamento de area + subida na wtg':'Setup inicio',
      'aplicacao do loto':'Setup inicio',
      'montagem da ancoragem e lancamento das cordas':'Setup inicio',
      'subida dos tecnicos':'Setup inicio',
      'descida dos tecnicos (posicionamento no dano)':'Setup inicio',
      'organizacao de materiais/equipamentos':'Setup inicio',
      'pesagem dos quimicos':'Pesagem dos quimicos',
      'descida da wtg + desmontagem das ancoragens':'Setup final',
      '5s, organizacao da area e recolhimento das cordas':'Setup final',
      'deslocamento para subestacao e saida do parque':'Setup final',
      'desmobilizacao':'Setup final',
      'stand by clima':'Stand by Clima',
      'stand by':'Stand by',
      'aguardando aprovacao do reparo':'Stand by',
      'aguardando procedimento':'Stand by',
      'liberado pelo cliente':'Stand by',
      'almoco/janta':'Intervalo',
      'outra atividade nao listada':'Outro',
      /* 11/11/2026: atividades lancadas nos RDOs que nao estavam em nenhuma lista e SUMIAM do calculo
         (ex.: Tucano 2 em 10/11 -- 7h de Teste de Estanqueidade ignoradas, dia saiu 60% Stand by / 40% Setup).
         "Feriado" fica de fora de proposito (nao conta em nenhum grupo). */
      'integracao de tecnicos/treinamento':'Integração',
      'stand by extreme':'Stand by',
      'atividade a definir':'Atividade a definir',
      'montagem da ancoragem':'Setup inicio',
      'descida da wtg':'Setup final',
      '5s, organizacao da area':'Setup final',
      'deslocamento para subestacao':'Setup final'
    };

  const ATIVIDADES_PRODUTIVAS = {
      'inspecao / identificacao do defeito':1, 'fixacao dos parafusos':1, 'aplicacao do vedante (sikaflex)':1,
      'instalacao de vortex':1, 'remocao da fita danificada':1, 'preparacao da superficie':1,
      'aplicacao e fixacao da nova fita':1, 'teste de condutividade inicial':1, 'remocao do parafuso':1,
      'instalacao do receptor':1, 'aplicacao do vedante (teroson ms9380)':1, 'teste de condutividade final':1,
      'instalacao do receptor (loctite + torque)':1, 'inspecao / identificacao da area':1, 'lixamento das bordas':1,
      'marcacao sbi':1, 'pintura (demaos de gel)':1, 'pintura finalizada':1, 'abertura do dano (bod)':1,
      'remocao do nucleo':1, 'colagem do nucleo':1, 'ajuste do nucleo e medicao de folga':1,
      'lixamento / tracado geral':1, 'laminacao':1, 'pos-cura e teste de dureza':1,
      'acabamento (aplicacao de massa de acabamento)':1, 'pintura':1, 'teste de condutividade':1,
      'abertura do dano (bod) + abertura de janela':1, 'colagem do anteparo':1, 'escalonamento das camadas internas':1,
      'laminacao das camadas internas':1, 'pos-cura e teste de dureza das camadas internas':1,
      'abertura do dano / remocao do defeito':1, 'pos-cura, teste de dureza':1, 'remocao e ajuste do nucleo':1,
      'teste de dureza':1, 'remocao do defeito':1, 'aplicacao de massa de acabamento (putty) + lixamento':1,
      'pintura e lps':1, 'cabo desencapado / preparacao da emenda':1, 'crimpagem do cabo':1,
      'isolamento do cabo':1, 'reconexao da ponta (quando aplicavel)':1, 'conexao / reparo finalizado':1,
      'preparacao da area':1, 'colagem da ponta (tip)':1, 'preenchimento do cartao':1,
      'instalacao finalizada':1, 'lixamento / remocao do dano':1, 'pos-cura':1,
      'inspecao interna':1, 'inspecao externa':1,
      /* 11/11/2026: etapas de reparo novas que nao estavam na lista (tempo era descartado) */
      'teste de estanqueidade':1, 'preparacao para colagem do nucleo':1, 'cura do nucleo + vacuo':1, 'preparacao pintura':1
    };

  const OBS_EXCECOES_LITERAIS = {
      'organizacao da area + montagem do kit de resgate': 'setup',
      'subida dos materiais e montagem das ancoragens': 'setup',
      'deslocamento da equipe pra irece para comprar os fardamentos rf': 'standby'
    };

  const OBS_STANDBY_KEYWORDS = [
      ['aguardando']
    ];

  const OBS_SETUP_KEYWORDS = [
      ['organiza', 'material'], ['organiza', 'equipamento'], ['montagem', 'ancoragem'],
      ['montagem', 'cordas'], ['subida', 'material'], ['subida', 'tecnico'], ['subida', 'tec.'],
      ['descida', 'solo'], ['descida', 'cordas'], ['descida', 'tec'], ['recolhimento', 'corda'],
      ['recolhimento', 'material'], ['recolhimento', 'equipamento'],
      ['aplicacao', 'loto'], ['fechamento', 'nacele'], ['fechamento', 'quadro'], ['saida', 'sit'],
      ['saida', 'parque'], ['deslocamento', 'subestacao'], ['deslocamento', 'wtg'], ['ajuste', 'corda'],
      ['puxada', 'corda'], ['retirada', 'link'], ['retirada', 'sistema'], ['dds'], ['desmobiliza']
    ];

  const OBS_PRODUTIVO_KEYWORDS = [
      ['corte', 'camada'], ['corte', 'tecido'], ['traca'], ['tracagem'], ['laminacao'], ['laminado'],
      ['lixamento'], ['limpeza', 'blade'], ['acompanhamento', 'inspecao'], ['inspecao'],
      ['pintura'], ['acabamento'], ['gel'], ['dureza'], ['cinto', 'seguranca'], ['cura'],
      ['auditoria'], ['treinamento'],
      // Pesagem dos Químicos é sempre hora produtiva, independente de parque/projeto (regra do Robson, 15/09/2026)
      ['pesagem', 'quimico']
    ];

  function normalizeTurbina(s){
      return String(s == null ? '' : s)
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[\s\-_]/g, '').trim();
    }

  function dataAnaliseParaChave(v){
      const s = String(v == null ? '' : v).trim();
      /* "DD/MM/AAAA" (valor formatado da planilha, caso mais comum) */
      const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (br) return br[3] + br[2] + br[1];
      /* "AAAA-MM-DD..." -- o gviz as vezes devolve a data crua em ISO quando a
         celula nao tem formato de data aplicado na planilha. Sem este caso a
         chave saia vazia e o casamento por data nunca acontecia. */
      const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (iso) return iso[1] + iso[2] + iso[3];
      /* "Date(2026,8,18)" -- formato bruto do gviz pra celulas de data. */
      const gv = s.match(/^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/);
      if (gv){
        const ano = gv[1];
        const mes = String(Number(gv[2]) + 1).padStart(2, '0'); // gviz: mes base 0
        const dia = String(Number(gv[3])).padStart(2, '0');
        return ano + mes + dia;
      }
      return '';
    }

  function dataExpParaChave(dataExpNormalizada){
      const m = String(dataExpNormalizada || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? (m[1] + m[2] + m[3]) : '';
    }

  function normalizeBlade(b){
      return String(b == null ? '' : b).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase().replace(/[^A-Z0-9,]/g, '');
    }

  function normalizeTipoReparo(t){
      return String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
    }

  function normalizeParqueAnalise(p){
      return String(p == null ? '' : p).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
    }

  function buscarAnaliseTurbina(turbina, dataExpChaveRdo, bladeRdo, tipoRdo, parqueRdo){
      const key = normalizeTurbina(turbina);
      if (!key) return null;
      let linhas = ANALISE_POR_TURBINA[key];
      if (!linhas || !linhas.length) return null;
      const parque = normalizeParqueAnalise(parqueRdo);
      if (!parque) return null;
      linhas = linhas.filter(function(l){ return l.parque === parque; });
      if (!linhas.length) return null;
      const blade = normalizeBlade(bladeRdo);
      if (blade){
        linhas = linhas.filter(function(l){ return l.blade === blade; });
      } else {
        // RDO sem blade: so aceita se a turbina tiver uma unica blade na analise.
        const blades = {};
        linhas.forEach(function(l){ blades[l.blade] = true; });
        if (Object.keys(blades).length !== 1) return null;
      }
      if (!linhas.length) return null;
      const tipo = normalizeTipoReparo(tipoRdo);
      if (tipo){
        const mesmoTipo = linhas.filter(function(l){ return l.tipo === tipo; });
        if (mesmoTipo.length) linhas = mesmoTipo;
      }
      const exata = linhas.find(function(l){ return l.dataChave === dataExpChaveRdo; });
      if (exata) return exata;
      // Sem match exato: melhor linha é a mais recente que ainda seja <= data do RDO.
      const anteriores = linhas.filter(function(l){ return l.dataChave && l.dataChave <= dataExpChaveRdo; });
      if (anteriores.length) return anteriores[anteriores.length - 1]; // linhas já vêm ordenadas por data asc.
      return linhas[0]; // nenhuma linha <= data do RDO: usa a mais antiga disponível como último recurso.
    }

  function pctNum(v){
      if (v == null || v === '') return null;
      if (typeof v === 'number') return v <= 1.0001 ? v * 100 : v;
      const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
      return m ? Number(m[0]) : null;
    }

  function ehFimDeSemana(chave){ // "AAAAMMDD"
      const d = new Date(Date.UTC(+chave.slice(0, 4), +chave.slice(4, 6) - 1, +chave.slice(6, 8), 12));
      const w = d.getUTCDay();
      return w === 0 || w === 6;
    }

  function calcularObra(linha, chaveAte){
      const plano = PLANO_REPAROS && PLANO_REPAROS[linha.tipo];
      const ini = dataAnaliseParaChave(linha.dataInicio);
      if (!plano || !ini) return null;
      const rdos = (DATA.relatorios || []).filter(function(r){
        const ch = dataExpParaChave(normalizeDateExp(r.Data_exp));
        return ch && ch >= ini && ch <= chaveAte &&
          normalizeTurbina(r.Turbina) === linha.turbina &&
          normalizeParqueAnalise(r.Parque) === linha.parque &&
          normalizeBlade(r.Blade) === linha.blade &&
          normalizeTipoReparo(r.Tipo_reparo) === linha.tipo;
      });
      if (!rdos.length) return null;
      const datas = {};
      rdos.forEach(function(r){ datas[dataExpParaChave(normalizeDateExp(r.Data_exp))] = true; });
      const dias = Object.keys(datas).length;
      const planejado = plano.filter(function(e){ return e.alvo <= dias; }).reduce(function(t, e){ return t + e.peso; }, 0);
      const ids = {};
      rdos.forEach(function(r){ ids[String(r.ID)] = true; });
      const feitas = {};
      (DATA.atividades || []).forEach(function(at){ if (ids[String(at.Relatorio_ID)]) feitas[normalizeTipoReparo(at.Atividade)] = true; });
      let avanco = 0;
      plano.forEach(function(e){ if (feitas[e.ativ] && e.acum > avanco) avanco = e.acum; });
      if (rdos.some(function(r){ return normalizeTipoReparo(r.Reparo_finalizado) === 'SIM'; })) avanco = 100;
      return { dias: dias, planejado: planejado, avanco: avanco, datas: Object.keys(datas) };
    }

  function situacaoNaDataRdo(linha, chaveRdo){
      if (!linha || !linha.dataChave || !chaveRdo) return null;
      const conf = calcularObra(linha, linha.dataChave);
      const aP = pctNum(linha.planejado), aR = pctNum(linha.avanco), aD = Number(linha.diasRealizados);
      if (!conf || aP == null || aR == null || !isFinite(aD)) return null;
      if (conf.dias !== aD || Math.abs(conf.planejado - aP) >= 1 || Math.abs(conf.avanco - aR) >= 1) return null; // trava
      const s = calcularObra(linha, chaveRdo);
      if (!s) return null;
      // Data prev. fim: desfaz a antecipacao dos RDOs de fim de semana posteriores ao dia exibido.
      let fimStr = linha.dataFimPrev || null;
      const fimCh = dataAnaliseParaChave(fimStr);
      const fdsDepois = conf.datas.filter(function(ch){ return ch > chaveRdo && ehFimDeSemana(ch); }).length;
      if (fimCh && fdsDepois){
        const d = new Date(Date.UTC(+fimCh.slice(0, 4), +fimCh.slice(4, 6) - 1, +fimCh.slice(6, 8), 12));
        for (let i = 0; i < fdsDepois; i++){
          do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
        }
        fimStr = String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + d.getUTCFullYear();
      }
      return {
        diasRealizados: String(s.dias),
        planejado: s.planejado.toFixed(2) + '%',
        avanco: s.avanco.toFixed(2) + '%',
        dataInicio: linha.dataInicio,
        dataFimPrev: fimStr
      };
    }

  function normalizeDateExp(s){
      const v = String(s == null ? '' : s).trim();
      let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return m[1] + '-' + m[2] + '-' + m[3];
      m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (m) return m[3] + '-' + m[2] + '-' + m[1];
      return v;
    }

  function pctGvizParaInteiro(val){
      if (val == null) return null;
      const s = String(val).replace(',', '.');
      const m = s.match(/-?\d+(\.\d+)?/);
      if (!m) return null;
      return Math.round(Number(m[0]));
    }

  function normalizeTxt(s){
      return String(s == null ? '' : s)
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/\s+/g, ' ').trim();
    }

  function classifLookup(){
      if (_classifLookup) return _classifLookup;
      _classifLookup = {};
      (DATA.classificacao || []).forEach(function(c){
        const nome = normalizeTxt(c.Atividade);
        if (nome) _classifLookup[nome] = c['Tipo de reparo'];
      });
      return _classifLookup;
    }

  function matchGrupoPalavras(obsNormalizada, grupos){
      for (const grupo of grupos){
        if (grupo.every(function(palavra){ return obsNormalizada.indexOf(palavra) !== -1; })) return true;
      }
      return false;
    }

  function classificaPorObservacao(observacaoTexto){
      const obs = normalizeTxt(observacaoTexto);
      if (!obs) return null;
      if (OBS_EXCECOES_LITERAIS[obs]) return OBS_EXCECOES_LITERAIS[obs];
      if (matchGrupoPalavras(obs, OBS_STANDBY_KEYWORDS)) return 'standby';
      if (matchGrupoPalavras(obs, OBS_SETUP_KEYWORDS)) return 'setup';
      if (matchGrupoPalavras(obs, OBS_PRODUTIVO_KEYWORDS)) return 'produtivo';
      return null;
    }

  function classificaBucket(atividadeTexto, observacaoTexto){
      const chave = normalizeTxt(atividadeTexto);
      /* "Outra atividade não listada" é um rótulo genérico que não descreve o
         trabalho de verdade — o texto real está na Observação. Por isso este
         caso específico pula direto pra classificação por Observação, em vez
         de aceitar o match direto (que sempre cairia em "Outro"/Stand by e
         nunca chegaria a olhar a Observação). Qualquer outro texto de
         Atividade continua sendo checado normalmente primeiro — mas também
         usa a Observação como fallback se não bater em nada. */
      if (chave !== 'outra atividade nao listada'){
        const tipo = classifLookup()[chave] || ATIVIDADE_TO_TIPO_FALLBACK[chave];
        if (tipo){
          const key = normalizeTxt(tipo);
          if (TIPO_TO_BUCKET[key]) return TIPO_TO_BUCKET[key];
          return 'produtivo';
        }
        if (ATIVIDADES_PRODUTIVAS[chave] || ATIVIDADES_REPAROS_PLANILHA[chave]) return 'produtivo';
      }
      const bucketObs = classificaPorObservacao(observacaoTexto);
      if (bucketObs) return bucketObs;
      // Observação também não bateu em nada: se a Atividade era "Outra
      // atividade não listada", ainda assim classifica como Stand by (regra
      // original), em vez de descartar o tempo do dia inteiro.
      if (chave === 'outra atividade nao listada') return 'standby';
      return null;
    }

  function parseHoraMinutos(v){
      const s = String(v == null ? '' : v).trim();
      if (!s) return null;
      let m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (!m) return null;
      return Number(m[1]) * 60 + Number(m[2]);
    }

  function ehAlmocoJanta(atividadeTexto){
      return normalizeTxt(atividadeTexto) === 'almoco/janta';
    }

  function computeRdoStats(parkName, relatorioIds){
      const idSet = {};
      relatorioIds.forEach(function(id){ idSet[String(id)] = true; });
      const minutos = { setup:0, standby:0, produtivo:0 };
      let total = 0;
      (DATA.atividades || []).forEach(function(a){
        if (!idSet[String(a.Relatorio_ID)]) return;
        if (ehAlmocoJanta(a.Atividade)) return;
        const ini = parseHoraMinutos(a.Hora_ini), fim = parseHoraMinutos(a.Hora_fim);
        if (ini == null || fim == null) return;
        let dur = fim - ini;
        if (dur < 0) dur += 24 * 60; // atravessou a meia-noite
        if (dur <= 0) return;
        const bucket = classificaBucket(a.Atividade, a.Observacao);
        if (!bucket) return;
        minutos[bucket] += dur;
        total += dur;
      });
      if (!total) return null;
      return {
        standby: Math.round(minutos.standby / total * 100),
        produtivo: Math.round(minutos.produtivo / total * 100),
        setup: Math.round(minutos.setup / total * 100),
        garantia: 0 // sem rastreio na planilha ainda — ver comentário acima
      };
    }

  function loadPlanoReparos(){
      try{
        const url = 'https://docs.google.com/spreadsheets/d/' + ANALISE_SHEET_ID + '/gviz/tq?tqx=out:json&headers=1&sheet=Reparos';
        const j = fetchGvizComRetry(url, 3);
        const plano = {};
        const ativsPlanilha = {};
        (j.table.rows || []).forEach(function(row){
          const c = row.c || [];
          const cel = function(i){ return c[i] ? c[i].v : null; };
          /* 11/11/2026: TODA atividade da coluna C (Atividade) da aba Reparos e produtiva (regra do Robson, 15/09/2026).
             Lida direto da planilha para que etapas novas (ex.: "Teste de Estanqueidade") contem sem mexer no codigo. */
          const ativTxt = normalizeTxt(cel(2));
          if (ativTxt && ativTxt !== 'atividade') ativsPlanilha[ativTxt] = 1;
          const tipo = normalizeTipoReparo(cel(3));   // D = Tipo de Reparo
          const ativ = normalizeTipoReparo(cel(2));   // C = Atividade
          const alvo = Number(cel(8));                // I = Dia-alvo
          const peso = pctNum(cel(6)), acum = pctNum(cel(7)); // G = peso, H = % acumulado
          if (!tipo || !ativ || !isFinite(alvo) || peso == null || acum == null) return;
          (plano[tipo] = plano[tipo] || []).push({ ativ: ativ, peso: peso, acum: acum, alvo: alvo });
        });
        PLANO_REPAROS = Object.keys(plano).length ? plano : null;
        if (Object.keys(ativsPlanilha).length) ATIVIDADES_REPAROS_PLANILHA = ativsPlanilha;
      } catch(err){
        console.error('Falha ao carregar aba Reparos (situacao na data do RDO):', err);
        PLANO_REPAROS = null;
      }
    }

  function loadPlanejadoPorTurbina(){
      try{
        const j = fetchGvizComRetry(ANALISE_GVIZ_URL, 5);
        const rows = j.table.rows || [];
        const mapa = {};
        rows.forEach(function(row){
          const c = row.c || [];
          const turbina = c[1] ? c[1].v : null;
          if (!turbina) return;
          const key = normalizeTurbina(turbina);
          if (!key) return;
          /* REMAPEAMENTO 19/09/2026 (informado pelo Robson): as colunas da aba
             "analise" mudaram de lugar. Mapa atual:
               F (5)  = Dias realizados
               G (6)  = Data inicio   -> tambem passou a ser a data de referencia
                                         da linha (antes era a coluna L "Data",
                                         que virou % Planejado)
               H (7)  = Data fim previsto
               L (11) = % Planejado   (antes era I)
               M (12) = % Realizado   (antes era H)
             Se essas posicoes mudarem de novo, e AQUI que se ajusta -- nao na
             logica de casamento nem no HTML do card. */
          function valCel(cel){
            if (!cel) return null;
            const v = (cel.f !== undefined && cel.f !== null && cel.f !== '') ? cel.f : cel.v;
            return (v != null && v !== '') ? String(v) : null;
          }
          const dataInicioVal = valCel(c[6]);   // G = Data inicio
          const dataFimPrevVal = valCel(c[7]);  // H = Data fim previsto
          const diasRealizadosVal = valCel(c[5]); // F = Dias realizados
          const planejadoVal = valCel(c[11]);   // L = % Planejado
          const avancoVal = valCel(c[12]);      // M = % Realizado
          /* AJUSTE 19/09/2026 (Robson): a data de referencia da linha -- usada pra
             casar com o RDO exibido e pra ordenar as linhas da mesma turbina --
             e a coluna Q (indice 16) = "RDO recebido", nao a Data inicio (G).
             G continua sendo so o valor exibido no campo "Data inicio" do card. */
          const rdoRecebidoVal = valCel(c[16]); // Q = RDO recebido
          const dataChave = dataAnaliseParaChave(rdoRecebidoVal);
          (mapa[key] = mapa[key] || []).push({
            turbina: key,
            parque: normalizeParqueAnalise(c[0] ? c[0].v : ''),                     // A = Parque
            blade: normalizeBlade(c[2] ? (c[2].f != null ? c[2].f : c[2].v) : ''), // C = Blade
            tipo: normalizeTipoReparo(c[3] ? c[3].v : ''),                        // D = Tipo de reparo
            dataChave: dataChave,
            dataInicio: dataInicioVal,
            dataFimPrev: dataFimPrevVal,
            diasRealizados: diasRealizadosVal,
            planejado: planejadoVal,
            avanco: avancoVal
          });
        });
        // Ordena as linhas de cada turbina por data ascendente, pra buscarAnaliseTurbina()
        // poder pegar a última <= data do RDO com um simples "pega o último da lista".
        Object.keys(mapa).forEach(function(key){
          mapa[key].sort(function(a, b){ return a.dataChave.localeCompare(b.dataChave); });
        });
        ANALISE_POR_TURBINA = mapa;
        loadPlanoReparos();
        return true;
      } catch(err){
        console.error('Falha ao carregar % Planejado / % Avanço (aba análise):', err);
        /* CORRECAO 26/09/2026 (Robson): nao zera um mapa que ja estava carregado
           -- so fica vazio se nunca carregou. Quem chama decide tentar de novo. */
        if (!ANALISE_POR_TURBINA) ANALISE_POR_TURBINA = {};
        return false;
      }
    }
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
