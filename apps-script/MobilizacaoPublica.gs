/* ===========================================================================
   ANDAMENTO DA MOBILIZAÇÃO PARA A REUNIÃO DIÁRIA — leitura pública (só leitura)
   ---------------------------------------------------------------------------
   A Reunião Diária mostra, no card de cada projeto em preparo (Blocos 2 e 3), o
   que a Mobilização de Equipes já concluiu e o que foi pedido. Ela LÊ daqui por
   GET (?acao=mobAndamento), como já faz com ehsValidacoes e rdoValidacoes.
   No Bloco 2 mostra também as partes que vêm depois da Documentação/EHS, item a item.

   O endereço não pede login. Por isso NÃO sai nome, matrícula, telefone nem
   motivo escrito por alguém: só etapa, data, quantidade por setor e código de REQ.

   A data de cada etapa vem da MOB_LOG (ação ETAPA: entrar numa etapa conclui as
   anteriores; voltar de etapa desfaz).

   Encaixe no doGet do Codigo.gs:
     if (acaoGet === 'mobAndamento') return mobAndamentoResposta_();
   Usa do MobilizacaoEquipes.gs: mobLerTudo_, mobPendencias_, MOB_ETAPAS, MOB_FUSO.
   Teste no editor: testarMobAndamento()
   =========================================================================== */

const MOB_PUB_CACHE = 'mob_andamento_pub';
const MOB_PUB_SEG = 120;
const MOB_PUB_LOG_LINHAS = 5000;
const MOB_PUB_NOMES_ANTIGOS = { 'Logística': 'Logística e Frota' };   // etapa renomeada: a MOB_LOG guarda o nome da época

function mobAndamentoPublico_() {
  const cache = CacheService.getScriptCache();
  const guardado = mobJson_(cache.get(MOB_PUB_CACHE), null);
  if (guardado) return guardado;

  const d = mobLerTudo_();
  const conclusoes = mobConclusoesDoLog_();
  const r = {
    ok: true,
    gerado: mobAgora_(),
    etapas: MOB_ETAPAS.map(function (e) { return e.nome; }),
    porta: mobIndiceEtapa_(MOB_RD_PORTA),                 // desta etapa em diante o projeto está no Bloco 2
    projetos: d.cards.filter(function (c) { return c.rd_park_id && c.origem !== 'TROCA'; })
      .map(function (c) { return mobAndamentoDoCard_(c, d, conclusoes[c.id] || []); })
  };
  try { cache.put(MOB_PUB_CACHE, JSON.stringify(r), MOB_PUB_SEG); } catch (e) { /* sem cache */ }
  return r;
}

function mobAndamentoDoCard_(c, d, datas) {
  const atual = mobIndiceEtapa_(c.etapa);
  const ativos = d.pessoasDe(c.id).filter(function (x) { return x.ativo; });
  const pend = mobPendencias_(c, ativos);
  const reqs = c.almoxStatus.reqs.filter(function (r) { return r.coluna !== 'sumiu'; }).map(function (r) {
    return { tipo: 'REQ', codigo: r.code, situacao: r.colunaNome, em: d.reqs.porCode[r.code].criada };
  });
  const trocas = d.trocasDe(c.id).map(function (t) {
    return { tipo: 'TROCA', codigo: t.codigo,
      situacao: t.etapa === MOB_ETAPA_TROCA.id ? MOB_ETAPA_TROCA.nome : MOB_ETAPAS[mobIndiceEtapa_(t.etapa)].nome, em: t.criado_em };
  });
  return {
    id: c.id,
    parkId: c.rd_park_id,
    codigo: c.codigo,
    etapa: atual,
    desde: c.etapa_desde,
    concluidas: MOB_ETAPAS.slice(0, atual).map(function (e, i) { return datas[i] || ''; }),
    faltam: Object.keys(pend.porSetor).map(function (s) {
      return { setor: NOTIF_SETORES[s] ? NOTIF_SETORES[s].nome : s, total: pend.porSetor[s].total };
    }),
    bloqueios: pend.bloqueios.length,
    pedidos: reqs.concat(trocas),
    partes: atual < mobIndiceEtapa_(MOB_RD_PORTA) ? [] : mobPartesDoBloco2_(c, ativos)
  };
}

/** Da porta até Mobilizado: cada item com quantos já estão OK (sem dizer de quem). */
function mobPartesDoBloco2_(c, ativos) {
  return MOB_ETAPAS.slice(mobIndiceEtapa_(MOB_RD_PORTA), mobIndiceEtapa_('MOBILIZADO') + 1).map(function (e) {
    const porPessoa = e.itens.map(function (it) {
      const quem = ativos.filter(function (x) { return mobItemVale_(x.itens, it); });
      const marca = function (v) { return quem.filter(function (x) { return x.itens[it] && x.itens[it].v === v; }).length; };
      return { nome: MOB_ITENS[it].nome, ok: marca('s'), total: quem.length, bloqueados: marca('x') };
    }).filter(function (i) { return i.total; });
    const doCard = (e.doCard || []).map(function (it) {
      const nome = it !== 'almox_coleta' ? MOB_ITENS[it].nome
        : c.almoxStatus.entrega === 'ENVIO' ? 'Material enviado até os técnicos' : 'Coleta do material pela equipe';
      return { nome: nome, ok: mobFeitoDoCard_(c, it) ? 1 : 0, total: 1, bloqueados: 0,
        texto: it === 'integracao_data' ? mobBr_(c.data_integracao) : '' };
    });
    return { etapa: e.nome, itens: porPessoa.concat(doCard) };
  });
}

/** MOB_LOG -> { id do card: [data em que cada etapa foi concluída, na ordem de MOB_ETAPAS] }. */
function mobConclusoesDoLog_() {
  const aba = mobAba_(ABA_MOB_LOG, COLUNAS_MOB_LOG);
  const ultima = aba.getLastRow();
  const porCard = {};
  if (ultima < 2) return porCard;
  const de = Math.max(2, ultima - MOB_PUB_LOG_LINHAS + 1);
  aba.getRange(de, 1, ultima - de + 1, COLUNAS_MOB_LOG.length).getValues().forEach(function (l) {
    if (l[3] !== 'ETAPA') return;
    const nome = String(l[4]).replace(/ \([^)]*\)$/, '');          // "Seleção (voltou)" -> "Seleção"
    const n = MOB_ETAPAS.map(function (e) { return e.nome; }).indexOf(MOB_PUB_NOMES_ANTIGOS[nome] || nome);
    if (n < 0) return;                                              // etapa que não existe mais (Convocação)
    const datas = (porCard[l[1]] = porCard[l[1]] || []);
    for (let i = 0; i < n; i++) datas[i] = datas[i] || mobFmt_(l[0]);
    datas.length = n;
  });
  return porCard;
}

function mobAndamentoResposta_() {
  let r;
  try { r = mobAndamentoPublico_(); } catch (erro) { r = { ok: false, motivo: 'ERRO_INTERNO' }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/** Rodar no editor. Não grava nada: mostra o que a Reunião Diária vai receber. */
function testarMobAndamento() {
  CacheService.getScriptCache().remove(MOB_PUB_CACHE);
  Logger.log(JSON.stringify(mobAndamentoPublico_(), null, 1));
}
