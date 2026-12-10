/**
 * ============================================================================
 * MÓDULO: FREQUÊNCIA E ASSIDUIDADE (Ponto Sólides x RDO)
 * Cole como novo arquivo (Arquivo > + > Script, nome "Frequencia") no mesmo
 * projeto do portal (Supervisorio). Usa validarSessao_, abaUsuarios_,
 * acharPorMatricula_ e registrar_ do Codigo.gs.
 *
 * QUEM ALIMENTA: o bot Ponto x RDO (Python). Todo dia ele confere as batidas
 * do Sólides com a equipe do RDO e manda 1 linha por técnico x dia x parque
 * (acao 'frequenciaGravar', com a chave FREQ_CHAVE das Propriedades do script).
 * Mandar o mesmo dia de novo SUBSTITUI as linhas daquele dia (data + parque + matrícula).
 *
 * QUEM VÊ: só ADMIN, SUPERVISOR e DIRETORIA (dados de ponto e localização de
 * outras pessoas). USUARIO recebe SEM_PERMISSAO. EM TESTE: só a matrícula 166
 * (Robson), em FREQ_MATRICULAS_TESTE.
 *
 * ABA FREQ_DIARIO (planilha do portal, nasce sozinha no 1º envio)
 *   data | cliente | parque | matricula | nome | rdo_ini | rdo_fim | entrada | saida |
 *   horas_ponto_min | horas_rdo_min | situacao | falta | atraso_min | saida_antes_min |
 *   sem_saida | ajuste_manual | dois_rdos | nota_local | m_parque | m_aceitavel |
 *   m_trajeto | m_hospedagem | m_sem_local | ocorrencias | atualizado_em | detalhe
 * detalhe = JSON com o que o PDF mostra (distâncias, conferência com o carro, hospedagem,
 * subestação, placa). Coluna acrescentada na v1.13.0; linhas antigas ficam sem ela.
 *
 * INSTALAR
 *   1. Colar este arquivo.
 *   2. No doPost do Codigo.gs, junto dos outros case:
 *        case 'frequenciaDados':  resposta = acaoFrequenciaDados_(corpo);  break;
 *        case 'frequenciaGravar': resposta = acaoFrequenciaGravar_(corpo); break;
 *   3. Rodar configurarFrequencia() uma vez: cria a chave FREQ_CHAVE e mostra no log
 *      (vai no arquivo de configuração do bot, nunca no site).
 *   4. Implantar > Gerenciar implantações > Nova versão.
 * ============================================================================
 */

const ABA_FREQ = 'FREQ_DIARIO';
const COLUNAS_FREQ = ['data', 'cliente', 'parque', 'matricula', 'nome', 'rdo_ini', 'rdo_fim', 'entrada', 'saida',
  'horas_ponto_min', 'horas_rdo_min', 'situacao', 'falta', 'atraso_min', 'saida_antes_min',
  'sem_saida', 'ajuste_manual', 'dois_rdos', 'nota_local', 'm_parque', 'm_aceitavel',
  'm_trajeto', 'm_hospedagem', 'm_sem_local', 'ocorrencias', 'atualizado_em', 'detalhe'];
/* chave curta usada entre bot, servidor e tela  ->  coluna da aba */
const CAMPOS_FREQ = {
  d: 'data', cli: 'cliente', pq: 'parque', mat: 'matricula', nome: 'nome', ri: 'rdo_ini', rf: 'rdo_fim',
  ent: 'entrada', sai: 'saida', hp: 'horas_ponto_min', hr: 'horas_rdo_min', sev: 'situacao', falta: 'falta',
  atraso: 'atraso_min', antes: 'saida_antes_min', incomp: 'sem_saida', ajuste: 'ajuste_manual', dois: 'dois_rdos',
  nota: 'nota_local', p: 'm_parque', a: 'm_aceitavel', t: 'm_trajeto', h: 'm_hospedagem', s: 'm_sem_local',
  oc: 'ocorrencias', det: 'detalhe'
};
const PERFIS_FREQ = ['ADMIN', 'SUPERVISOR', 'DIRETORIA'];
/* EM TESTE: com a lista preenchida, só essas matrículas leem os dados (além do perfil).
   A partir de segunda 14/12/2026 a lista fica vazia sozinha e libera para os perfis acima. */
const FREQ_MATRICULAS_TESTE = (new Date() < new Date('2026-12-14T00:00:00-03:00')) ? ['166'] : [];
const FREQ_MAX_DIAS = 93;          // maior período por consulta
const FREQ_MAX_LINHAS_ENVIO = 3000;

function abaFreq_(criar) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(ABA_FREQ);
  if (!aba && criar) {
    aba = ss.insertSheet(ABA_FREQ);
    aba.getRange(1, 1, 1, COLUNAS_FREQ.length).setValues([COLUNAS_FREQ])
       .setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
    aba.setFrozenRows(1);
    aba.getRange('A:A').setNumberFormat('@');                  // data ISO aaaa-mm-dd como texto
    aba.getRange('D:D').setNumberFormat('@');                  // matrícula
    aba.getRange('F:I').setNumberFormat('@');                  // horários hh:mm
  }
  return aba;
}

function configurarFrequencia() {
  const props = PropertiesService.getScriptProperties();
  let chave = props.getProperty('FREQ_CHAVE');
  if (!chave) {
    chave = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('FREQ_CHAVE', chave);
  }
  abaFreq_(true);
  Logger.log('Aba ' + ABA_FREQ + ' pronta. Chave do bot (FREQ_CHAVE): ' + chave);
}

function isoFreq_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Sao_Paulo', 'yyyy-MM-dd');
  const t = String(v || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : '';
}

