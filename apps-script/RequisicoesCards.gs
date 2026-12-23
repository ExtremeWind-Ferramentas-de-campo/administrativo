/**
 * ============================================================================
 * REQUISIÇÕES DO ALMOXARIFADO NOS CARDS DA SOLICITAÇÃO DE MATERIAIS
 * Complemento do Materiais.gs. Cole como mais um script no mesmo projeto
 * (Arquivo > + > Script, nome "RequisicoesCards") e rode
 * configurarRequisicoesCards() uma vez.
 *
 * COMO FUNCIONA
 *  O app Movimentação de Equipamentos, ao registrar a saída de químicos (MCO) ou
 *  a entrega de ferramentas/kit (EFE/ETA) montada a partir do arquivo de uma
 *  solicitação, grava na pasta do Dropbox abaixo um arquivo
 *      <REQ>.json  =  { req, tipo, arquivo, projeto, solicitante, data_solic,
 *                       gerado_em, nome_pdf, pdf_base64 }
 *  A cada 5 minutos este gatilho lê a pasta e, para cada arquivo:
 *   1. acha o card da solicitação: o card que tem como anexo o mesmo arquivo de
 *      solicitação (nome igual, ignorando " (1)" que o navegador acrescenta ao
 *      baixar de novo). Sem esse anexo, só vale um card ABERTO do mesmo projeto
 *      e solicitante, e só se houver exatamente um;
 *   2. sobe o PDF para a pasta de anexos do Drive (privado, como os outros) e
 *      põe o anexo no card, com um comentário;
 *   3. move o .json para ENVIADAS (com o código do card no nome). O que não
 *      achar card em 3 dias vai para SEM CARD.
 *  O app lê essas duas pastas para mostrar onde cada requisição foi parar.
 * ============================================================================
 */

const RQC_PASTA_PADRAO = '/02 - EXTREME WIND/3 - SUPRIMENTOS/01 - ALMOXARIFADO/05 - BD/REQUISICOES PARA CARDS';
const RQC_DIAS_ESPERA = 3;
const RQC_MAX_MS = 240000; // para antes do limite de 6 min do gatilho

function rqcPasta_() { return prop_('RQC_PASTA', RQC_PASTA_PADRAO).replace(/\/+$/, ''); }

/** Rode uma vez: cria o gatilho de 1 em 1 minuto e as subpastas. */
function configurarRequisicoesCards() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'processarRequisicoesCards'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('processarRequisicoesCards').timeBased().everyMinutes(1).create();
  ['', '/ENVIADAS', '/SEM CARD', '/CARDS ABERTOS'].forEach(function (s) {
    try { dbxPortal_('https://api.dropboxapi.com/2/files/create_folder_v2', { path: rqcPasta_() + s, autorename: false }); }
    catch (e) { /* já existe */ }
  });
  PropertiesService.getScriptProperties().deleteProperty('RQC_REV_LISTA');
  avisar_('Requisições nos cards: gatilho de 1 minuto criado.\nPasta: ' + rqcPasta_());
}

/* CARDS ABERTOS: um arquivo vazio por card aberto (nova, separação, envio), com o nome
   "<código> ~ <projeto> ~ <solicitante> ~ <id do card>.card". O app lista essa pasta para a
   almoxarife escolher o card quando a requisição não veio de um arquivo de solicitação.
   Só é refeita quando o quadro muda (revisão do MAT_META). */
