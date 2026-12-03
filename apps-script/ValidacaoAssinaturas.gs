/**
 * ============================================================================
 * VALIDAÇÃO DAS ASSINATURAS DE REQUISIÇÃO PELA LOGÍSTICA (03/12/2026)
 * Cole como mais um script no projeto do portal (nome "ValidacaoAssinaturas")
 * e acrescente as 4 linhas de encaixe no switch do doPost (Codigo.gs):
 *
 *   case 'assinaturasListar':   resposta = acaoAssinaturasListar_(corpo);   break;
 *   case 'assinaturaDetalhe':   resposta = acaoAssinaturaDetalhe_(corpo);   break;
 *   case 'assinaturaDecidir':   resposta = acaoAssinaturaDecidir_(corpo);   break;
 *   case 'assinaturaArquivo':   resposta = acaoAssinaturaArquivo_(corpo);   break;
 *
 * DE ONDE VEM
 *  O técnico assina a requisição na Ferramenta de Campo (Meus Dados > Meus
 *  Equipamentos > Requisições). O Apps Script de lá grava no Dropbox:
 *    ASSINATURAS REQUISICOES/assinado_<REQ>_<NOME>_mat<mat>_<AAAA-MM-DD_HHMMSS>.pdf
 *                            ... _dados.json (a requisição como foi assinada)
 *                            ... _foto.jpg   (a selfie)
 *
 * QUEM VALIDA
 *  Os mesmos validadores da Solicitação de Materiais (botão Validadores do
 *  quadro, liberados pelo coordenador 166). A trava é aqui no servidor.
 *
 * VALIDAR
 *  Grava ASSINATURAS REQUISICOES/VALIDADAS LOGISTICA/validado_<REQ>_mat<mat>_<AAAA-MM-DD_HHMMSS>.json
 *  (quem validou e quando). Se a requisição está ligada a um card do quadro
 *  (pasta REQUISICOES PARA CARDS/ENVIADAS, nome "<REQ>_..__<CARD>.json"), o
 *  card ganha um comentário; quando TODAS as requisições ligadas ao card
 *  estão validadas, o card vai para Concluído / Entregue.
 *
 * RECUSAR
 *  Grava ASSINATURAS REQUISICOES/CANCELAMENTOS/cancelar_<REQ>_mat<mat>_<AAAA-MM-DD_HHMMSS>.json
 *  com o motivo. É o mesmo arquivo que o almoxarifado já usava para cancelar:
 *  a Ferramenta de Campo mostra o motivo ao técnico e pede assinatura nova.
 *  Nada muda no Apps Script da Ferramenta de Campo.
 * ============================================================================
 */

const VAS_PASTA_PADRAO = '/02 - EXTREME WIND/3 - SUPRIMENTOS/01 - ALMOXARIFADO/05 - BD/ASSINATURAS REQUISICOES';
const VAS_SUB_VALIDADAS = 'VALIDADAS LOGISTICA';
const VAS_SUB_CANC = 'CANCELAMENTOS';
const VAS_SUB_CANCELADAS = 'ASSINATURAS CANCELADAS';
const VAS_SUB_DEV = 'DEVOLUÇÕES REGISTRADAS';
const VAS_CACHE = 'vas_lista_v1';
const VAS_CACHE_SEG = 60;

/* nome novo (com o nome da pessoa) e antigo (só matrícula) — mesmas regras do AssinaturaRequisicoes.gs do campo */
const VAS_NOME2 = /^assinado_(.+)_([^_]+)_mat(\d+)_(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})\.pdf$/i;
const VAS_NOME1 = /^assinado_(.+)_(\d+)_(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})\.pdf$/i;
const VAS_MARCA = /^(validado|cancelar)_(.+)_mat(\d+)_(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})\.json$/i;

function vasPasta_() { return prop_('ASSINATURAS_PASTA', VAS_PASTA_PADRAO).replace(/\/+$/, ''); }
function vasMat_(m) { return String(m == null ? '' : m).replace(/\D/g, '').replace(/^0+(?=\d)/, ''); }

