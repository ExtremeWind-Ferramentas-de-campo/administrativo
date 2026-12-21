/**
 * ============================================================================
 * VALIDAÇÃO DO CHECKLIST DE EQUIPAMENTOS INDIVIDUAIS PELO ALMOXARIFADO
 * (21/12/2026, portal v1.30.0)
 *
 * Cole como mais um script no projeto do portal (nome "ValidacaoChecklistEI")
 * e acrescente as 4 linhas de encaixe no switch do doPost (Codigo.gs):
 *
 *   case 'checklistsEIListar':   resposta = acaoChecklistsEIListar_(corpo);   break;
 *   case 'checklistEIDetalhe':   resposta = acaoChecklistEIDetalhe_(corpo);   break;
 *   case 'checklistEIFoto':      resposta = acaoChecklistEIFoto_(corpo);      break;
 *   case 'checklistEIDecidir':   resposta = acaoChecklistEIDecidir_(corpo);   break;
 *
 * DE ONDE VEM
 *  O técnico preenche o card "Equipamentos Individuais" da Ferramenta de Campo
 *  (Almoxarifado — Segurança). O Apps Script de lá (ChecklistEI.gs) grava em
 *    6 - PENDENCIA DE CHECKLIST/EQUIPAMENTOS INDIVIDUAIS (APP)/<Wnn>/
 *        indice.json                         um registro por técnico (o último envio)
 *        <data>_mat<mat>_<NOME>/dados.json   respostas
 *        <data>_mat<mat>_<NOME>/NN_<ITEM>.jpg uma foto por campo de foto
 *
 * QUEM VALIDA
 *  Quem tem setor Almoxarifado no cadastro do portal (aba USUARIOS), ou perfil
 *  ADMIN. A trava é aqui no servidor; a tela só esconde a aba.
 *
 * VALIDAR
 *  Cada foto é marcada Válida ou Inválida (inválida exige motivo). Tudo válido
 *  = APROVADO; alguma inválida = REPROVADO, com os motivos. A decisão fica em
 *    <Wnn>/decisoes.json   (só este script escreve nele)
 *  e o .xlsx da semana é refeito na hora:
 *    RELATÓRIO CHECK LIST <Wnn> - EQUIPAMENTOS INDIVIDUAIS (APP).xlsx
 *      aba "EQUIPAMENTOS INDIVIDUAIS": coluna Status preenchida
 *      aba "Status Consolidado": Técnico | Status | Motivo da Reprovação
 *  A decisão vale para AQUELE envio (recebidoEm). Se o técnico reenviar, o
 *  envio novo volta a aparecer como novo na aba Checklists.
 *
 *  O .xlsx é montado pela mesma função do ChecklistEI.gs (cópia em eiXlsxPortal_).
 *  Se mudar as colunas lá, mude aqui também.
 * ============================================================================
 */

const VCE_PASTA_PADRAO = '/02 - EXTREME WIND/3 - SUPRIMENTOS/01 - ALMOXARIFADO/05 - BD/6 - PENDENCIA DE CHECKLIST';
const VCE_SUB = 'EQUIPAMENTOS INDIVIDUAIS (APP)';
const VCE_SEMANAS = 6;              // semanas mostradas na aba (as mais recentes)
const VCE_CACHE = 'vce_lista_v1';
const VCE_CACHE_SEG = 60;
const VCE_MOTIVOS = [
  'Foto ilegível / borrada',
  'Etiqueta ou nº de série não aparece',
  'Equipamento diferente do informado',
  'Foto mostra defeito marcado como conforme',
  'Foto não é do equipamento',
  'Outro'
];

function vcePasta_() { return prop_('EI_PASTA_PORTAL', VCE_PASTA_PADRAO).replace(/\/+$/, ''); }
function vceSub_() { return vcePasta_() + '/' + VCE_SUB; }

/** Setor Almoxarifado (qualquer grafia) ou perfil ADMIN. */
function vcePodeValidar_(matricula) {
  const achado = acharPorMatricula_(abaUsuarios_(), matricula);
  const d = achado ? achado.dados : {};
  const setor = chaveTexto_(d.setor);
  const perfil = String(d.perfil || '').toUpperCase();
  return setor.indexOf('almox') > -1 || perfil === 'ADMIN';
}

