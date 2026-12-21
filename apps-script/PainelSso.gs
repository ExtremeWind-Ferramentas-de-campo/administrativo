/* ===========================================================================
   LOGIN ÚNICO — CAMINHO DE VOLTA: o Portal abre o Painel Geral (21/12/2026)
   ---------------------------------------------------------------------------
   O Painel já abre o Portal (acaoSessaoExterna_, no Codigo.gs). Este arquivo
   faz o sentido contrário, sem a pessoa digitar senha de novo:

   1. 'codigoPainel' { token }  — quem está logado no Portal pede um código.
      Este servidor confere a sessão, sorteia um código de uso único (40
      letras/números, vale 2 minutos) e guarda no cache SÓ a impressão dele,
      ligada à matrícula.
   2. O navegador abre o Painel com #ewPortal=CODIGO (o "#" não vai para
      nenhum servidor, e o Painel apaga o código da barra de endereço na hora).
   3. O servidor do Painel (login da conta extwindlog) troca o código aqui,
      em 'trocarCodigoPainel' { codigo }. O código some na primeira troca.

   O navegador nunca diz "sou a matrícula X": quem diz é este servidor.
   Quem entra no Painel por aqui precisa ter conta ATIVA no Painel (o Painel
   confere do lado dele). Tudo fica na aba LOG, ação SESSAO_PAINEL.
   =========================================================================== */

const SSO_PAINEL_SEG = 120;
const SSO_PAINEL_PREFIXO = 'SSO_PAINEL_';
const SSO_PAINEL_FORMATO = /^[A-Za-z0-9]{40}$/;

/** No cache fica só a impressão (SHA-256) do código, nunca o código. */
function ssoPainelChave_(codigo) {
  return SSO_PAINEL_PREFIXO + Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(codigo), Utilities.Charset.UTF_8
  ).map(function (b) { return ((b < 0 ? b + 256 : b).toString(16)).padStart(2, '0'); }).join('');
}

/** { token } -> { ok, codigo, validadeSeg } */
function acaoCodigoPainel_(p) {
  const matricula = validarSessao_(p.token);
  if (!matricula) return { ok: false, motivo: 'SESSAO' };

  const achado = acharPorMatricula_(abaUsuarios_(), matricula);
  if (!achado) return { ok: false, motivo: 'SESSAO' };
  if (String(achado.dados.status).toUpperCase() !== 'ATIVO') return { ok: false, motivo: 'INATIVO' };

  const codigo = gerarAleatorio_(40);
  CacheService.getScriptCache().put(ssoPainelChave_(codigo), String(achado.dados.matricula), SSO_PAINEL_SEG);
  registrar_(achado.dados.matricula, 'SESSAO_PAINEL', 'OK', 'código gerado para abrir o Painel Geral');
  return { ok: true, codigo: codigo, validadeSeg: SSO_PAINEL_SEG };
}

/** Chamado pelo servidor do Painel. { codigo } -> { ok, matricula, nome } (uma vez só). */
function acaoTrocarCodigoPainel_(p) {
  const codigo = String(p.codigo || '').trim();
  if (!SSO_PAINEL_FORMATO.test(codigo)) return { ok: false, motivo: 'CODIGO_INVALIDO' };

  // A trava impede que duas trocas simultâneas do mesmo código passem as duas.
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(10000)) return { ok: false, motivo: 'TENTE_MAIS_TARDE' };
  let matricula;
  try {
    const cache = CacheService.getScriptCache();
    const chave = ssoPainelChave_(codigo);
    matricula = cache.get(chave);
    if (matricula) cache.remove(chave);
  } finally {
    trava.releaseLock();
  }

  if (!matricula) {
    registrar_('', 'SESSAO_PAINEL', 'FALHA', 'código inexistente, vencido ou já usado');
    return { ok: false, motivo: 'CODIGO_INVALIDO' };
  }

  const achado = acharPorMatricula_(abaUsuarios_(), matricula);
  if (!achado || String(achado.dados.status).toUpperCase() !== 'ATIVO') {
    registrar_(matricula, 'SESSAO_PAINEL', 'BLOQUEADO', 'inativo no portal');
    return { ok: false, motivo: 'INATIVO' };
  }

  registrar_(matricula, 'SESSAO_PAINEL', 'OK', 'código trocado pelo Painel Geral');
  return { ok: true, matricula: String(achado.dados.matricula), nome: String(achado.dados.nome || '') };
}
