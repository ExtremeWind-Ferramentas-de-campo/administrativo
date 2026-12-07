/* ===========================================================================
   BOT EHS NO STATUS RD EHS — leitura das observações do bot (só leitura)
   ---------------------------------------------------------------------------
   O Bot EHS roda no projeto do RDO (BotEHS.gs) e escreve, na MESMA planilha do
   RDO, a aba "Bot EHS - Observações". Aqui o portal só LÊ essa aba e pendura
   as observações em cada report do Status RD EHS (botão "Bot" no card, que
   abre a caixinha com os pontos).

   As observações são só para quem valida aqui no portal. O técnico não vê
   nada e não é barrado; a validação continua sendo o Autorizado Sim/Não.

   Encaixe (1 linha) no StatusEHS.gs, dentro de acaoEhsStatus_, no
   relatorios.forEach que monta r.autorNome / r.zap / r.autorizado:
       if (typeof botEhsDoReport_ === 'function') r.bot = botEhsDoReport_(r);

   Usa do SupervisaoCampo.gs: prop_, idPlanilhaRDO_, chaveTexto_, dataISO_,
   CACHE_RDO_SEGUNDOS; do Codigo.gs: guardarGrande_, lerGrande_.

   PROPRIEDADE (opcional): ABA_BOT_EHS  nome da aba (padrão "Bot EHS - Observações")
   =========================================================================== */

const ABA_BOT_EHS_PADRAO = 'Bot EHS - Observações';
const CACHE_BOT_EHS_CHAVE = 'bot_ehs_v1';

/** Lê a aba do bot -> { existe, porChave: { 'aaaa-mm-dd|parque': [entrada...] } } */
/* Lida UMA vez por execução: acaoEhsStatus_ chama botEhsDoReport_ para cada
   report (até 400). Sem isto, se o cache falhar, a planilha seria aberta 400x. */
let BOT_EHS_MEMO_ = null;

function lerBotEhs_() {
  if (BOT_EHS_MEMO_) {
    if (BOT_EHS_MEMO_.erro) throw new Error(BOT_EHS_MEMO_.erro);
    return BOT_EHS_MEMO_;
  }
  try {
    BOT_EHS_MEMO_ = lerBotEhsSemMemo_();
  } catch (e) {
    BOT_EHS_MEMO_ = { erro: String(e && e.message || e) };
    throw e;
  }
  return BOT_EHS_MEMO_;
}

function lerBotEhsSemMemo_() {
  const guardado = lerGrande_(CACHE_BOT_EHS_CHAVE);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  const nome = prop_('ABA_BOT_EHS', ABA_BOT_EHS_PADRAO);
  const ss = SpreadsheetApp.openById(idPlanilhaRDO_());
  let aba = ss.getSheetByName(nome);
  if (!aba) {
    const alvo = chaveTexto_(nome);
    aba = ss.getSheets().filter(function (s) { return chaveTexto_(s.getName()) === alvo; })[0] || null;
  }
  const out = { existe: !!aba, porChave: {} };
  if (aba && aba.getLastRow() >= 2) {
    const v = aba.getRange(1, 1, aba.getLastRow(), aba.getLastColumn()).getDisplayValues();
    const cab = v[0].map(function (c) { return chaveTexto_(c); });
    const c = function (n) { return cab.indexOf(chaveTexto_(n)); };
    const iData = c('Data'), iParque = c('Parque'), iObs = c('Observacoes'), iSit = c('Situacao'),
          iProt = c('Protocolo'), iAn = c('Analisado_em'), iPad = c('Padrao'),
          iAt = c('Atencao'), iOb = c('Obs');
    for (let l = 1; l < v.length; l++) {
      const linha = v[l];
      if (iSit > -1 && /substitu/i.test(linha[iSit])) continue;   // report reenviado: vale o novo
      const data = dataISO_(linha[iData]);
      const parque = chaveTexto_(linha[iParque]);
      if (!data || !parque) continue;
      const k = data + '|' + parque;
      (out.porChave[k] = out.porChave[k] || []).push({
        protocolo: iProt > -1 ? linha[iProt] : '',
        analisado: iAn > -1 ? linha[iAn] : '',
        padrao: iPad > -1 ? linha[iPad] : '',
        atencao: Number(iAt > -1 ? linha[iAt] : 0) || 0,
        obs: Number(iOb > -1 ? linha[iOb] : 0) || 0,
        itens: botEhsItens_(iObs > -1 ? linha[iObs] : '')
      });
    }
  }
  guardarGrande_(CACHE_BOT_EHS_CHAVE, JSON.stringify(out), CACHE_RDO_SEGUNDOS);
  return out;
}

/** "[ATENÇÃO] LOTO: texto\n[OBS] ..." -> [{nivel, item, texto}] */
function botEhsItens_(txt) {
  return String(txt || '').split(/\n+/).map(function (l) {
    const m = l.match(/^\s*\[([^\]]+)\]\s*([^:]+):\s*([\s\S]*)$/);
    return m ? { nivel: m[1].trim(), item: m[2].trim(), texto: m[3].trim() } : null;
  }).filter(Boolean);
}

/**
 * Observações do bot para um report do Status RD EHS (r.data, r.parque).
 * -> null (bot não instalado) | { pendente:true } | { atencao, obs, padrao, analisado, itens[] }
 */
function botEhsDoReport_(r) {
  let b;
  try { b = lerBotEhs_(); } catch (e) { return null; }   // bot fora do ar: card fica como antes
  if (!b || !b.existe || !r || r.manual) return null;
  const lista = b.porChave[r.data + '|' + chaveTexto_(r.parque)] || [];
  if (!lista.length) return { pendente: true };
  const e = lista[lista.length - 1];   // a mais recente (o bot acrescenta no fim)
  return { atencao: e.atencao, obs: e.obs, padrao: e.padrao, analisado: e.analisado,
           protocolo: e.protocolo, itens: e.itens.slice(0, 60) };
}

/** Diagnóstico no editor: quantas observações o portal enxerga. */
function testarBotEhsPortal() {
  CacheService.getScriptCache().remove(CACHE_BOT_EHS_CHAVE + '_n');
  const b = lerBotEhs_();
  Logger.log('Aba do bot encontrada? ' + (b.existe ? 'SIM' : 'NÃO (instale o BotEHS.gs no projeto do RDO e rode botEhsInstalar)'));
  const ks = Object.keys(b.porChave).sort();
  Logger.log('Reports com observação: ' + ks.length + (ks.length ? ' | último: ' + ks[ks.length - 1] : ''));
}