function vceNome_(matricula) {
  const achado = acharPorMatricula_(abaUsuarios_(), matricula);
  return (achado && String(achado.dados.nome || '').trim()) || ('Matrícula ' + matricula);
}

function vcePermissao_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { erro: { ok: false, motivo: 'SESSAO' } };
  if (!vcePodeValidar_(matricula)) return { erro: { ok: false, motivo: 'SEM_PERMISSAO' } };
  return { matricula: matricula };
}

/* ---------- Dropbox ---------- */

function vceBaixarJson_(caminho) {
  try {
    return JSON.parse(dbxPortal_('https://content.dropboxapi.com/2/files/download',
      { path: caminho }, true).getContentText('UTF-8'));
  } catch (e) {
    if (/not_found|409/.test(String(e))) return null;
    throw e;
  }
}

function vceSubirJson_(caminho, obj) {
  dbxPortal_('https://content.dropboxapi.com/2/files/upload',
    { path: caminho, mode: 'overwrite', autorename: false, mute: true }, true,
    Utilities.newBlob(JSON.stringify(obj, null, 1), 'application/json').getBytes());
}

/** Pastas Wnn dentro de EQUIPAMENTOS INDIVIDUAIS (APP). Pasta ainda não criada -> []. */
function vceSemanasNaPasta_() {
  let r;
  try {
    r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder',
      { path: vceSub_(), recursive: false, limit: 500 }).getContentText());
  } catch (e) {
    if (/not_found/.test(String(e))) return [];
    throw e;
  }
  const out = [];
  for (let i = 0; i < 10; i++) {
    (r.entries || []).forEach(function (x) {
      if (x['.tag'] === 'folder' && /^W\d{1,2}$/i.test(x.name)) out.push({ sem: x.name.toUpperCase(), alterada: x.server_modified || '' });
    });
    if (!r.has_more) break;
    r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder/continue',
      { cursor: r.cursor }).getContentText());
  }
  return out;
}

/** Junta índice + decisões das semanas mais recentes. Guardado 1 min. */
function vceMontarLista_(forcar) {
  const cache = CacheService.getScriptCache();
  if (!forcar) {
    const hit = cache.get(VCE_CACHE);
    if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  }
  const semanas = [];
  vceSemanasNaPasta_().forEach(function (s) {
    const indice = vceBaixarJson_(vceSub_() + '/' + s.sem + '/indice.json') || [];
    if (!indice.length) return;
    const decisoes = vceBaixarJson_(vceSub_() + '/' + s.sem + '/decisoes.json') || {};
    let ultimo = '';
    const envios = indice.map(function (x) {
      if (String(x.recebidoEm) > ultimo) ultimo = String(x.recebidoEm);
      const d = decisoes[String(x.mat)];
      const vale = d && d.recebidoEm === x.recebidoEm;
      return {
        sem: s.sem, mat: String(x.mat), tecnico: x.tecnico, parque: x.parque, data: x.data,
        recebidoEm: x.recebidoEm, qtdFotos: x.qtdFotos, equipamentoNC: x.equipamentoNC,
        checklist: x.checklist, observacoes: x.observacoes, foraDoNome: x.foraDoNome || [],
        reenvios: x.reenvios || 0, pasta: x.pasta,
        status: vale ? d.status : 'nova', motivo: vale ? d.motivo : '',
        decididoPor: vale ? d.por : null, decididoEm: vale ? d.em : ''
      };
    });
    semanas.push({ sem: s.sem, ultimo: ultimo, envios: envios });
  });
  // mais recente primeiro (W01 de janeiro vem antes de W52 de dezembro pela data do envio)
  semanas.sort(function (a, b) { return String(b.ultimo).localeCompare(String(a.ultimo)); });
  const lista = semanas.slice(0, VCE_SEMANAS);
  try { cache.put(VCE_CACHE, JSON.stringify(lista), VCE_CACHE_SEG); } catch (e) { /* grande demais: segue sem cache */ }
  return lista;
}

