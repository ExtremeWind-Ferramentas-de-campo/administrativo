/**
 * PREENCHIMENTO AUTOMÁTICO DA PLANILHA DA LOGÍSTICA PELO PORTAL (07/12/2026)
 * ---------------------------------------------------------------------------
 * Faz no servidor do portal o mesmo que o preencher_logistica_portal.py fazia no PC
 * (pedido do Robson), sem depender de computador ligado.
 *
 * Preenche na Controle_Logistico_Requisicoes.xlsx (Dropbox, aba "Sheet1") SÓ o bloco
 * "PREENCHIMENTO LOGÍSTICA" (colunas H a N), a partir do que já aconteceu na
 * Solicitação de Materiais. Nunca mexe nas colunas A-G (Almoxarifado), nunca cria nem
 * apaga linha e NUNCA escreve por cima de célula preenchida.
 *
 * Regras (cada uma só vale se a célula estiver VAZIA):
 *  1. Card entrou em "Em deslocamento" (em_deslocamento_desde da aba ENVIOS_PORTAL):
 *       H = data em que entrou | J = EM TRAJETO (só se ainda está em deslocamento)
 *  2. Card "Concluído" com status Entregue:
 *       J = ENTREGUE, só nas linhas em que o Almoxarifado já marcou F = ENVIADO
 *  3. Assinatura (ou foto do comprovante) VALIDADA no portal:
 *       N = data da validação | J = ENTREGUE
 *  Cancelado, Nova solicitação e Separação: não mexe.
 * Linha: col. A = código da requisição ou "PAINEL <código do card>". Linhas com F ou J =
 * CANCELADO são ignoradas. Mais de uma linha possível numa requisição solta: não preenche.
 *
 * Segurança da gravação:
 *  - altera só as células, direto no XML da aba; os outros arquivos do .xlsx voltam iguais
 *    (conferido byte a byte depois de recompactar);
 *  - confere que nenhuma outra célula de A a N mudaria (senão aborta);
 *  - cópia de segurança em 02 - ENTREGA MATERIAIS/backups_fila antes de gravar;
 *  - upload só se a planilha não mudou desde o download (rev do Dropbox): se alguém da
 *    Logística salvou no meio, não grava e tenta de novo na próxima rodada;
 *  - não grava se houver "cópia em conflito" da planilha na pasta.
 *
 * INSTALAÇÃO (uma vez):
 *  1. Cole este arquivo no projeto do Supervisorio e salve.
 *  2. Rode testarPreencherLogistica()  -> só simula e mostra no registro o que faria.
 *  3. Rode testarGravacaoEmCopia()      -> grava uma CÓPIA em backups_fila/TESTE_...xlsx
 *     (abra no Excel para conferir). A planilha real não é tocada.
 *  4. Rode configurarPreencherLogistica() -> cria o acionador de 30 em 30 minutos.
 *     Ele só age de segunda a sábado, das 07:30 às 20:00.
 * Usa as propriedades do Dropbox que o portal já tem (DROPBOX_APP_KEY/SECRET/REFRESH_TOKEN)
 * e as funções dbxPortal_ (StatusEHS.gs), enviosPortalPublico_ (EnviosPortal.gs) e
 * registrar_ (Codigo.gs).
 */

const PL_PASTA_PADRAO = '/02 - EXTREME WIND/3 - SUPRIMENTOS/01 - ALMOXARIFADO/02 - ENTREGA MATERIAIS';
const PL_ARQUIVO = 'Controle_Logistico_Requisicoes.xlsx';
const PL_RELATORIO = 'preenchimento_logistica_portal.json';
const PL_ABA = 'Sheet1';
const PL_COLS_LOG = 'HIJKLMN';          // bloco da Logística: nunca escrever fora dele
const PL_FUSO = 'America/Bahia';        // UTC-3, sem horário de verão
const PL_JANELA = { dias: [1, 2, 3, 4, 5, 6], de: '07:30', ate: '20:00' };   // 1 = segunda
const PL_USUARIO = 'AUTOMACAO';
const PL_HANDLER = 'preencherLogisticaPortal';

