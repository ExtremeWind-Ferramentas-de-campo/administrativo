/**
 * ============================================================================
 * PONTE DOS CHECKLISTS COM O APP "MOVIMENTAÇÃO DE EQUIPAMENTOS" (23/12/2026)
 *
 * O Almoxarifado valida o checklist de Equipamentos Individuais dentro do app.
 * O app só conversa com o Dropbox e só lê texto, então:
 *
 *  1. PORTAL -> APP: ponteChecklistApp_ grava em  05 - BD/CHECKLISTS PARA O APP/
 *       lista.json                         semanas, envios, motivos e resultados
 *       <Wnn>_mat<mat>_<envio>.json        respostas e situação de cada foto
 *       <Wnn>_mat<mat>_<envio>_f<n>.json   as fotos em base64
 *     Só refaz quando algo muda na pasta dos checklists (cursor do Dropbox).
 *  2. APP -> PORTAL: o app grava um .json com tipo "checklistEI" na fila
 *     REQUISICOES PARA CARDS. RequisicoesCards.gs chama pcaAvaliar_, que usa a
 *     mesma vceDecidir_ do portal (decisoes.json, planilha da semana e sino).
 *
 * Não precisa de gatilho novo: roda no processarRequisicoesCards (1 minuto).
 * Usa ValidacaoChecklistEI.gs (vceDetalhe_, vceDecidir_) e RequisicoesCards.gs.
 * ============================================================================
 */

const PCA_PASTA_PADRAO = '/02 - EXTREME WIND/3 - SUPRIMENTOS/01 - ALMOXARIFADO/05 - BD/CHECKLISTS PARA O APP';
const PCA_INTERVALO_SEG = 170;      // confere mudanças a cada ~3 min
const PCA_MAX_MS = 100000;          // publica no máximo 100 s por rodada; o resto fica para o próximo minuto
const PCA_FOTOS_LOTE = 8;           // fotos por arquivo (o app lê arquivos de até 5 MB)
const PCA_MAX_CHARS = 1000000;

function pcaPasta_() { return prop_('PCA_PASTA', PCA_PASTA_PADRAO).replace(/\/+$/, ''); }

/** true quando a pasta dos checklists mudou desde a última conferência. */
function pcaMudou_(props) {
  const cursor = props.getProperty('PCA_CURSOR');
  if (cursor) {
    try {
      const r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder/continue', { cursor: cursor }).getContentText());
      if (!(r.entries || []).length && !r.has_more) return false;
    } catch (e) { /* cursor vencido: refaz */ }
  }
  // o cursor é tirado antes de ler: o que chegar durante a publicação conta como mudança na próxima vez
  const n = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder/get_latest_cursor', { path: vceSub_(), recursive: true }).getContentText());
  props.setProperty('PCA_PENDENTE', '1');
  props.setProperty('PCA_CURSOR', n.cursor);
  return true;
}

function ponteChecklistApp_(forcar) {
  const cache = CacheService.getScriptCache(), props = PropertiesService.getScriptProperties();
  if (cache.get('pca_rodando')) return;
  // envio que falhou espera cada vez mais (5 min até 1 h); mudança nova na pasta não espera
  const pendente = props.getProperty('PCA_PENDENTE') === '1' && !cache.get('pca_espera');
  if (!forcar && !pendente && cache.get('pca_visto')) return;
  cache.put('pca_rodando', '1', 330);
  try {
    if (!forcar && !pendente) {
      cache.put('pca_visto', '1', PCA_INTERVALO_SEG);
      if (!pcaMudou_(props)) return;
    }
    props.setProperty('PCA_PENDENTE', pcaPublicar_() ? '0' : '1');
  } finally { cache.remove('pca_rodando'); }
}

function pcaEsperar_(falhou) {
  const props = PropertiesService.getScriptProperties();
  if (!falhou) { props.deleteProperty('PCA_FALHAS'); return; }
  const n = Number(props.getProperty('PCA_FALHAS') || 0) + 1;
  props.setProperty('PCA_FALHAS', String(n));
  CacheService.getScriptCache().put('pca_espera', '1', Math.min(300 * n, 3600));
}

/** Grava os arquivos que faltam e a lista. -> true quando tudo coube nesta rodada. */
function pcaPublicar_() {
  const inicio = Date.now(), pasta = pcaPasta_();
  const antes = vceBaixarJson_(pasta + '/lista.json') || {};
  const velhos = {};
  (antes.semanas || []).forEach(function (s) { s.envios.forEach(function (e) { velhos[s.sem + '|' + e.mat] = e; }); });

  const lista = vceMontarLista_(true), usados = {};
  let completo = true, falhou = false, faltouTempo = false;
  const semanas = lista.map(function (s) {
    return { sem: s.sem, envios: s.envios.map(function (x) {
      const e = Object.assign({}, x); delete e.pasta;
      const sig = [x.recebidoEm, x.status, x.rodada, x.reenvioEm, x.prazoPerdido].join('|');
      const v = velhos[s.sem + '|' + x.mat];
      const mesmo = v && v.recebidoEm === x.recebidoEm;
      e.arquivo = mesmo ? (v.arquivo || '') : ''; e.sig = mesmo ? (v.sig || '') : ''; e.partes = mesmo ? (v.partes || []) : [];
      if (e.sig !== sig) {
        if (Date.now() - inicio > PCA_MAX_MS) { completo = false; faltouTempo = true; }
        else {
          try { pcaEnvio_(pasta, lista, x, e); e.sig = sig; }
          catch (err) { completo = false; falhou = true; registrar_('APP', 'PCA_ENVIO', 'FALHA', s.sem + ' mat ' + x.mat + ': ' + String(err).slice(0, 200)); }
        }
      }
      if (e.arquivo) usados[e.arquivo] = true;
      e.partes.forEach(function (p) { usados[p.arquivo] = true; });
      return e;
    }) };
  });

  vceSubirJson_(pasta + '/lista.json', { gerado_em: new Date().toISOString(), motivos: VCE_MOTIVOS, semanas: semanas, resultados: pcaResultados_() });

  // arquivos desta ponte que saíram da lista (semana antiga ou checklist reenviado); os originais ficam na pasta da semana
  Object.keys(velhos).forEach(function (k) {
    [velhos[k].arquivo].concat((velhos[k].partes || []).map(function (p) { return p.arquivo; })).forEach(function (n) {
      if (!n || usados[n]) return;
      try { dbxPortal_('https://api.dropboxapi.com/2/files/delete_v2', { path: pasta + '/' + n }); } catch (e) { /* já foi */ }
    });
  });
  if (!faltouTempo) pcaEsperar_(falhou);
  return completo;
}