function vceAchar_(lista, sem, mat) {
  const s = lista.filter(function (x) { return x.sem === String(sem || '').toUpperCase(); })[0];
  if (!s) return null;
  return s.envios.filter(function (x) { return x.mat === String(mat || ''); })[0] || null;
}

/* ---------- ações ---------- */

/** Aba Checklists: semanas com os envios e a decisão de cada um. Quem não valida recebe podeValidar:false. */
function acaoChecklistsEIListar_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { ok: false, motivo: 'SESSAO' };
  if (!vcePodeValidar_(matricula)) return { ok: true, podeValidar: false, semanas: [] };
  let lista;
  try { lista = vceMontarLista_(!!p.forcar); }
  catch (e) { registrar_(matricula, 'VCE_LISTAR', 'FALHA', String(e).slice(0, 200)); return { ok: false, motivo: 'DROPBOX' }; }
  return {
    ok: true, podeValidar: true, motivos: VCE_MOTIVOS,
    semanas: lista.map(function (s) {
      return { sem: s.sem, envios: s.envios.map(function (x) { const c = Object.assign({}, x); delete c.pasta; return c; }) };
    })
  };
}

/** Respostas do envio + lista das fotos (sem o conteúdo; cada foto vem por checklistEIFoto). */
function acaoChecklistEIDetalhe_(p) {
  const ok = vcePermissao_(p);
  if (ok.erro) return ok.erro;
  const item = vceAchar_(vceMontarLista_(false), p.sem, p.mat);
  if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  let dados = null;
  try { dados = vceBaixarJson_(item.pasta + '/dados.json'); } catch (e) { /* segue sem as respostas */ }
  let fotos = [];
  try {
    const r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder',
      { path: item.pasta, recursive: false, limit: 100 }).getContentText());
    fotos = (r.entries || []).filter(function (x) { return x['.tag'] === 'file' && /\.jpe?g$/i.test(x.name); })
      .map(function (x) { return x.name; }).sort();
  } catch (e) {
    registrar_(ok.matricula, 'VCE_DETALHE', 'FALHA', item.sem + ' mat ' + item.mat + ': ' + String(e).slice(0, 200));
    return { ok: false, motivo: 'DROPBOX' };
  }
  const decisoes = vceBaixarJson_(vceSub_() + '/' + item.sem + '/decisoes.json') || {};
  const d = decisoes[item.mat];
  const c = Object.assign({}, item); delete c.pasta;
  return {
    ok: true, envio: c, respostas: (dados && dados.respostas) || {},
    fotos: fotos.map(function (n) {
      return { arquivo: n, titulo: n.replace(/^\d+_/, '').replace(/\.jpe?g$/i, '').replace(/-/g, ' ') };
    }),
    decisao: d && d.recebidoEm === item.recebidoEm ? d : null
  };
}

/** Uma foto do envio, em base64 (abre na tela sem link público e sem salvar no aparelho). */
function acaoChecklistEIFoto_(p) {
  const ok = vcePermissao_(p);
  if (ok.erro) return ok.erro;
  const item = vceAchar_(vceMontarLista_(false), p.sem, p.mat);
  if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  const arquivo = String(p.arquivo || '');
  if (!/^[\w .()-]+\.jpe?g$/i.test(arquivo)) return { ok: false, motivo: 'DADOS' };
  try {
    const r = dbxPortal_('https://content.dropboxapi.com/2/files/download',
      { path: item.pasta + '/' + arquivo }, true);
    return { ok: true, base64: Utilities.base64Encode(r.getContent()) };
  } catch (e) {
    return { ok: false, motivo: 'SEM_ARQUIVO' };
  }
}

/**
 * p: { sem, mat, recebidoEm, fotos:[{ arquivo, valida:true|false, motivo, obs }] }
 * Todas válidas -> APROVADO. Alguma inválida -> REPROVADO com os motivos.
 */