function plPasta_() {
  const p = PropertiesService.getScriptProperties().getProperty('PL_PASTA') || PL_PASTA_PADRAO;
  return p.replace(/\/+$/, '');
}

/* ============================ PONTOS DE ENTRADA ============================ */

/** Acionador (30 em 30 min). Grava na planilha real. */
function preencherLogisticaPortal() {
  if (!plDentroDaJanela_()) return 'fora da janela';
  return plExecutar_({ aplicar: true });
}

/** Só simula: mostra no registro o que faria. Não grava nada. */
function testarPreencherLogistica() {
  const r = plExecutar_({ aplicar: false });
  Logger.log(JSON.stringify(r, null, 1));
  return r;
}

/** Faz tudo, mas grava numa CÓPIA (backups_fila/TESTE_...xlsx). Se não houver nada a
 *  preencher hoje, escreve "TESTE PORTAL" numa célula vazia da col. K, só na cópia. */
function testarGravacaoEmCopia() {
  const r = plExecutar_({ aplicar: true, copia: true });
  Logger.log(JSON.stringify(r, null, 1));
  return r;
}

/** Cria (ou recria) o acionador de 30 em 30 minutos. */
function configurarPreencherLogistica() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === PL_HANDLER; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger(PL_HANDLER).timeBased().everyMinutes(30).create();
  Logger.log('Acionador criado: ' + PL_HANDLER + ' a cada 30 min (age seg-sáb, ' + PL_JANELA.de + '-' + PL_JANELA.ate + ').');
}

/** Desliga o acionador. */
function desligarPreencherLogistica() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === PL_HANDLER; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  Logger.log('Acionador removido.');
}

function plDentroDaJanela_(agora) {
  const d = agora || new Date();
  const dia = Number(Utilities.formatDate(d, PL_FUSO, 'u'));
  const hm = Utilities.formatDate(d, PL_FUSO, 'HH:mm');
  return PL_JANELA.dias.indexOf(dia) > -1 && hm >= PL_JANELA.de && hm <= PL_JANELA.ate;
}

/* ================================ EXECUÇÃO ================================ */

function plExecutar_(op) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    return plExecutarSemTrava_(op);
  } catch (e) {
    const msg = String(e && e.message || e);
    // planilha alterada entre o download e o upload: normal, tenta na próxima rodada
    const conflito = /conflict/i.test(msg) && op.aplicar && !op.copia;
    try { registrar_(PL_USUARIO, 'MAT_PLANILHA', conflito ? 'ADIADO' : 'FALHA', msg.slice(0, 500)); } catch (e2) { /* sem LOG */ }
    if (!conflito) throw e;
    return { ok: false, motivo: 'PLANILHA_MUDOU', detalhe: msg.slice(0, 200) };
  } finally {
    trava.releaseLock();
  }
}

