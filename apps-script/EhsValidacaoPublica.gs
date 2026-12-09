/* ===========================================================================
   VALIDAÇÃO DO EHS PARA A REUNIÃO DIÁRIA — leitura pública (só leitura)
   ---------------------------------------------------------------------------
   Quem valida o Report EHS é uma pessoa, no Status RD EHS (Autorizado Sim/Não,
   aba EHS_AUTORIZACOES da planilha do portal). A Reunião Diária precisa saber
   disso para deixar VERDE o dia validado no quadro Segurança / EHS, mesmo que
   o report tenha DDS "Não" ou item NÃO CONFORME.

   A planilha do portal é privada e a do RDO não pode receber escrita nossa
   (REGRAS_AUTOMACAO: banco de dados RDO é de outro setor). Por isso a Reunião
   Diária LÊ daqui, por GET (o /exec do portal já responde GET com CORS liberado).

   O que sai: só data, parque e SIM/NAO dos últimos 21 dias. Não sai matrícula,
   nome de quem validou nem nada do report.

   Encaixe no doGet do Codigo.gs. A versão publicada é "function doGet() {"
   SEM parâmetro: troque por "function doGet(e) {" e ponha como 1ª linha:
     if (e && e.parameter && e.parameter.acao === 'ehsValidacoes') return ehsValidacoesResposta_();
   (Se o doGet do editor já for "doGet(e)" com outras rotas, só acrescente a linha.)

   Usa do StatusEHS.gs: lerAutorizacoesEHS_ (aba EHS_AUTORIZACOES).
   Teste no editor: testarEhsValidacoes()
   =========================================================================== */

const EHS_VALID_DIAS = 21;
const EHS_VALID_CACHE = 'ehs_validacoes_pub_v1';

function ehsValidacoesPublico_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(EHS_VALID_CACHE);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  const limite = new Date();
  limite.setDate(limite.getDate() - EHS_VALID_DIAS);
  const limiteIso = Utilities.formatDate(limite, Session.getScriptTimeZone(), 'yyyy-MM-dd');

  const lista = [];
  const mapa = lerAutorizacoesEHS_();   // { 'aaaa-mm-dd|parque': {valor, matricula, em} }
  Object.keys(mapa).forEach(function (k) {
    const i = k.indexOf('|');
    const data = k.slice(0, i);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < limiteIso) return;
    lista.push({ data: data, parque: k.slice(i + 1), valor: mapa[k].valor });
  });
  lista.sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });

  const r = { ok: true, desde: limiteIso, validacoes: lista };
  try { cache.put(EHS_VALID_CACHE, JSON.stringify(r), 60); } catch (e) { /* passa do limite: sem cache */ }
  return r;
}

function ehsValidacoesResposta_() {
  let r;
  try { r = ehsValidacoesPublico_(); } catch (erro) { r = { ok: false, motivo: 'ERRO_INTERNO' }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/** Rodar no editor: mostra quantas validações a Reunião Diária vai enxergar. */
function testarEhsValidacoes() {
  CacheService.getScriptCache().remove(EHS_VALID_CACHE);
  const r = ehsValidacoesPublico_();
  const sim = r.validacoes.filter(function (v) { return v.valor === 'SIM'; }).length;
  Logger.log('Desde ' + r.desde + ': ' + r.validacoes.length + ' marcações (' + sim + ' SIM).');
  Logger.log(JSON.stringify(r.validacoes.slice(-5)));
}