/** Respostas e fotos de um envio. Foto já publicada não é mandada de novo. */
function pcaEnvio_(pasta, lista, x, e) {
  const det = vceDetalhe_('APP', { sem: x.sem, mat: x.mat }, lista);
  if (!det.ok) throw new Error('detalhe ' + det.motivo);
  const base = x.sem + '_mat' + String(x.mat).replace(/\W/g, '') + '_' + String(x.recebidoEm).replace(/\D/g, '');
  const ja = {};
  e.partes.forEach(function (p) { p.fotos.forEach(function (n) { ja[n] = true; }); });
  const faltam = [];
  det.fotos.forEach(function (f) {
    [f.semFoto && !f.atual ? '' : (f.atual || f.arquivo), f.novo].forEach(function (n) { if (n && !ja[n]) { ja[n] = true; faltam.push(n); } });
  });
  for (let i = 0; i < faltam.length; i += PCA_FOTOS_LOTE) {
    const nomes = faltam.slice(i, i + PCA_FOTOS_LOTE), img = pcaFotos_(x.pasta, nomes);
    let bloco = {}, tam = 0;
    const gravar = function () {
      const lidos = Object.keys(bloco);
      if (!lidos.length) return;
      const nome = base + '_f' + (e.partes.length + 1) + '.json';
      vceSubirJson_(pasta + '/' + nome, { imagens: bloco });
      e.partes.push({ arquivo: nome, fotos: lidos });
      bloco = {}; tam = 0;
    };
    nomes.forEach(function (n) {
      if (tam && tam + img[n].length > PCA_MAX_CHARS) gravar();
      bloco[n] = img[n]; tam += img[n].length;
    });
    gravar();
  }
  e.arquivo = base + '.json';
  vceSubirJson_(pasta + '/' + e.arquivo, { envio: det.envio, respostas: det.respostas, fotos: det.fotos, decisao: det.decisao });
}

/** { arquivo: base64 }. Pede as fotos juntas ao Dropbox; a que falhar é baixada sozinha. */
function pcaFotos_(origem, nomes) {
  const out = {};
  try {
    const r = JSON.parse(dbxPortal_('https://content.dropboxapi.com/2/files/get_thumbnail_batch', {
      entries: nomes.map(function (n) { return { path: origem + '/' + n, format: 'jpeg', size: 'w2048h1536', mode: 'strict' }; })
    }).getContentText());
    (r.entries || []).forEach(function (t, i) { if (t['.tag'] === 'success' && t.thumbnail) out[nomes[i]] = t.thumbnail; });
  } catch (e) { /* baixa uma a uma */ }
  nomes.forEach(function (n) {
    if (!out[n]) out[n] = Utilities.base64Encode(dbxPortal_('https://content.dropboxapi.com/2/files/download', { path: origem + '/' + n }, true).getContent());
  });
  return out;
}

/* ---------- avaliação feita no app ---------- */

function pcaResultados_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PCA_RESULTADOS') || '[]'); } catch (e) { return []; }
}

/** info: { tipo:'checklistEI', id, sem, mat, recebidoEm, rodada, fotos, por_nome } */
function pcaAvaliar_(info, meta) {
  const id = String(info.id || meta.name), res = pcaResultados_();
  if (!res.some(function (r) { return r.id === id; })) {
    const nome = String(info.por_nome || 'Almoxarifado').trim().slice(0, 80) + ' (app Movimentação)';
    const r = vceDecidir_('APP', nome, info, 'App Movimentação de Equipamentos > Checklists');
    // passageiro: fica na fila e tenta no próximo minuto, por até 2 h
    const idade = Date.now() - new Date(meta.server_modified || Date.now()).getTime();
    if (!r.ok && (r.motivo === 'OCUPADO' || r.motivo === 'DROPBOX') && idade < 7200000) return;
    res.push({ id: id, ok: !!r.ok, status: r.status || '', erro: r.ok ? '' : String(r.motivo || 'erro'), planilhaOk: r.planilhaOk !== false, em: new Date().toISOString() });
    PropertiesService.getScriptProperties().setProperty('PCA_RESULTADOS', JSON.stringify(res.slice(-30)));
    PropertiesService.getScriptProperties().setProperty('PCA_PENDENTE', '1');
  }
  try { dbxPortal_('https://api.dropboxapi.com/2/files/create_folder_v2', { path: rqcPasta_() + '/CHECKLISTS AVALIADOS', autorename: false }); } catch (e) { /* já existe */ }
  rqcMover_(meta, 'CHECKLISTS AVALIADOS', '');
  ponteChecklistApp_(true);
}