function plExecutarSemTrava_(op) {
  const pasta = plPasta_();
  const caminho = pasta + '/' + PL_ARQUIVO;

  // 1. cópia em conflito na pasta: não grava
  const conflitos = plListar_(pasta).filter(function (n) {
    return n.indexOf(PL_ARQUIVO.replace(/\.xlsx$/i, '')) === 0 && /conflit|conflict/i.test(n);
  });
  if (conflitos.length && op.aplicar && !op.copia) {
    registrar_(PL_USUARIO, 'MAT_PLANILHA', 'NAO_GRAVADO', 'cópia em conflito na pasta: ' + conflitos.join(', '));
    return { ok: false, motivo: 'COPIA_EM_CONFLITO', arquivos: conflitos };
  }

  // 2. situação do portal (mesma fonte do GET público ?acao=enviosPortal)
  const portal = enviosPortalPublico_();
  if (!portal || !portal.ok) return { ok: false, motivo: 'PORTAL_SEM_DADOS' };

  // 3. baixa a planilha (e a rev, para o upload seguro)
  const resp = dbxPortal_('https://content.dropboxapi.com/2/files/download', { path: caminho }, true);
  const meta = plMetaDownload_(resp);
  const original = resp.getBlob().setContentType('application/zip');
  const partes = Utilities.unzip(original);
  const porNome = {};
  partes.forEach(function (b) { porNome[b.getName()] = b; });
  const nomeXml = plCaminhoSheet_(plTexto_(porNome['xl/workbook.xml']), plTexto_(porNome['xl/_rels/workbook.xml.rels']), PL_ABA);
  const xml = plTexto_(porNome[nomeXml]);
  const compart = porNome['xl/sharedStrings.xml'] ? plSharedStrings_(plTexto_(porNome['xl/sharedStrings.xml'])) : [];
  const cel = plLerCelulas_(xml, compart);

  // 4. decide o que preencher
  const plano = plPlanejar_(portal.itens || [], cel);
  if (op.copia && !Object.keys(plano.alteracoes).length) plTesteK_(cel, plano);

  const rel = {
    gerado_em: new Date().toISOString(), executor: 'Apps Script do portal (PreencherLogistica.gs)',
    modo: op.copia ? 'teste em cópia' : (op.aplicar ? 'aplicar' : 'simulação'),
    aplicado: false, backup: null, copia: null, rev_lida: meta.rev,
    preenchidos: plano.feitos, pulados: plano.pulados
  };
  if (!op.aplicar || !Object.keys(plano.alteracoes).length) {
    if (op.aplicar && !op.copia) plGravarRelatorio_(pasta, rel, false);
    return rel;
  }

  // 5. monta o XML novo e confere célula por célula
  const novoXml = plGravarCelulas_(xml, plano.alteracoes, plEstilosRef_(cel));
  plConferir_(cel, plLerCelulas_(novoXml, compart), plano.alteracoes);

  // 6. recompacta e confere: a aba nova e os outros arquivos iguais aos originais
  const novas = partes.map(function (b) {
    return b.getName() === nomeXml ? Utilities.newBlob(novoXml, 'application/xml', nomeXml) : b;
  });
  const zipado = Utilities.zip(novas, PL_ARQUIVO);
  plConferirZip_(partes, Utilities.unzip(zipado.setContentType('application/zip')), nomeXml, novoXml);
  const bytes = zipado.getBytes();
  const carimbo = Utilities.formatDate(new Date(), PL_FUSO, 'yyyy-MM-dd_HHmm');

  if (op.copia) {
    const destino = pasta + '/backups_fila/TESTE_preenchimento_portal_' + carimbo + '.xlsx';
    dbxPortal_('https://content.dropboxapi.com/2/files/upload',
      { path: destino, mode: 'add', autorename: true, mute: true }, true, bytes);
    rel.copia = destino;
    rel.aplicado = true;
    registrar_(PL_USUARIO, 'MAT_PLANILHA', 'TESTE', 'cópia de teste gravada: ' + destino);
    return rel;
  }

  // 7. backup e upload seguro (só se a rev não mudou)
  const backup = pasta + '/backups_fila/' + PL_ARQUIVO.replace(/\.xlsx$/i, '') + '_' + carimbo + '_pre-portal.xlsx';
  dbxPortal_('https://api.dropboxapi.com/2/files/copy_v2',
    { from_path: caminho, to_path: backup, autorename: true });
  dbxPortal_('https://content.dropboxapi.com/2/files/upload',
    { path: caminho, mode: { '.tag': 'update', update: meta.rev }, autorename: false, mute: false }, true, bytes);
  rel.aplicado = true;
  rel.backup = backup;
  plGravarRelatorio_(pasta, rel, true);
  registrar_(PL_USUARIO, 'MAT_PLANILHA', 'OK', plano.feitos.length + ' célula(s): ' +
    plano.feitos.map(function (f) { return f.celula + '=' + f.valor; }).join(', ').slice(0, 700));
  return rel;
}

