/* Gerador do PercentuaisRDO.gs (Portal Administrativo).
   Copia, sem alterar, as regras dos percentuais do quadro do RDO da Reunião Diária.
   Uso (na raiz do repositório do portal, com o repositório do site ao lado):
     node apps-script/gerador-percentuais/gera_pct.js \
       ../extreme-wind-app-mobile/www/dashboard-reuniao-diaria.html \
       regras_rd.tmp.js \
       apps-script/gerador-percentuais/molde.gs \
       ../extreme-wind-app-mobile/LEIA-ME.md \
       apps-script/PercentuaisRDO.gs
   Sem Node instalado: ELECTRON_RUN_AS_NODE=1 "<VS Code>/Code.exe" no lugar de node.
   Depois: colar o PercentuaisRDO.gs no Apps Script e rodar testarPercentuaisRdo(). */
// Extrai da página da RD, sem alterar uma vírgula, as funções e tabelas usadas nos percentuais do quadro do RDO.
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8').replace(/\r\n/g, '\n');
function bloco(ini, abre, fecha) {
  let i = html.indexOf(abre, ini), n = 0;
  for (let j = i; j < html.length; j++) {
    if (html[j] === abre) n++; else if (html[j] === fecha) { n--; if (!n) return html.slice(ini, j + 1); }
  }
  throw new Error('sem fim');
}
function func(nome) {
  const re = new RegExp('\\n  (async )?function ' + nome + '\\(');
  const m = re.exec(html); if (!m) throw new Error('não achei ' + nome);
  return bloco(m.index + 3, '{', '}');
}
function obj(nome, abre, fecha) {
  const i = html.indexOf('\n  const ' + nome + ' = '); if (i < 0) throw new Error('não achei ' + nome);
  return bloco(i + 3, abre, fecha) + ';';
}
const FUNCS = ['normalizeTurbina','dataAnaliseParaChave','dataExpParaChave','normalizeBlade','normalizeTipoReparo','normalizeParqueAnalise',
  'buscarAnaliseTurbina','pctNum','ehFimDeSemana','calcularObra','situacaoNaDataRdo','normalizeDateExp','pctGvizParaInteiro',
  'normalizeTxt','classifLookup','matchGrupoPalavras','classificaPorObservacao','classificaBucket','parseHoraMinutos','ehAlmocoJanta','computeRdoStats'];
const OBJS = [['TIPO_TO_BUCKET','{','}'],['ATIVIDADE_TO_TIPO_FALLBACK','{','}'],['ATIVIDADES_PRODUTIVAS','{','}'],
  ['OBS_EXCECOES_LITERAIS','{','}'],['OBS_STANDBY_KEYWORDS','[',']'],['OBS_SETUP_KEYWORDS','[',']'],['OBS_PRODUTIVO_KEYWORDS','[',']']];
const partes = OBJS.map(o => obj(o[0], o[1], o[2])).concat(FUNCS.map(func));
const codigo = partes.join('\n\n');
new Function(codigo);   // confere que o recorte é JavaScript válido
fs.writeFileSync(process.argv[3], codigo);
console.log('ok', FUNCS.length, 'funções', OBJS.length, 'tabelas', codigo.length, 'caracteres');

// ---- monta o PercentuaisRDO.gs (só quando recebe o 4º argumento) ----
if (process.argv[4]) {
  const semAsync = t => t.replace(/^async function /, 'function ').replace(/\bawait /g, '');
  const loaders = ['loadPlanoReparos', 'loadPlanejadoPorTurbina'].map(n => semAsync(func(n)));
  const consts = [html.match(/\n  const ANALISE_SHEET_ID = [^\n]*/)[0].trim(), html.match(/\n  const ANALISE_GVIZ_URL = [^\n]*/)[0].trim()];
  const versao = (fs.readFileSync(process.argv[5], 'utf8').match(/### (v\d+\.\d+\.\d+)/) || [])[1] || '?';
  const tpl = fs.readFileSync(process.argv[4], 'utf8');
  const recuo = s => s.split('\n').map(l => l ? '  ' + l : l).join('\n');
  const saida = tpl
    .replace('@@VERSAO_RD@@', versao)
    .replace('@@CODIGO_RD@@', () => recuo(consts.concat(partes, loaders).join('\n\n')));
  new Function(saida.replace(/^const |^let /gm, 'var '));
  fs.writeFileSync(process.argv[6], saida);
  console.log('gerado', process.argv[6], 'RD', versao, saida.length, 'caracteres');
}