/** Lista uma pasta do Dropbox (só arquivos). Pasta que ainda não existe -> []. */
function vasListar_(pasta) {
  const out = [];
  let r;
  try {
    r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder',
      { path: pasta, recursive: false, limit: 2000 }).getContentText());
  } catch (e) {
    if (/not_found/.test(String(e))) return out;
    throw e;
  }
  for (let i = 0; i < 20; i++) {
    (r.entries || []).forEach(function (x) { if (x['.tag'] === 'file') out.push(x); });
    if (!r.has_more) break;
    r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder/continue',
      { cursor: r.cursor }).getContentText());
  }
  return out;
}

/** assinado_... .pdf -> { req, chave, nome, mat, em, carimbo } ou null */
function vasLerNome_(nome) {
  let m = VAS_NOME2.exec(nome);
  if (m) return { req: m[1].toUpperCase(), nome: m[2].replace(/-/g, ' '), mat: vasMat_(m[3]),
                  em: m[4] + 'T' + m[5] + ':' + m[6] + ':' + m[7], carimbo: m[4] + '_' + m[5] + m[6] + m[7] };
  m = VAS_NOME1.exec(nome);
  if (m) return { req: m[1].toUpperCase(), nome: '', mat: vasMat_(m[2]),
                  em: m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6], carimbo: m[3] + '_' + m[4] + m[5] + m[6] };
  return null;
}

/** REQ do almoxarifado -> código do card (pasta ENVIADAS do RequisicoesCards.gs). */
function vasReqParaCard_() {
  const mapa = {};
  try {
    vasListar_(rqcPasta_() + '/ENVIADAS').forEach(function (f) {
      const m = /^(.+?)_\d{8}T\d{6}__(.+)\.json$/i.exec(f.name);
      if (m) mapa[m[1].toUpperCase()] = m[2];
    });
  } catch (e) { /* sem a pasta, nenhuma requisição está ligada a card */ }
  return mapa;
}

/** Junta assinaturas + validações + recusas. Guardado 1 min. */
function vasMontarLista_(forcar) {
  const cache = CacheService.getScriptCache();
  if (!forcar) {
    const hit = cache.get(VAS_CACHE);
    if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  }
  const pasta = vasPasta_();
  const marcas = {};   // 'REQ|mat|em' -> { tipo, id, path }
  [[pasta + '/' + VAS_SUB_VALIDADAS, 'validado'], [pasta + '/' + VAS_SUB_CANC, 'cancelar']].forEach(function (p) {
    vasListar_(p[0]).forEach(function (f) {
      const m = VAS_MARCA.exec(f.name);
      if (!m || m[1].toLowerCase() !== p[1]) return;
      const k = m[2].toUpperCase() + '|' + vasMat_(m[3]) + '|' + m[4] + 'T' + m[5] + ':' + m[6] + ':' + m[7];
      // recusa vale mais que validação (validar depois de recusar não acontece pela tela)
      if (!marcas[k] || p[1] === 'cancelar') marcas[k] = { tipo: p[1], id: f.id, path: f.path_display || f.path_lower, quando: f.server_modified };
    });
  });

  const reqCard = vasReqParaCard_();
  const lista = [];
  [[pasta, ''], [pasta + '/' + VAS_SUB_DEV, 'devolvida'], [pasta + '/' + VAS_SUB_CANCELADAS, 'arquivada']].forEach(function (p) {
    vasListar_(p[0]).forEach(function (f) {
      const a = vasLerNome_(f.name);
      if (!a) return;
      const marca = marcas[a.req + '|' + a.mat + '|' + a.em];
      let status = 'pendente';
      if (marca) status = marca.tipo === 'cancelar' ? 'recusado' : 'validado';
      else if (p[1] === 'arquivada') status = 'recusado';   // cancelada antes desta tela existir
      lista.push({
        id: f.id, path: f.path_display || f.path_lower, req: a.req, nome: a.nome, mat: a.mat, em: a.em,
        carimbo: a.carimbo, status: status, marcaPath: marca ? marca.path : '', devolvida: p[1] === 'devolvida',
        card: reqCard[a.req] || ''
      });
    });
  });
  lista.sort(function (x, y) { return String(y.em).localeCompare(String(x.em)); });
  try { cache.put(VAS_CACHE, JSON.stringify(lista), VAS_CACHE_SEG); } catch (e) { /* grande demais: segue sem cache */ }
  return lista;
}