function acaoChecklistEIDecidir_(p) {
  const ok = vcePermissao_(p);
  if (ok.erro) return ok.erro;
  const matricula = ok.matricula;
  const fotos = Array.isArray(p.fotos) ? p.fotos : [];
  if (!fotos.length) return { ok: false, motivo: 'DADOS' };
  for (let i = 0; i < fotos.length; i++) {
    if (fotos[i].valida !== true && fotos[i].valida !== false) return { ok: false, motivo: 'FALTA_FOTO' };
    if (fotos[i].valida === false && !String(fotos[i].motivo || '').trim()) return { ok: false, motivo: 'SEM_MOTIVO' };
  }

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const item = vceAchar_(vceMontarLista_(true), p.sem, p.mat);
    if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
    if (item.recebidoEm !== String(p.recebidoEm || '')) return { ok: false, motivo: 'REENVIADO' };   // técnico mandou de novo enquanto a tela estava aberta
    if (item.status !== 'nova') return { ok: false, motivo: 'JA_DECIDIDO' };

    const invalidas = fotos.filter(function (f) { return f.valida === false; });
    const status = invalidas.length ? 'REPROVADO' : 'APROVADO';
    const titulo = function (arq) { return String(arq).replace(/^\d+_/, '').replace(/\.jpe?g$/i, '').replace(/-/g, ' '); };
    const motivo = invalidas.map(function (f) {
      const obs = String(f.obs || '').trim();
      return titulo(f.arquivo) + ': ' + String(f.motivo).trim() + (obs ? ' (' + obs + ')' : '');
    }).join('; ').slice(0, 1500) || '-';

    const agora = new Date().toISOString();
    const caminho = vceSub_() + '/' + item.sem + '/decisoes.json';
    const decisoes = vceBaixarJson_(caminho) || {};
    decisoes[item.mat] = {
      recebidoEm: item.recebidoEm, status: status, motivo: motivo,
      fotos: fotos.map(function (f) {
        return { arquivo: String(f.arquivo), valida: f.valida === true,
                 motivo: f.valida === false ? String(f.motivo).trim().slice(0, 120) : '',
                 obs: String(f.obs || '').trim().slice(0, 300) };
      }),
      por: { matricula: String(matricula), nome: vceNome_(matricula) }, em: agora,
      origem: 'Portal Administrativo - Solicitação de Materiais > Checklists'
    };
    vceSubirJson_(caminho, decisoes);

    // planilha da semana refeita com o status
    let planilha = '';
    try { planilha = vceRefazerXlsx_(item.sem, decisoes); }
    catch (e) { registrar_(matricula, 'VCE_XLSX', 'FALHA', item.sem + ': ' + String(e).slice(0, 200)); }

    CacheService.getScriptCache().remove(VCE_CACHE);
    registrar_(matricula, status === 'APROVADO' ? 'VCE_APROVAR' : 'VCE_REPROVAR', 'OK', item.sem + ' mat ' + item.mat);
    return { ok: true, status: status, motivo: motivo, planilha: planilha, planilhaOk: !!planilha };
  } catch (e) {
    registrar_(matricula, 'VCE_DECIDIR', 'FALHA', String(p.sem) + ' mat ' + String(p.mat) + ': ' + String(e).slice(0, 200));
    return { ok: false, motivo: 'DROPBOX' };
  } finally {
    trava.releaseLock();
  }
}

/* ---------- planilha da semana ---------- */

function vceRefazerXlsx_(sem, decisoes) {
  const indice = vceBaixarJson_(vceSub_() + '/' + sem + '/indice.json') || [];
  const linhas = vceAplicarDecisoes_(indice, decisoes);
  const tz = Session.getScriptTimeZone() || 'America/Sao_Paulo';
  const nome = 'RELATÓRIO CHECK LIST ' + sem + ' - EQUIPAMENTOS INDIVIDUAIS (APP).xlsx';
  const xlsx = eiXlsxPortal_(linhas, Utilities.formatDate(new Date(), tz, 'dd/MM/yyyy HH:mm'));
  dbxPortal_('https://content.dropboxapi.com/2/files/upload',
    { path: vcePasta_() + '/' + nome, mode: 'overwrite', autorename: false, mute: true }, true, xlsx.getBytes());
  return nome;
}