function rqcAtualizarListaCards_() {
  const props = PropertiesService.getScriptProperties();
  const rev = String(lerMeta_().rev);
  if (props.getProperty('RQC_REV_LISTA') === rev) return;
  const limpa = function (s) { return String(s || '').replace(/[\\\/:*?"<>|~\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); };
  const dados = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_MAT_CARDS).getDataRange().getValues();
  const quero = {};
  for (let l = 1; l < dados.length; l++) {
    if (!dados[l][0]) continue;
    let c; try { c = JSON.parse(dados[l][4]); } catch (e) { continue; }
    if (['nova', 'separacao', 'envio'].indexOf(c.columnId) < 0 || !c.id) continue;
    quero[[limpa(c.code), limpa(c.projeto), limpa(c.solicitante), String(c.id).replace(/[^\w-]/g, '')].join(' ~ ') + '.card'] = true;
  }
  const pasta = rqcPasta_() + '/CARDS ABERTOS';
  let tem = [];
  try {
    let r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder', { path: pasta, recursive: false, limit: 2000 }).getContentText());
    tem = r.entries || [];
    while (r.has_more) { r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder/continue', { cursor: r.cursor }).getContentText()); tem = tem.concat(r.entries || []); }
  } catch (e) {
    try { dbxPortal_('https://api.dropboxapi.com/2/files/create_folder_v2', { path: pasta, autorename: false }); } catch (e2) { /* já existe */ }
  }
  const nomes = {};
  tem.forEach(function (x) {
    if (x['.tag'] !== 'file') return;
    nomes[x.name] = true;
    if (!quero[x.name]) { try { dbxPortal_('https://api.dropboxapi.com/2/files/delete_v2', { path: x.path_display }); } catch (e) { /* já foi */ } }
  });
  const um = Utilities.newBlob(' ').getBytes();
  Object.keys(quero).forEach(function (n) {
    if (nomes[n]) return;
    try { dbxPortal_('https://content.dropboxapi.com/2/files/upload', { path: pasta + '/' + n, mode: 'overwrite', mute: true }, true, um); } catch (e) { /* tenta na próxima mudança */ }
  });
  try { rqcGravarSolicitacoes_(dados); } catch (e) { registrar_('APP', 'RQC_SOLICITACOES', 'FALHA', String(e).slice(0, 200)); }
  props.setProperty('RQC_REV_LISTA', rev);
}

/* SOLICITACOES/solicitacoes.json: os cards abertos (nova, separação, envio) que têm itens de material
   escolhidos na página (catálogo ou "item que não está na lista"). O app Movimentação de Equipamentos lê
   este arquivo para avisar das solicitações novas e carregar os itens na saída de material.
   Fica numa subpasta porque a raiz da pasta é a fila de requisições (.json) que este script processa. */
function rqcGravarSolicitacoes_(dados) {
  const lista = [];
  for (let l = 1; l < dados.length; l++) {
    if (!dados[l][0]) continue;
    let c; try { c = JSON.parse(dados[l][4]); } catch (e) { continue; }
    if (['nova', 'separacao', 'envio'].indexOf(c.columnId) < 0 || !c.id) continue;
    if (!Array.isArray(c.itens) || !c.itens.length) continue;
    lista.push({
      id: String(c.id), code: c.code || '', columnId: c.columnId, projeto: c.projeto || '', solicitante: c.solicitante || '',
      dataNecessidade: c.dataNecessidade || '', endereco: c.endereco || '', observacoes: c.observacoes || '',
      tipoSolicitacao: c.tipoSolicitacao || 'materiais', tecnicoMatricula: c.tecnicoMatricula || '', tecnicoNome: c.tecnicoNome || '',
      tipoProjeto: c.tipoProjeto || '', createdAt: c.createdAt || '', updatedAt: c.updatedAt || '', createdBy: c.createdBy || '',
      itens: c.itens.map(function (it) {
        return { id: it.id === null || it.id === undefined ? '' : String(it.id), descricao: it.descricao || '', um: it.um || '',
                 categoria: it.categoria || '', quantidade: Number(it.quantidade) || 0, avulso: !!it.avulso };
      })
    });
  }
  const corpo = JSON.stringify({ gerado_em: new Date().toISOString(), cards: lista });
  dbxPortal_('https://content.dropboxapi.com/2/files/upload',
    { path: rqcPasta_() + '/SOLICITACOES/solicitacoes.json', mode: 'overwrite', mute: true }, true,
    Utilities.newBlob(corpo, 'application/json').getBytes());
}

function processarRequisicoesCards() {
  const inicio = Date.now();
  try { ponteChecklistApp_(false); } catch (e) { registrar_('APP', 'PCA', 'FALHA', String(e).slice(0, 200)); }
  try { rqcAtualizarListaCards_(); } catch (e) { registrar_('APP', 'RQC_LISTA_CARDS', 'FALHA', String(e).slice(0, 200)); }
  let lista;
  try {
    lista = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder',
      { path: rqcPasta_(), recursive: false, limit: 200 }).getContentText()).entries || [];
  } catch (e) {
    registrar_('APP', 'RQC_LISTAR', 'FALHA', String(e).slice(0, 200));
    return;
  }
  const pendentes = lista.filter(function (x) { return x['.tag'] === 'file' && /\.json$/i.test(x.name); });
  if (!pendentes.length) return;

  // arquivo que já foi tentado sem achar card só é lido de novo quando o quadro muda (ou a cada hora, para o prazo de 3 dias)
  const cache = CacheService.getScriptCache(), rev = String(lerMeta_().rev);
  pendentes.forEach(function (meta) {
    if (Date.now() - inicio > RQC_MAX_MS) return;
    const chave = 'rqc_t_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, meta.name + '|' + meta.rev));
    if (cache.get(chave) === rev) return;
    try { if (rqcProcessarUm_(meta) === 'sem_card') cache.put(chave, rev, 3600); }
    catch (e) { registrar_('APP', 'RQC', 'FALHA', meta.name + ': ' + String(e).slice(0, 200)); }
  });
}

function rqcProcessarUm_(meta) {
  const info = JSON.parse(dbxPortal_('https://content.dropboxapi.com/2/files/download',
    { path: meta.path_display }, true).getContentText('UTF-8'));
  if (info && info.tipo === 'checklistEI') { pcaAvaliar_(info, meta); return; } // avaliação de checklist feita no app (PonteChecklistApp.gs)
  if (!info || !info.req || !info.pdf_base64) { rqcMover_(meta, 'SEM CARD', 'invalido'); return; }

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return; // tenta de novo no próximo ciclo
  let card = null, linha = 0;
  try {
    const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_MAT_CARDS);
    const dados = aba.getDataRange().getValues();
    const achado = rqcAcharCard_(dados, info);
    if (!achado) {
      const dias = (Date.now() - new Date(meta.server_modified || Date.now()).getTime()) / 864e5;
      if (dias >= RQC_DIAS_ESPERA) { rqcMover_(meta, 'SEM CARD', ''); return; }
      return 'sem_card';
    }
    card = achado.card; linha = achado.linha;

    const nomePdf = String(info.nome_pdf || (info.req + '.pdf'));
    const jaTem = (card.attachments || []).some(function (a) { return a.name === nomePdf && a.driveId; });
    // v1.9.0: o número da requisição do app fica num campo próprio do card
    // (busca do quadro e cabeçalho do card), além do comentário.
    card.requisicoes = card.requisicoes || [];
    const reqNova = !card.requisicoes.some(function (r) { return String(r.req) === String(info.req); });
    if (reqNova) card.requisicoes.push({ req: String(info.req), tipo: String(info.tipo || ''), em: new Date().toISOString() });
    if (!jaTem || reqNova) {
      const agora = new Date().toISOString();
      if (!jaTem) {
        const bytes = Utilities.base64Decode(info.pdf_base64);
        const arquivo = pastaAnexos_().createFile(Utilities.newBlob(bytes, 'application/pdf', nomePdf));
        arquivo.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        arquivo.setDescription('Requisição ' + info.req + ' registrada no app do almoxarifado.');
        card.attachments = card.attachments || [];
        card.attachments.push({
          id: 'att_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
          name: nomePdf, size: bytes.length, type: 'application/pdf', driveId: arquivo.getId(), thumbId: null,
          addedBy: 'Almoxarifado (app)', addedAt: agora
        });
        card.comments = card.comments || [];
        card.comments.push({ author: 'Almoxarifado (app)', text: 'Requisição ' + info.req + ' registrada no sistema. PDF anexado: ' + nomePdf + '.', ts: agora });
      }
      card.updatedAt = agora;
      const revAtual = Number(dados[linha - 1][3]) || 0;
      aba.getRange(linha, 1, 1, COLUNAS_MAT_CARDS.length).setValues([[
        String(card.id), card.code || '', card.columnId || '', revAtual + 1,
        JSON.stringify(card), new Date(), 'APP'
      ]]);
      bumparMeta_({});
      try { CacheService.getScriptCache().remove(CHAVE_IDS_ANEXOS + '_n'); } catch (e) { /* cache vence sozinho em 5 min */ }
      registrar_('APP', 'RQC_ANEXAR', 'OK', info.req + ' -> ' + (card.code || card.id));
    }
  } finally {
    trava.releaseLock();
  }
  rqcMover_(meta, 'ENVIADAS', card.code || card.id);
}