/* ============================ DROPBOX / ARQUIVOS ============================ */

function plTexto_(blob) {
  if (!blob) throw new Error('Arquivo esperado não está dentro do .xlsx');
  return blob.getDataAsString('UTF-8');
}

function plMetaDownload_(resp) {
  const h = resp.getAllHeaders ? resp.getAllHeaders() : resp.getHeaders();
  let bruto = '';
  Object.keys(h).forEach(function (k) { if (k.toLowerCase() === 'dropbox-api-result') bruto = h[k]; });
  const meta = JSON.parse(Array.isArray(bruto) ? bruto[0] : bruto);
  if (!meta.rev) throw new Error('Download sem rev do Dropbox');
  return meta;
}

function plListar_(pasta) {
  const nomes = [];
  let r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder',
    { path: pasta, recursive: false, limit: 2000 }).getContentText());
  r.entries.forEach(function (x) { nomes.push(x.name); });
  while (r.has_more) {
    r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder/continue', { cursor: r.cursor }).getContentText());
    r.entries.forEach(function (x) { nomes.push(x.name); });
  }
  return nomes;
}

/** Relatório no mesmo arquivo de sempre. Sem mudança e sem novidade nos pulados: não regrava
 *  (evita sincronizar o Dropbox de todos a cada 30 min). */
function plGravarRelatorio_(pasta, rel, aplicou) {
  const props = PropertiesService.getScriptProperties();
  const assinatura = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,
    JSON.stringify([rel.preenchidos, rel.pulados]), Utilities.Charset.UTF_8));
  if (!aplicou && props.getProperty('PL_ULTIMO_RELATORIO') === assinatura) return;
  dbxPortal_('https://content.dropboxapi.com/2/files/upload',
    { path: pasta + '/' + PL_RELATORIO, mode: 'overwrite', autorename: false, mute: true }, true,
    Utilities.newBlob(JSON.stringify(rel, null, 1), 'application/json').getBytes());
  props.setProperty('PL_ULTIMO_RELATORIO', assinatura);
}

/* ============================== XLSX (XML) ============================== */

function plColNum_(letras) {
  let n = 0;
  for (let i = 0; i < letras.length; i++) n = n * 26 + (letras.charCodeAt(i) - 64);
  return n;
}

function plDesescapar_(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (m, e) {
    if (e === 'amp') return '&'; if (e === 'lt') return '<'; if (e === 'gt') return '>';
    if (e === 'quot') return '"'; if (e === 'apos') return "'";
    return String.fromCodePoint(e.charAt(1) === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  });
}

function plEscapar_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function plCaminhoSheet_(wb, rels, nome) {
  const esc = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('<sheet\\b[^>]*\\bname="' + esc + '"[^>]*\\br:id="([^"]+)"').exec(wb);
  if (!m) throw new Error('Aba ' + nome + ' não encontrada');
  const lista = rels.match(/<Relationship\b[^>]*>/g) || [];
  for (let i = 0; i < lista.length; i++) {
    if (lista[i].indexOf('Id="' + m[1] + '"') > -1) {
      const alvo = /Target="([^"]+)"/.exec(lista[i])[1];
      return alvo.charAt(0) === '/' ? alvo.slice(1) : 'xl/' + alvo;
    }
  }
  throw new Error('Relação da aba ' + nome + ' não encontrada');
}

function plSharedStrings_(xml) {
  const out = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = re.exec(xml))) {
    const t = m[1].match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
    out.push(plDesescapar_(t.map(function (x) { return x.replace(/^<t\b[^>]*>|<\/t>$/g, ''); }).join('')));
  }
  return out;
}