/* ---------- leitura pela tela ---------- */
function acaoFrequenciaDados_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { ok: false, motivo: 'SESSAO' };
  const achado = acharPorMatricula_(abaUsuarios_(), matricula);
  const perfil = achado ? String(achado.dados.perfil || '').toUpperCase() : '';
  if (PERFIS_FREQ.indexOf(perfil) === -1) return { ok: false, motivo: 'SEM_PERMISSAO' };
  if (FREQ_MATRICULAS_TESTE.length && FREQ_MATRICULAS_TESTE.indexOf(String(matricula).replace(/\D/g, '')) === -1)
    return { ok: false, motivo: 'SEM_PERMISSAO' };

  const ini = isoFreq_(p.ini), fim = isoFreq_(p.fim);
  if (!ini || !fim || fim < ini) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  const dias = (new Date(fim) - new Date(ini)) / 86400000;
  if (dias > FREQ_MAX_DIAS) return { ok: false, motivo: 'PERIODO_LONGO' };

  const aba = abaFreq_(false);
  if (!aba || aba.getLastRow() < 2) return { ok: true, linhas: [], atualizado: '' };
  const v = aba.getDataRange().getValues();
  const cab = v[0].map(String);
  const idx = {};
  Object.keys(CAMPOS_FREQ).forEach(function (k) { idx[k] = cab.indexOf(CAMPOS_FREQ[k]); });
  const iAt = cab.indexOf('atualizado_em');
  const NUM = ['hp', 'hr', 'atraso', 'antes', 'nota', 'p', 'a', 't', 'h', 's'];
  const BOOL = ['falta', 'incomp', 'ajuste', 'dois'];
  let atualizado = null;
  const linhas = [];
  for (let l = 1; l < v.length; l++) {
    const d = isoFreq_(v[l][idx.d]);
    if (!d || d < ini || d > fim) continue;
    const o = {};
    Object.keys(idx).forEach(function (k) {
      if (idx[k] < 0) return;
      let x = v[l][idx[k]];
      if (NUM.indexOf(k) > -1) x = (x === '' || x === null) ? null : Number(x);
      else if (BOOL.indexOf(k) > -1) x = x === true || String(x).toUpperCase() === 'TRUE' || x === 1;
      else if (k === 'det') { try { x = x ? JSON.parse(String(x)) : null; } catch (e) { x = null; } }
      else x = String(x == null ? '' : x);
      o[k] = x;
    });
    o.d = d;
    linhas.push(o);
    if (iAt > -1 && v[l][iAt] instanceof Date && (!atualizado || v[l][iAt] > atualizado)) atualizado = v[l][iAt];
  }
  return { ok: true, linhas: linhas,
           atualizado: atualizado ? Utilities.formatDate(atualizado, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') : '' };
}

/* ---------- gravação pelo bot ---------- */
function acaoFrequenciaGravar_(p) {
  const chave = PropertiesService.getScriptProperties().getProperty('FREQ_CHAVE');
  if (!chave || String(p.chave || '') !== chave) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const novas = Array.isArray(p.linhas) ? p.linhas : [];
  if (!novas.length || novas.length > FREQ_MAX_LINHAS_ENVIO) return { ok: false, motivo: 'DADOS_INVALIDOS' };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const aba = abaFreq_(true);
    if (aba.getLastColumn() < COLUNAS_FREQ.length)            // aba da v1.12.0: acrescenta a coluna detalhe
      aba.getRange(1, 1, 1, COLUNAS_FREQ.length).setValues([COLUNAS_FREQ]);
    const dias = {};
    novas.forEach(function (o) { const d = isoFreq_(o.d); if (d) dias[d] = true; });

    // mantém as linhas de outros dias; os dias enviados são trocados inteiros
    const v = aba.getLastRow() > 1 ? aba.getRange(2, 1, aba.getLastRow() - 1, COLUNAS_FREQ.length).getValues() : [];
    const ficam = v.filter(function (r) { return !dias[isoFreq_(r[0])]; });
    const agora = new Date();
    const entram = novas.filter(function (o) { return isoFreq_(o.d); }).map(function (o) {
      return COLUNAS_FREQ.map(function (col) {
        if (col === 'atualizado_em') return agora;
        const k = Object.keys(CAMPOS_FREQ).filter(function (c) { return CAMPOS_FREQ[c] === col; })[0];
        let x = o[k];
        if (col === 'data') return isoFreq_(x);
        if (col === 'ocorrencias') return String(x || '').slice(0, 1000);
        if (col === 'detalhe') return x ? JSON.stringify(x).slice(0, 40000) : '';
        return x === null || x === undefined ? '' : x;
      });
    });
    const tudo = ficam.concat(entram).sort(function (a, b) {
      return String(a[0]).localeCompare(String(b[0])) || String(a[2]).localeCompare(String(b[2]));
    });
    if (v.length) aba.getRange(2, 1, v.length, COLUNAS_FREQ.length).clearContent();
    if (tudo.length) aba.getRange(2, 1, tudo.length, COLUNAS_FREQ.length).setValues(tudo);
    registrar_('bot', 'FREQUENCIA', 'OK', entram.length + ' linhas; dias ' + Object.keys(dias).sort().join(', '));
    return { ok: true, gravadas: entram.length, dias: Object.keys(dias).length };
  } finally {
    lock.releaseLock();
  }
}

/* Teste no editor: lê o último mês da aba sem precisar de sessão. */
function testarFrequencia() {
  const aba = abaFreq_(false);
  Logger.log(aba ? ('Linhas na aba: ' + (aba.getLastRow() - 1)) : 'Aba ainda não existe: rode configurarFrequencia().');
}