/** Status e motivo da decisão que vale para o envio atual de cada técnico; sem decisão = em branco. */
function vceAplicarDecisoes_(indice, decisoes) {
  return indice.map(function (x) {
    const d = decisoes[String(x.mat)];
    const vale = d && d.recebidoEm === x.recebidoEm;
    const c = Object.assign({}, x);
    c.status = vale ? d.status : '';
    c.motivo = vale ? (d.status === 'REPROVADO' ? d.motivo : '-') : '';
    c.avaliado = !!vale;
    return c;
  });
}

/* Cópia do eiXlsx do ChecklistEI.gs (Ferramenta de Campo). Mesmas colunas.
   Status Consolidado lista só quem já foi avaliado. */
function eiXlsxPortal_(indice, geradoEm) {
  const esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  const col = function (i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const cel = function (c, r, v, st) { return '<c r="' + col(c) + r + '" t="inlineStr" s="' + (st || 0) + '"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>'; };
  const aba = function (cab, linhas, larg, nota) {
    const rows = ['<row r="1">' + cab.map(function (h, i) { return cel(i, 1, h, 1); }).join('') + '</row>'];
    linhas.forEach(function (l, j) { rows.push('<row r="' + (j + 2) + '">' + l.map(function (v, i) { return cel(i, j + 2, v, 2); }).join('') + '</row>'); });
    const rn = linhas.length + 3;
    rows.push('<row r="' + rn + '">' + cel(0, rn, nota, 3) + '</row>');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      + '<cols>' + larg.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>'
      + '<sheetData>' + rows.join('') + '</sheetData></worksheet>';
  };
  const nota = 'Gerado automaticamente em ' + geradoEm + '. Não edite: é refeito a cada envio e a cada avaliação.';
  const ei = aba(['Sem', 'Data', 'Técnico', 'Parque', 'Equipamento', 'Checklist', 'Foto Inserida', 'Quantidade de Fotos', 'Observações', 'Status'],
    indice.map(function (x) { return [x.sem, x.data, x.tecnico, x.parque, x.equipamentoNC, x.checklist, x.fotoInserida, String(x.qtdFotos), x.observacoes, x.status]; }),
    [7, 17, 34, 28, 34, 34, 12, 12, 60, 20], nota);
  const st = aba(['Técnico', 'Status', 'Motivo da Reprovação'],
    indice.filter(function (x) { return x.avaliado; })
      .sort(function (a, b) { return String(a.tecnico).localeCompare(String(b.tecnico), 'pt-BR'); })
      .map(function (x) { return [x.tecnico, x.status, x.motivo]; }),
    [40, 22, 70], nota);
  const partes = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="EQUIPAMENTOS INDIVIDUAIS" sheetId="1" r:id="rId1"/><sheet name="Status Consolidado" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
      + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts>'
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1D7A4B"/><bgColor indexed="64"/></patternFill></fill></fills>'
      + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD0D7DE"/></left><right style="thin"><color rgb="FFD0D7DE"/></right><top style="thin"><color rgb="FFD0D7DE"/></top><bottom style="thin"><color rgb="FFD0D7DE"/></bottom><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="top" wrapText="1"/></xf>'
      + '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': ei,
    'xl/worksheets/sheet2.xml': st
  };
  const blobs = Object.keys(partes).map(function (n) { return Utilities.newBlob(partes[n], 'application/xml', n); });
  return Utilities.zip(blobs, 'relatorio.xlsx');
}

/** Rode à mão no editor para conferir (não grava nada): pasta, semanas e envios. */
function testarValidacaoChecklistEI() {
  Logger.log('Pasta: ' + vceSub_());
  const lista = vceMontarLista_(true);
  Logger.log('Semanas: ' + lista.length);
  lista.forEach(function (s) {
    const por = {};
    s.envios.forEach(function (x) { por[x.status] = (por[x.status] || 0) + 1; });
    Logger.log('  ' + s.sem + ': ' + s.envios.length + ' envio(s) ' + JSON.stringify(por));
  });
}