function plReRow_() { return /<row\b[^>]*\br="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g; }
function plReCell_() { return /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; }

/** {linha: {coluna: {attrs, corpo, val}}} das colunas A-N. */
function plLerCelulas_(xml, compart) {
  const out = {};
  const reRow = plReRow_();
  let m;
  while ((m = reRow.exec(xml))) {
    const ln = Number(m[1]);
    const cels = {};
    const reCell = plReCell_();
    let c;
    const corpoRow = m[2] || '';
    while ((c = reCell.exec(corpoRow))) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]);
      if (!ref || plColNum_(ref[1]) > 14) continue;
      const corpo = c[2] || '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(corpo);
      const ts = corpo.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g);
      let val;
      if (ts) val = plDesescapar_(ts.map(function (x) { return x.replace(/^<t\b[^>]*>|<\/t>$/g, ''); }).join(''));
      else if (v && /\bt="s"/.test(c[1]) && compart && compart.length) val = compart[Number(v[1])] || '';
      else val = v ? plDesescapar_(v[1]) : '';
      cels[ref[1]] = { attrs: c[1], corpo: corpo, val: val };
    }
    out[ln] = cels;
  }
  return out;
}

function plEstilo_(attrs) {
  const m = /\bs="(\d+)"/.exec(attrs || '');
  return m ? m[1] : null;
}

/** Estilo de referência por coluna: o da última linha (>= 3) em que a coluna está preenchida. */
function plEstilosRef_(cel) {
  const ref = {};
  Object.keys(cel).map(Number).sort(function (a, b) { return a - b; }).forEach(function (ln) {
    if (ln < 3) return;
    PL_COLS_LOG.split('').forEach(function (col) {
      const c = cel[ln][col];
      if (c && c.val !== '') ref[col] = plEstilo_(c.attrs);
    });
  });
  return ref;
}

function plSerial_(iso) {   // 'aaaa-mm-dd' -> número de série do Excel
  const p = iso.split('-').map(Number);
  return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(1899, 11, 30)) / 86400000);
}

function plMontarCelula_(ref, s, valor) {
  const st = s ? ' s="' + s + '"' : '';
  if (valor && valor.data) return '<c r="' + ref + '"' + st + ' t="n"><v>' + plSerial_(valor.data) + '</v></c>';
  return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t>' + plEscapar_(valor) + '</t></is></c>';
}

/** alteracoes: {linha: {coluna: valor}}. Altera só essas células. */
function plGravarCelulas_(xml, alteracoes, estilosRef) {
  return xml.replace(plReRow_(), function (bloco, lnTxt) {
    const ln = Number(lnTxt);
    if (!alteracoes[ln]) return bloco;
    if (/\/>$/.test(bloco) && bloco.indexOf('</row>') === -1) bloco = bloco.slice(0, -2) + '></row>';
    const abre = bloco.slice(0, bloco.indexOf('>') + 1);
    let corpo = bloco.slice(abre.length, bloco.length - '</row>'.length);
    Object.keys(alteracoes[ln]).sort(function (a, b) { return plColNum_(a) - plColNum_(b); }).forEach(function (col) {
      const valor = alteracoes[ln][col];
      const ref = col + ln;
      const mc = new RegExp('<c\\b[^>]*\\br="' + ref + '"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/c>)').exec(corpo);
      let s = estilosRef[col];
      if (mc) {
        if (s == null) s = plEstilo_(mc[0]);
        corpo = corpo.slice(0, mc.index) + plMontarCelula_(ref, s, valor) + corpo.slice(mc.index + mc[0].length);
      } else {
        let pos = corpo.length;
        const reCell = plReCell_();
        let c;
        while ((c = reCell.exec(corpo))) {
          const r = /\br="([A-Z]+)\d+"/.exec(c[1]);
          if (r && plColNum_(r[1]) > plColNum_(col)) { pos = c.index; break; }
        }
        corpo = corpo.slice(0, pos) + plMontarCelula_(ref, s, valor) + corpo.slice(pos);
      }
    });
    return abre + corpo + '</row>';
  });
}