/** Card da solicitação: pelo anexo com o mesmo arquivo; senão, um único card aberto do mesmo projeto e solicitante.
 *  v1.9.0: a busca pelo arquivo só olha cards ABERTOS. Antes valia qualquer card não
 *  cancelado, e um nome genérico ("Solicitação de materiais.xlsx") levava o PDF para
 *  um card antigo, já concluído, de outra solicitação. */
const RQC_COLUNAS_ABERTAS = ['nova', 'separacao', 'envio', 'deslocamento'];

function rqcAcharCard_(dados, info) {
  const base = function (s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/\s*\(\d+\)(?=\.[a-z0-9]+$)/, '').replace(/\s+/g, ' ').trim();
  };
  const alvo = base(info.arquivo);
  const cards = [];
  for (let l = 1; l < dados.length; l++) {
    if (!dados[l][0]) continue;
    try { cards.push({ card: JSON.parse(dados[l][4]), linha: l + 1 }); } catch (e) { /* linha corrompida */ }
  }
  // card escolhido no app: vale ele, em qualquer coluna
  if (info.card_id) {
    const esc = cards.filter(function (x) { return String(x.card.id) === String(info.card_id); })[0];
    if (esc) return esc;
  }
  const recente = function (a, b) { return String(b.card.updatedAt || b.card.createdAt || '').localeCompare(String(a.card.updatedAt || a.card.createdAt || '')); };
  if (alvo) {
    const porArquivo = cards.filter(function (x) {
      return RQC_COLUNAS_ABERTAS.indexOf(x.card.columnId) >= 0 && (x.card.attachments || []).some(function (a) { return base(a.name) === alvo; });
    }).sort(recente);
    if (porArquivo.length) return porArquivo[0];
  }
  const proj = base(info.projeto), sol = base(info.solicitante);
  if (!proj) return null;
  const abertos = cards.filter(function (x) {
    const c = x.card;
    if (['nova', 'separacao', 'envio'].indexOf(c.columnId) < 0) return false;
    const p = base(c.projeto);
    if (!p || !(p === proj || p.indexOf(proj) >= 0 || proj.indexOf(p) >= 0)) return false;
    return !sol || !base(c.solicitante) || base(c.solicitante) === sol;
  });
  return abertos.length === 1 ? abertos[0] : null;
}

function rqcMover_(meta, sub, codigo) {
  const nome = meta.name.replace(/\.json$/i, '') + (codigo ? '__' + String(codigo).replace(/[\\\/:*?"<>|]/g, '-') : '') + '.json';
  dbxPortal_('https://api.dropboxapi.com/2/files/move_v2',
    { from_path: meta.path_display, to_path: rqcPasta_() + '/' + sub + '/' + nome, autorename: true });
}