function vasPermissao_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { erro: { ok: false, motivo: 'SESSAO' } };
  if (!ehValidadorMateriais_(matricula)) return { erro: { ok: false, motivo: 'SEM_PERMISSAO' } };
  return { matricula: matricula };
}

/* ---------- ações ---------- */

function acaoAssinaturasListar_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { ok: false, motivo: 'SESSAO' };
  const souValidador = ehValidadorMateriais_(matricula);
  if (!souValidador) return { ok: true, souValidador: false, lista: [] };
  let lista;
  try { lista = vasMontarLista_(!!p.forcar); }
  catch (e) { registrar_(matricula, 'VAS_LISTAR', 'FALHA', String(e).slice(0, 200)); return { ok: false, motivo: 'DROPBOX' }; }
  return {
    ok: true, souValidador: true,
    lista: lista.map(function (x) {
      return { id: x.id, req: x.req, nome: x.nome, mat: x.mat, em: x.em, status: x.status,
               devolvida: x.devolvida, card: x.card };
    })
  };
}

/** Requisição assinada (itens, projeto) + quem validou/recusou. */
function acaoAssinaturaDetalhe_(p) {
  const ok = vasPermissao_(p);
  if (ok.erro) return ok.erro;
  const item = vasMontarLista_(false).filter(function (x) { return x.id === String(p.id || ''); })[0];
  if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  const r = { ok: true, req: item.req, nome: item.nome, mat: item.mat, em: item.em, status: item.status, card: item.card,
              requisicao: null, marca: null, temFoto: false };
  try {
    const d = JSON.parse(dbxPortal_('https://content.dropboxapi.com/2/files/download',
      { path: item.path.replace(/\.pdf$/i, '_dados.json') }, true).getContentText('UTF-8'));
    // requisicao_dados = a requisição como foi assinada: { num, data, proj, resp, sep, linhas:[[classe, id, descrição, série, qtd]] }
    r.requisicao = d.requisicao_dados || null;
    if (!r.nome && d.nome) r.nome = d.nome;
  } catch (e) { /* assinatura antiga sem _dados.json */ }
  if (item.marcaPath) {
    try { r.marca = JSON.parse(dbxPortal_('https://content.dropboxapi.com/2/files/download',
            { path: item.marcaPath }, true).getContentText('UTF-8')); } catch (e) {}
  }
  return r;
}

/** Link temporário (4 h) do PDF assinado ou da selfie — só para validador. */
function acaoAssinaturaArquivo_(p) {
  const ok = vasPermissao_(p);
  if (ok.erro) return ok.erro;
  const item = vasMontarLista_(false).filter(function (x) { return x.id === String(p.id || ''); })[0];
  if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  const caminho = p.tipo === 'foto' ? item.path.replace(/\.pdf$/i, '_foto.jpg') : item.path;
  try {
    const j = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/get_temporary_link',
      { path: caminho }).getContentText());
    return { ok: true, url: j.link };
  } catch (e) {
    return { ok: false, motivo: 'SEM_ARQUIVO' };
  }
}

function acaoAssinaturaDecidir_(p) {
  const ok = vasPermissao_(p);
  if (ok.erro) return ok.erro;
  const matricula = ok.matricula;
  const decisao = String(p.decisao || '');
  if (decisao !== 'aprovar' && decisao !== 'recusar') return { ok: false, motivo: 'DADOS' };
  const motivo = String(p.motivo || '').trim().slice(0, 300);
  if (decisao === 'recusar' && !motivo) return { ok: false, motivo: 'SEM_MOTIVO' };

  const item = vasMontarLista_(true).filter(function (x) { return x.id === String(p.id || ''); })[0];
  if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  if (item.status !== 'pendente') return { ok: false, motivo: 'JA_DECIDIDA' };

  const nome = nomeDoPortal_(matricula) || ('Matrícula ' + matricula);
  const agoraIso = new Date().toISOString();
  const sub = decisao === 'aprovar' ? VAS_SUB_VALIDADAS : VAS_SUB_CANC;
  const prefixo = decisao === 'aprovar' ? 'validado_' : 'cancelar_';
  const destino = vasPasta_() + '/' + sub + '/' + prefixo + item.req + '_mat' + item.mat + '_' + item.carimbo + '.json';
  const conteudo = { req: item.req, matricula: item.mat, assinaturaEm: item.em, decisao: decisao,
                     por: { matricula: String(matricula), nome: nome }, em: agoraIso,
                     motivo: decisao === 'recusar' ? motivo : '', origem: 'Portal Administrativo - Logística' };
  try {
    dbxPortal_('https://content.dropboxapi.com/2/files/upload',
      { path: destino, mode: 'add', autorename: false, mute: true }, true,
      Utilities.newBlob(JSON.stringify(conteudo, null, 1), 'application/json').getBytes());
  } catch (e) {
    registrar_(matricula, 'VAS_DECIDIR', 'FALHA', item.req + ': ' + String(e).slice(0, 200));
    return { ok: false, motivo: 'DROPBOX' };
  }
  CacheService.getScriptCache().remove(VAS_CACHE);
  registrar_(matricula, decisao === 'aprovar' ? 'VAS_VALIDAR' : 'VAS_RECUSAR', 'OK', item.req + ' mat ' + item.mat);

  let cardConcluido = false;
  if (decisao === 'aprovar' && item.card) {
    try { cardConcluido = vasAtualizarCard_(item, matricula, nome, agoraIso); }
    catch (e) { registrar_(matricula, 'VAS_CARD', 'FALHA', item.card + ': ' + String(e).slice(0, 200)); }
  }
  return { ok: true, status: decisao === 'aprovar' ? 'validado' : 'recusado', card: item.card, cardConcluido: cardConcluido };
}