function plConferir_(antes, depois, alteracoes) {
  const linhas = {};
  Object.keys(antes).forEach(function (l) { linhas[l] = 1; });
  Object.keys(depois).forEach(function (l) { linhas[l] = 1; });
  Object.keys(linhas).forEach(function (ln) {
    'ABCDEFGHIJKLMN'.split('').forEach(function (col) {
      const a1 = ((antes[ln] || {})[col] || { val: '' }).val;
      const d1 = ((depois[ln] || {})[col] || { val: '' }).val;
      const pedido = (alteracoes[ln] || {})[col];
      if (pedido === undefined) {
        if (a1 !== d1) throw new Error('ABORTADO: ' + col + ln + ' mudaria sem querer');
      } else {
        const esperado = pedido && pedido.data ? String(plSerial_(pedido.data)) : String(pedido);
        if (d1 !== esperado) throw new Error('ABORTADO: ' + col + ln + ' ficou ' + d1 + ', esperado ' + esperado);
      }
    });
  });
}

function plConferirZip_(originais, relidos, nomeXml, novoXml) {
  if (originais.length !== relidos.length) throw new Error('ABORTADO: o .xlsx novo tem ' + relidos.length + ' arquivos, eram ' + originais.length);
  const md5 = function (b) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, b.getBytes())); };
  const novos = {};
  relidos.forEach(function (b) { novos[b.getName()] = b; });
  originais.forEach(function (b) {
    const n = novos[b.getName()];
    if (!n) throw new Error('ABORTADO: ' + b.getName() + ' sumiu do .xlsx novo');
    if (b.getName() === nomeXml) {
      if (n.getDataAsString('UTF-8') !== novoXml) throw new Error('ABORTADO: aba gravada diferente do esperado');
    } else if (md5(n) !== md5(b)) {
      throw new Error('ABORTADO: ' + b.getName() + ' mudou ao recompactar');
    }
  });
}

/* ================================ REGRAS ================================ */

function plToks_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .split(/[^A-Z0-9]+/).filter(function (t) { return t; });
}

function plProjToks_(s) {
  const fora = { EPIS: 1, EPI: 1, TIME: 1, DOS: 1, DAS: 1 };
  const out = {};
  plToks_(s).forEach(function (t) { if (t.length > 2 && !fora[t]) out[t] = 1; });
  return out;
}

function plCruza_(a, b) {
  return Object.keys(a).some(function (t) { return b[t]; });
}

/** ISO do portal -> 'aaaa-mm-dd' no fuso local (ou null). */
function plDataLocal_(iso) {
  if (!iso) return null;
  const s = String(iso);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return Utilities.formatDate(d, PL_FUSO, 'yyyy-MM-dd');
}

function plVazio_(v) { return v == null || String(v).trim() === ''; }

/** Decide o que preencher. Devolve {alteracoes: {linha:{col:valor}}, feitos, pulados}. */
function plPlanejar_(itens, cel) {
  const val = function (ln, col) {
    const c = (cel[ln] || {})[col];
    return !c || c.val === '' ? null : c.val;
  };
  const porId = {};
  Object.keys(cel).forEach(function (l) {
    const ln = Number(l);
    if (ln >= 3 && val(ln, 'A')) {
      const k = String(val(ln, 'A')).trim().toUpperCase();
      (porId[k] = porId[k] || []).push(ln);
    }
  });
  const motivos = { H: 'entrou em Em deslocamento no portal', N: 'assinatura/comprovante validado no portal', J: 'situação no portal' };
  const alteracoes = {}, feitos = [], pulados = [];

  itens.forEach(function (it) {
    const coluna = it.coluna;
    if (coluna !== 'deslocamento' && coluna !== 'concluido') return;
    const desl = plDataLocal_(it.em_deslocamento_desde);
    let validado = null;
    if (it.assinatura === 'validada') validado = plDataLocal_(it.assinatura_em);
    if (!validado && it.foto === 'validada') validado = plDataLocal_(it.foto_validada_em);
    const entregue = coluna === 'concluido' && String(it.status || '').toLowerCase() === 'entregue';
    if (!(desl || validado || entregue)) return;

    const ehCard = it.tipo === 'card';
    const chave = String(ehCard ? 'PAINEL ' + it.card : it.requisicao).trim().toUpperCase();
    let linhas = (porId[chave] || []).filter(function (ln) {
      return plToks_(val(ln, 'F')).join(' ') !== 'CANCELADO' && plToks_(val(ln, 'J')).join(' ') !== 'CANCELADO';
    });
    if (linhas.length > 1 || ehCard) {
      const pt = plProjToks_(it.projeto);
      const comProj = linhas.filter(function (ln) { return plCruza_(pt, plProjToks_(val(ln, 'E'))); });
      // card de EPI ("PAINEL REQ-..."): uma linha por pessoa -> preenche todas (as do mesmo projeto,
      // quando o projeto bate). Requisição solta repetida: só se sobrar UMA.
      if (comProj.length || !ehCard) linhas = comProj;
    }
    if (!linhas.length) {
      if (desl || validado) pulados.push({ requisicao: it.requisicao, card: it.card, motivo: 'sem linha na planilha' });
      return;
    }
    if (linhas.length > 1 && !ehCard) {
      pulados.push({ requisicao: it.requisicao, card: it.card, linhas: linhas, motivo: 'mais de uma linha possível; não preenchi' });
      return;
    }

    const quer = {};
    if (desl) {
      quer.H = { data: desl };
      if (coluna === 'deslocamento' && !validado) quer.J = 'EM TRAJETO';
    }
    if (entregue || validado) quer.J = 'ENTREGUE';
    if (validado) quer.N = { data: validado };

    linhas.forEach(function (ln) {
      const fAlmox = plToks_(val(ln, 'F')).join(' ');
      // card só "Concluído" (sem deslocamento nem comprovante) não prova que AQUELA linha saiu:
      // exige que o Almoxarifado já tenha marcado ENVIADO (col. F).
      if (!desl && !validado && fAlmox !== 'ENVIADO') {
        if (plVazio_(val(ln, 'J'))) {
          pulados.push({ requisicao: it.requisicao, card: it.card, linhas: [ln],
                         motivo: 'card concluído no portal, mas o Almoxarifado marca F=' + (fAlmox || 'vazio') + '; não preenchi' });
        }
        return;
      }
      Object.keys(quer).forEach(function (col) {
        if (PL_COLS_LOG.indexOf(col) === -1) throw new Error('coluna fora do bloco da Logística: ' + col);
        alteracoes[ln] = alteracoes[ln] || {};
        if (plVazio_(val(ln, col)) && alteracoes[ln][col] === undefined) {
          const v = quer[col];
          alteracoes[ln][col] = v;
          feitos.push({ linha: ln, celula: col + ln,
                        valor: v.data ? v.data.split('-').reverse().join('/') : v,
                        requisicao: it.requisicao, card: it.card, motivo: motivos[col],
                        aviso: fAlmox !== 'ENVIADO' ? 'Almoxarifado ainda marca F=' + (fAlmox || 'vazio') : '' });
        }
      });
    });
  });
  Object.keys(alteracoes).forEach(function (ln) { if (!Object.keys(alteracoes[ln]).length) delete alteracoes[ln]; });
  return { alteracoes: alteracoes, feitos: feitos, pulados: pulados };
}

/** Só no teste em cópia, quando não há nada real a preencher: "TESTE PORTAL" na 1ª K vazia. */
function plTesteK_(cel, plano) {
  const linhas = Object.keys(cel).map(Number).filter(function (l) { return l >= 3 && cel[l].A && cel[l].A.val; })
    .sort(function (a, b) { return b - a; });
  for (let i = 0; i < linhas.length; i++) {
    const c = cel[linhas[i]].K;
    if (!c || c.val === '') {
      plano.alteracoes[linhas[i]] = { K: 'TESTE PORTAL' };
      plano.feitos.push({ linha: linhas[i], celula: 'K' + linhas[i], valor: 'TESTE PORTAL', motivo: 'só no teste em cópia' });
      return;
    }
  }
}