/** Comenta no card; com todas as requisições do card validadas, conclui como Entregue. */
function vasAtualizarCard_(item, matricula, nome, agoraIso) {
  const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_MAT_CARDS);
  const dados = aba.getDataRange().getValues();
  let cardId = '';
  for (let l = 1; l < dados.length; l++) { if (String(dados[l][1]) === item.card) { cardId = String(dados[l][0]); break; } }
  if (!cardId) return false;

  // todas as requisições ligadas a este card, e se cada uma já tem assinatura validada
  const reqCard = vasReqParaCard_();
  const doCard = Object.keys(reqCard).filter(function (r) { return reqCard[r] === item.card; });
  const lista = vasMontarLista_(true);
  const validadas = {};
  lista.forEach(function (x) { if (x.status === 'validado') validadas[x.req] = true; });
  validadas[item.req] = true;
  const todas = doCard.length > 0 && doCard.every(function (r) { return validadas[r]; });

  let concluiu = false;
  const r = alterarCardMateriais_(cardId, matricula, function (card) {
    if (!Array.isArray(card.comments)) card.comments = [];
    card.comments.push({ author: nome, ts: agoraIso,
      text: 'Assinatura do técnico (' + (item.nome || 'mat. ' + item.mat) + ') na requisição ' + item.req +
            ' validada pela Logística.' + (todas ? ' Todas as requisições do card validadas: entrega concluída.' :
            ' Faltam: ' + doCard.filter(function (x) { return !validadas[x]; }).join(', ') + '.') });
    if (todas && card.columnId !== 'concluido' && card.columnId !== 'cancelado' && !card.entregaValidada) {
      card.columnId = 'concluido';
      card.finalStatus = 'entregue';
      card.entregaValidada = { matricula: String(matricula), nome: nome, em: agoraIso, por: 'assinatura da requisição' };
      (card.checklist || []).forEach(function (it) {
        if (ehItemAssinatura_(it)) { it.done = true; it.doneBy = nome; it.doneAt = agoraIso; }
      });
      concluiu = true;
    }
    card.updatedAt = agoraIso;
    return null;
  }, 'VAS_CARD');
  return !!(r && r.ok && concluiu);
}

/** Rode à mão para conferir: quantas assinaturas, quantas pendentes, ligações com card. */
function testarValidacaoAssinaturas() {
  const lista = vasMontarLista_(true);
  const por = {};
  lista.forEach(function (x) { por[x.status] = (por[x.status] || 0) + 1; });
  Logger.log('Pasta: ' + vasPasta_());
  Logger.log('Assinaturas: ' + lista.length + ' | ' + JSON.stringify(por));
  lista.filter(function (x) { return x.status === 'pendente'; }).slice(0, 15).forEach(function (x) {
    Logger.log('  pendente: ' + x.req + ' · ' + (x.nome || '') + ' mat ' + x.mat + ' · ' + x.em + (x.card ? ' · card ' + x.card : ''));
  });
}
