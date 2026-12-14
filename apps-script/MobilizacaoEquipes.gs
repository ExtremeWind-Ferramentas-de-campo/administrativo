/**
 * ============================================================================
 * MÓDULO: MOBILIZAÇÃO DE EQUIPES — v1.18.0, 14/12/2026
 * Cole como novo arquivo (Arquivo > + > Script, nome "MobilizacaoEquipes") no
 * projeto do portal (Apps Script "Supervisorio"), junto com Notificacoes.gs.
 * Usa do Codigo.gs: validarSessao_, abaUsuarios_, acharPorMatricula_,
 * registrar_, guardarGrande_ e lerGrande_. Do StatusEHS.gs: dbxPortal_.
 * Do PreencherLogistica.gs: plMetaDownload_, plCaminhoSheet_, plSharedStrings_,
 * plDesescapar_, plReRow_ e plReCell_ (só leitura de .xlsx).
 *
 * FLUXO (um card por mobilização, MOB-0001, número dado pelo servidor):
 *   Pedido → Seleção → Convocação → Documentação/EHS → Logística →
 *   Mobilizado → Desmobilização → encerrada
 * Cada etapa tem itens por pessoa, e cada item é de um setor (MOB_ITENS).
 * O card só avança quando todos os itens desta etapa E das anteriores estão
 * OK para todas as pessoas ativas. Quem entra no meio (substituição) aparece
 * com as pendências das etapas que já passaram.
 *
 * QUEM FAZ O QUÊ
 *   Coordenar (criar pedido, escolher pessoas, avançar, voltar, cancelar):
 *     perfis ADMIN e SUPERVISOR, setor Coordenação ou matrícula em MOB_COORDENADORES.
 *   Marcar um item: quem é do setor do item (ver Notificacoes.gs).
 *     ADMIN e MOB_COORDENADORES marcam qualquer item (para destravar), com registro.
 *
 * BASE DE PESSOAS (somente leitura)
 *   Todo dia às 6h, mobRotinaDiaria() baixa a VAGAS MESTRE.xlsx do Dropbox e
 *   copia a aba BANCO DE DADOS para a aba MOB_BASE da planilha do portal.
 *   A VAGAS MESTRE nunca é alterada. O botão "Atualizar agora" faz o mesmo.
 *
 * VERIFICAÇÕES AUTOMÁTICAS (ao incluir a pessoa; marcadas como AUTOMÁTICO,
 * e qualquer pessoa do setor pode corrigir):
 *   Perfil        nível da VAGAS MESTRE (RESUMO IGOR) igual ao pedido; LÍDER = PERFIL "LIDER"
 *   Treinamentos  o perfil pede ART/BST/BRT/BTT e a pessoa tem "1" na coluna
 *   Documentos    México: passaporte e visto válidos até o fim da mobilização
 *   TDOC parque   data na coluna do parque (ex.: "SIE - SÃO VITOR - BA")
 *   A VAGAS MESTRE não tem validade de certificação: o item "Certificações
 *   válidas" fica para a Segurança marcar.
 *
 * ABAS (planilha do portal), criadas por configurarMobilizacao():
 *   MOB_CARDS    um card por linha
 *   MOB_PESSOAS  uma pessoa por card; itens em JSON
 *   MOB_LOG      quem fez o quê
 *   MOB_BASE     cópia diária da VAGAS MESTRE
 *
 * INSTALAÇÃO: ver INSTALAR.md (Dropbox, 17 - SITE E APP/_scripts/mobilizacao_equipes).
 * ============================================================================
 */

const MOB_VAGAS_CAMINHO_PADRAO = '/02 - EXTREME WIND/2 - RH & DP/8 - VAGAS/VAGAS MESTRE.xlsx';
const MOB_VAGAS_ABA = 'BANCO DE DADOS';
const MOB_FUSO = 'America/Bahia';
const MOB_LINK = 'modulos/mobilizacao.html';

/* Matrículas que coordenam e destravam qualquer item (além do perfil ADMIN). */
const MOB_COORDENADORES = ['166'];
const MOB_PERFIS_COORDENAM = ['ADMIN', 'SUPERVISOR'];

const MOB_ETAPAS = [
  { id: 'PEDIDO',     nome: 'Pedido',           itens: [] },
  { id: 'SELECAO',    nome: 'Seleção',          itens: ['perfil', 'treinamentos', 'documentos'] },
  { id: 'CONVOCACAO', nome: 'Convocação',       itens: ['aceite'] },
  { id: 'EHS',        nome: 'Documentação/EHS', itens: ['aso', 'integracao', 'tdoc', 'cert_validade'] },
  { id: 'LOGISTICA',  nome: 'Logística',        itens: ['passagem', 'hospedagem', 'veiculo', 'kit_epi'] },
  { id: 'MOBILIZADO', nome: 'Mobilizado',       itens: ['checkin', 'reuniao'] },
  { id: 'DESMOB',     nome: 'Desmobilização',   itens: ['retorno', 'devolucao', 'banco_horas'] }
];

const MOB_ITENS = {
  perfil:        { nome: 'Perfil',                setor: 'COORDENACAO' },
  treinamentos:  { nome: 'Treinamentos',          setor: 'SEGURANCA' },
  documentos:    { nome: 'Documentos',            setor: 'RH' },
  aceite:        { nome: 'Aceite',                setor: 'RH' },
  aso:           { nome: 'ASO',                   setor: 'RH' },
  integracao:    { nome: 'Integração',            setor: 'SEGURANCA' },
  tdoc:          { nome: 'TDOC do parque',        setor: 'SEGURANCA' },
  cert_validade: { nome: 'Certificações válidas', setor: 'SEGURANCA' },
  passagem:      { nome: 'Passagem',              setor: 'LOGISTICA' },
  hospedagem:    { nome: 'Hospedagem',            setor: 'LOGISTICA' },
  veiculo:       { nome: 'Veículo',               setor: 'FROTA' },
  kit_epi:       { nome: 'Kit EPI (REQ)',         setor: 'LOGISTICA' },
  checkin:       { nome: 'Check-in no parque',    setor: 'RH' },
  reuniao:       { nome: 'Na Reunião Diária',     setor: 'COORDENACAO' },
  retorno:       { nome: 'Retorno',               setor: 'LOGISTICA' },
  devolucao:     { nome: 'Devolução',             setor: 'LOGISTICA' },
  banco_horas:   { nome: 'Banco de horas',        setor: 'RH' }
};

const MOB_TREINAMENTOS = ['BST', 'BTT', 'BRT', 'ART', 'BTT-E', 'LIFT USER', 'LOTO GE (TEORICO)', 'LOTO AUTORIZADO GE'];
const MOB_TREINAMENTOS_PEDIDOS = ['ART', 'BST', 'BRT', 'BTT'];   // os que aparecem no nome do perfil
const MOB_DISPONIVEIS = ['RESERVAS', 'AGUARDANDO CONVOCACAO'];   // RESUMO GESTAO A VISTA
const MOB_LIDER = 'LÍDER';
const MOB_UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE',
  'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO', 'MEX'];

const ABA_MOB_CARDS = 'MOB_CARDS';
const ABA_MOB_PESSOAS = 'MOB_PESSOAS';
const ABA_MOB_LOG = 'MOB_LOG';
const ABA_MOB_BASE = 'MOB_BASE';

const COLUNAS_MOB_CARDS = ['id', 'codigo', 'cliente', 'parque', 'inicio', 'fim', 'etapa', 'necessidade',
  'observacoes', 'situacao', 'criado_por', 'criado_em', 'atualizado_por', 'atualizado_em', 'etapa_desde'];
const COLUNAS_MOB_PESSOAS = ['mob_id', 'matricula', 'nome', 'perfil', 'funcao', 'telefone', 'itens',
  'ativo', 'motivo_saida', 'incluido_por', 'incluido_em'];
const COLUNAS_MOB_LOG = ['data_hora', 'mob_id', 'matricula', 'acao', 'detalhe'];
const COLUNAS_MOB_BASE = ['matricula', 'nome', 'funcao', 'nivel', 'perfil', 'local', 'status', 'contrato',
  'cidade', 'uf', 'telefone', 'passaporte', 'val_passaporte', 'visto_mex', 'val_visto', 'gid',
  'treinamentos', 'tdoc', 'obs'];


/* ===========================================================================
   INSTALAÇÃO E ROTINA (rode pelo editor)
   =========================================================================== */

/** Cria as abas, copia a VAGAS MESTRE pela primeira vez e liga a rotina das 6h. */
function configurarMobilizacao() {
  mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
  mobAba_(ABA_MOB_LOG, COLUNAS_MOB_LOG);
  mobAba_(ABA_MOB_BASE, COLUNAS_MOB_BASE);
  notifAba_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'mobRotinaDiaria') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('mobRotinaDiaria').timeBased().everyDays(1).atHour(6).inTimezone(MOB_FUSO).create();
  const r = mobAtualizarBase_();
  Logger.log('Abas prontas. VAGAS MESTRE copiada: %s pessoas (%s disponíveis). Rotina diária das 6h ligada.',
    r.total, r.disponiveis);
}

/** Acionador diário: recopia a VAGAS MESTRE, refaz os avisos (datas) e limpa avisos velhos. */
function mobRotinaDiaria() {
  try { mobAtualizarBase_(); } catch (e) {
    PropertiesService.getScriptProperties().setProperty('MOB_BASE_ERRO', String(e).slice(0, 300));
    registrar_('AUTOMACAO', 'MOB_BASE', 'FALHA', String(e).slice(0, 300));
  }
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) return;
  try {
    const d = mobLerTudo_();
    d.cards.forEach(function (c) { mobAvisos_(c, d.pessoasDe(c.id)); });
    notifLimpar_();
  } finally {
    trava.releaseLock();
  }
}

/** Mostra no registro o que a tela receberia e testa a leitura da VAGAS MESTRE. */
function testarMobilizacao() {
  const r = mobAtualizarBase_();
  Logger.log('VAGAS MESTRE: %s pessoas, %s disponíveis, colunas TDOC: %s', r.total, r.disponiveis, r.tdoc.join(' | '));
  const b = mobBase_();
  Logger.log('Exemplo: %s', JSON.stringify(b.lista[0]));
  Logger.log('Perfis para o pedido: %s', mobPerfisPedido_(b).join(', '));
  const d = mobLerTudo_();
  Logger.log('Cards ativos: %s', d.cards.length);
}

function desligarMobilizacao() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'mobRotinaDiaria') ScriptApp.deleteTrigger(t);
  });
}


/* ===========================================================================
   AÇÕES (chamadas pelo doPost do Codigo.gs)
   =========================================================================== */

/** { } -> { ok, eu, etapas, itens, setores, cards, base, perfis } */
function acaoMobCarregar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const d = mobLerTudo_();
  const base = mobBase_();
  const nomesSetor = {};
  Object.keys(NOTIF_SETORES).forEach(function (k) { nomesSetor[k] = NOTIF_SETORES[k].nome; });
  return {
    ok: true,
    eu: { matricula: eu.matricula, nome: eu.nome, setores: eu.setores, coordena: eu.coordena, destrava: eu.destrava },
    etapas: MOB_ETAPAS,
    itens: MOB_ITENS,
    setores: nomesSetor,
    cards: d.cards.map(function (c) { return mobCardPublico_(c, d.pessoasDe(c.id)); }),
    encerradas: d.encerradas,
    base: base.info,
    perfis: mobPerfisPedido_(base)
  };
}

/** { pedido:{ id?, cliente, parque, inicio, fim, necessidade:[{perfil,qtd}], observacoes } } */
function acaoMobSalvarPedido_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const ped = p.pedido || {};
  const cliente = mobTexto_(ped.cliente, 80), parque = mobTexto_(ped.parque, 120);
  const inicio = mobIso_(ped.inicio), fim = mobIso_(ped.fim);
  const nec = (ped.necessidade || []).map(function (n) {
    return { perfil: mobTexto_(n.perfil, 40), qtd: Math.max(0, Math.min(99, Math.round(Number(n.qtd) || 0))) };
  }).filter(function (n) { return n.perfil && n.qtd > 0; });
  if (!cliente || !parque || !inicio || !fim || fim < inicio || !nec.length) return { ok: false, motivo: 'DADOS_INVALIDOS' };

  return mobComTrava_(function () {
    const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
    const agora = new Date();
    let id = Number(ped.id) || 0;
    if (id) {
      const linha = mobLinhaCard_(aba, id);
      if (!linha) return { ok: false, motivo: 'NAO_ENCONTRADA' };
      mobGravarCampos_(aba, linha, COLUNAS_MOB_CARDS, {
        cliente: cliente, parque: parque, inicio: inicio, fim: fim, necessidade: JSON.stringify(nec),
        observacoes: mobTexto_(ped.observacoes, 1000), atualizado_por: eu.rotulo, atualizado_em: agora
      });
      mobLog_(id, eu, 'EDITAR_PEDIDO', parque + ' ' + inicio + ' a ' + fim);
    } else {
      id = mobProximoId_(aba);
      const codigo = 'MOB-' + ('000' + id).slice(-4);
      const linha = COLUNAS_MOB_CARDS.map(function (c) {
        return { id: id, codigo: codigo, cliente: cliente, parque: parque, inicio: inicio, fim: fim, etapa: 'PEDIDO',
          necessidade: JSON.stringify(nec), observacoes: mobTexto_(ped.observacoes, 1000), situacao: 'ATIVA',
          criado_por: eu.rotulo, criado_em: agora, atualizado_por: eu.rotulo, atualizado_em: agora,
          etapa_desde: agora }[c];
      });
      aba.appendRow(linha);
      mobLog_(id, eu, 'CRIAR', codigo + ' ' + cliente + ' / ' + parque);
    }
    return mobResponderCard_(id);
  });
}

/** { id } -> { ok, candidatos:[...] } — todos da base, com as verificações para este card. */
function acaoMobCandidatos_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const d = mobLerTudo_();
  const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
  if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
  const base = mobBase_();
  const ocupados = mobOcupados_(d);
  const nec = card.necessidade;
  const lista = base.lista.map(function (b) {
    const vaga = mobVagaPara_(b, nec);
    const auto = mobVerificar_(b, card, vaga ? vaga.perfil : b.nivel);
    const disponivel = MOB_DISPONIVEIS.indexOf(notifNormalizar_(b.status)) > -1;
    return {
      matricula: b.matricula, nome: b.nome, nivel: b.nivel, perfil: b.perfil, funcao: b.funcao,
      status: b.status, local: b.local, cidade: b.cidade, uf: b.uf, treinamentos: b.treinamentos,
      vaga: vaga ? vaga.perfil : '', disponivel: disponivel, emOutra: ocupados[b.matricula] || '',
      verificacoes: auto
    };
  }).filter(function (c) { return notifNormalizar_(c.status) !== 'DESQUALIFICADO'; });
  return { ok: true, candidatos: lista, base: base.info };
}

/** { id, matriculas:[...] } -> inclui pessoas (da MOB_BASE) no card. */
function acaoMobIncluir_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const mats = (p.matriculas || []).map(String).filter(String).slice(0, 60);
  if (!mats.length) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  return mobComTrava_(function () {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const base = mobBase_();
    const ja = {};
    d.pessoasDe(card.id).forEach(function (x) { if (x.ativo) ja[x.matricula] = true; });
    const ocupados = mobOcupados_(d);
    const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
    const agora = new Date();
    const incluidos = [], emOutra = [];
    // Vagas que ainda faltam, para a pessoa ocupar a vaga certa.
    const faltam = mobFaltam_(card, d.pessoasDe(card.id));
    mats.forEach(function (m) {
      if (ja[m]) return;
      const b = base.porMatricula[m];
      if (!b) return;
      if (ocupados[m]) { emOutra.push(b.nome + ' (' + ocupados[m] + ')'); return; }
      const abertas = faltam.filter(function (f) { return f.qtd > 0; });
      const vaga = mobVagaPara_(b, abertas.length ? abertas : card.necessidade);
      if (vaga) faltam.forEach(function (f) { if (f.perfil === vaga.perfil && f.qtd > 0) f.qtd--; });
      const perfil = vaga ? vaga.perfil : (b.nivel || b.perfil);
      const itens = {};
      const auto = mobVerificar_(b, card, perfil);
      Object.keys(auto).forEach(function (k) {
        if (auto[k].v !== '') itens[k] = { v: auto[k].v, por: 'AUTOMÁTICO', em: mobAgora_(), obs: auto[k].obs };
      });
      aba.appendRow([card.id, "'" + m, b.nome, perfil, b.funcao, "'" + b.telefone, JSON.stringify(itens),
        'SIM', '', eu.rotulo, agora]);
      ja[m] = true;
      incluidos.push(m + ' ' + b.nome);
    });
    if (!incluidos.length) return { ok: false, motivo: emOutra.length ? 'EM_OUTRA' : 'NADA', emOutra: emOutra };
    if (card.etapa === 'PEDIDO') mobMudarEtapa_(card.id, 'SELECAO', eu);
    mobLog_(card.id, eu, 'INCLUIR', incluidos.join('; '));
    const r = mobResponderCard_(card.id);
    r.emOutra = emOutra;
    return r;
  });
}

/** { id, matricula, motivo } -> tira a pessoa do card (fica no histórico). */
function acaoMobRemover_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const motivo = mobTexto_(p.motivo, 300);
  if (!motivo) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  return mobComTrava_(function () {
    const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
    const linha = mobLinhaPessoa_(aba, Number(p.id), String(p.matricula));
    if (!linha) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    mobGravarCampos_(aba, linha, COLUNAS_MOB_PESSOAS, { ativo: 'NAO', motivo_saida: motivo });
    mobLog_(Number(p.id), eu, 'REMOVER', p.matricula + ': ' + motivo);
    return mobResponderCard_(Number(p.id));
  });
}

/** { id, matricula ('*' = todos), item, valor ('s'|'x'|''), obs } */
function acaoMobMarcar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const item = String(p.item || '');
  if (!MOB_ITENS[item] || ['s', 'x', ''].indexOf(p.valor) < 0) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  if (!mobPodeMarcar_(eu, item)) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const obs = mobTexto_(p.obs, 300);
  if (p.valor === 'x' && !obs) return { ok: false, motivo: 'MOTIVO_OBRIGATORIO' };
  return mobComTrava_(function () {
    const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
    const id = Number(p.id);
    const n = aba.getLastRow() - 1;
    if (n < 1) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const dados = aba.getRange(2, 1, n, COLUNAS_MOB_PESSOAS.length).getValues();
    const iItens = COLUNAS_MOB_PESSOAS.indexOf('itens');
    let feitos = 0, achou = 0;
    dados.forEach(function (l, i) {
      if (Number(l[0]) !== id || String(l[7]) !== 'SIM') return;
      const mat = String(l[1]).replace(/^'/, '');
      if (p.matricula !== '*' && mat !== String(p.matricula)) return;
      achou++;
      const itens = mobJson_(l[iItens], {});
      if (p.matricula === '*' && itens[item] && itens[item].v === 's') return;   // "todos" não mexe no que já está OK
      if (p.valor === '') delete itens[item];
      else itens[item] = { v: p.valor, por: eu.rotulo, em: mobAgora_(), obs: obs };
      aba.getRange(i + 2, iItens + 1).setValue(JSON.stringify(itens));
      feitos++;
    });
    if (!achou) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    if (!feitos) return mobResponderCard_(id);              // "Todos OK" com todos já OK: nada a gravar
    const rotulo = { s: 'OK', x: 'BLOQUEADO', '': 'PENDENTE' }[p.valor];
    mobLog_(id, eu, 'MARCAR', MOB_ITENS[item].nome + ' = ' + rotulo + ' (' + (p.matricula === '*' ? feitos + ' pessoas' : p.matricula) + ')' + (obs ? ': ' + obs : ''));
    mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), mobLinhaCard_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), id),
      COLUNAS_MOB_CARDS, { atualizado_por: eu.rotulo, atualizado_em: new Date() });
    return mobResponderCard_(id);
  });
}

/** { id, forcar? } -> avança uma etapa (ou encerra, na última). */
function acaoMobAvancar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  return mobComTrava_(function () {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const pessoas = d.pessoasDe(card.id).filter(function (x) { return x.ativo; });
    if (!pessoas.length) return { ok: false, motivo: 'SEM_PESSOAS' };
    const pend = mobPendencias_(card, pessoas);
    if (pend.total) return { ok: false, motivo: 'PENDENTE', pendentes: pend.total };
    const i = mobIndiceEtapa_(card.etapa);
    // Vaga sem gente só segura o card até a Convocação; depois disso a equipe já foi definida.
    const faltam = i <= mobIndiceEtapa_('CONVOCACAO')
      ? mobFaltam_(card, pessoas).filter(function (f) { return f.qtd > 0; }) : [];
    if (faltam.length && !p.forcar) return { ok: false, motivo: 'FALTA_GENTE', faltam: faltam };
    if (i === MOB_ETAPAS.length - 1) {
      mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
        { situacao: 'ENCERRADA', atualizado_por: eu.rotulo, atualizado_em: new Date() });
      mobLog_(card.id, eu, 'ENCERRAR', card.codigo);
      notifResolver_('MOB-' + card.id + '|');
      return { ok: true, encerrada: true };
    }
    mobMudarEtapa_(card.id, MOB_ETAPAS[i + 1].id, eu, faltam.length ? 'com vagas faltando' : '');
    return mobResponderCard_(card.id);
  });
}

/** { id } -> volta uma etapa (correção de engano). */
function acaoMobVoltar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  return mobComTrava_(function () {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const i = mobIndiceEtapa_(card.etapa);
    if (i <= 1) return { ok: false, motivo: 'DADOS_INVALIDOS' };
    mobMudarEtapa_(card.id, MOB_ETAPAS[i - 1].id, eu, 'voltou');
    return mobResponderCard_(card.id);
  });
}

/** { id, motivo } -> cancela a mobilização. */
function acaoMobCancelar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const motivo = mobTexto_(p.motivo, 300);
  if (!motivo) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  return mobComTrava_(function () {
    const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
    const linha = mobLinhaCard_(aba, Number(p.id));
    if (!linha) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    mobGravarCampos_(aba, linha, COLUNAS_MOB_CARDS, { situacao: 'CANCELADA', atualizado_por: eu.rotulo, atualizado_em: new Date() });
    mobLog_(Number(p.id), eu, 'CANCELAR', motivo);
    notifResolver_('MOB-' + Number(p.id) + '|');
    return { ok: true, cancelada: true };
  });
}

/** { id } -> refaz as verificações AUTOMÁTICAS com a VAGAS MESTRE de hoje. */
function acaoMobReconferir_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  return mobComTrava_(function () {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const base = mobBase_();
    const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
    const iItens = COLUNAS_MOB_PESSOAS.indexOf('itens');
    let mudou = 0;
    d.pessoasDe(card.id).forEach(function (x) {
      if (!x.ativo || !base.porMatricula[x.matricula]) return;
      const auto = mobVerificar_(base.porMatricula[x.matricula], card, x.perfil);
      const itens = x.itens;
      let alterou = false;
      Object.keys(auto).forEach(function (k) {
        const atual = itens[k];
        if (atual && atual.por !== 'AUTOMÁTICO') return;          // decisão de gente não é desfeita
        if (auto[k].v === '') { if (atual) { delete itens[k]; alterou = true; } return; }
        if (!atual || atual.v !== auto[k].v || atual.obs !== auto[k].obs) {
          itens[k] = { v: auto[k].v, por: 'AUTOMÁTICO', em: mobAgora_(), obs: auto[k].obs };
          alterou = true;
        }
      });
      if (alterou) { aba.getRange(x.linha, iItens + 1).setValue(JSON.stringify(itens)); mudou++; }
    });
    mobLog_(card.id, eu, 'RECONFERIR', mudou + ' pessoa(s) com verificação automática alterada');
    const r = mobResponderCard_(card.id);
    r.alteradas = mudou;
    return r;
  });
}

/** { } -> recopia a VAGAS MESTRE agora. */
function acaoMobAtualizarBase_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  try {
    const r = mobAtualizarBase_();
    mobLog_('', eu, 'ATUALIZAR_BASE', r.total + ' pessoas');
    return { ok: true, base: mobBase_().info };
  } catch (e) {
    registrar_(eu.matricula, 'MOB_BASE', 'FALHA', String(e).slice(0, 300));
    return { ok: false, motivo: 'DROPBOX' };
  }
}


/* ===========================================================================
   REGRAS
   =========================================================================== */

/** Verificações automáticas de uma pessoa da base para um card. v = 's' | 'x' | '' */
function mobVerificar_(b, card, perfilVaga) {
  const out = {};
  // Perfil
  const vaga = mobVagaPara_(b, card.necessidade);
  if (vaga && vaga.perfil === perfilVaga) out.perfil = { v: 's', obs: 'VAGAS MESTRE: ' + (b.nivel || b.perfil) };
  else out.perfil = { v: 'x', obs: 'Pedido não tem vaga de ' + (b.nivel || b.perfil || 'perfil vazio') };

  // Treinamentos pedidos no nome do perfil (ex.: "N1 + ART")
  const pede = mobTreinamentosDoPerfil_(perfilVaga);
  const tem = b.treinamentos ? b.treinamentos.split(', ') : [];
  const falta = pede.filter(function (t) { return tem.indexOf(t) < 0; });
  if (!pede.length) out.treinamentos = { v: '', obs: '' };
  else if (falta.length) out.treinamentos = { v: 'x', obs: 'Sem ' + falta.join(' e ') + ' na VAGAS MESTRE' };
  else out.treinamentos = { v: 's', obs: pede.join(' e ') + ' na VAGAS MESTRE' };

  // Documentos: México pede passaporte e visto válidos até o fim
  if (mobEhMexico_(card)) {
    const prob = [];
    if (notifNormalizar_(b.passaporte) !== 'SIM') prob.push('sem passaporte');
    else if (!b.val_passaporte) prob.push('passaporte sem validade na planilha');
    else if (b.val_passaporte < card.fim) prob.push('passaporte vence em ' + mobBr_(b.val_passaporte));
    if (notifNormalizar_(b.visto_mex) !== 'SIM') prob.push('sem visto do México');
    else if (b.val_visto && b.val_visto < card.fim) prob.push('visto vence em ' + mobBr_(b.val_visto));
    out.documentos = prob.length ? { v: 'x', obs: prob.join('; ') }
                                 : { v: 's', obs: 'Passaporte até ' + mobBr_(b.val_passaporte) + (b.val_visto ? ', visto até ' + mobBr_(b.val_visto) : '') };
  } else {
    out.documentos = { v: '', obs: '' };
  }

  // TDOC do parque
  const tdoc = mobTdocDoParque_(b, card.parque);
  out.tdoc = tdoc && tdoc.data ? { v: 's', obs: 'TDOC ' + tdoc.coluna + ' em ' + mobBr_(tdoc.data) } : { v: '', obs: '' };
  return out;
}

function mobTreinamentosDoPerfil_(perfil) {
  const p = ' ' + notifNormalizar_(perfil) + ' ';
  return MOB_TREINAMENTOS_PEDIDOS.filter(function (t) { return p.indexOf(' ' + t + ' ') > -1; });
}

function mobEhMexico_(card) {
  const t = ' ' + notifNormalizar_(card.cliente + ' ' + card.parque) + ' ';
  return / (MEX|MX|MEXICO) /.test(t);
}

/** Coluna de TDOC da VAGAS MESTRE que corresponde ao parque do card. */
function mobTdocDoParque_(b, parque) {
  const p = ' ' + notifNormalizar_(parque) + ' ';
  const tdoc = b.tdocObj || {};
  let achou = null;
  Object.keys(tdoc).forEach(function (col) {
    const nucleo = notifNormalizar_(col).split(' ')
      .filter(function (w) { return ['SIE', 'GE', 'NX', 'NORDEX', 'SIEMENS'].indexOf(w) < 0 && MOB_UFS.indexOf(w) < 0; })
      .join(' ');
    if (nucleo && p.indexOf(' ' + nucleo + ' ') > -1) achou = { coluna: col.replace(/\s+/g, ' '), data: tdoc[col] };
  });
  return achou;
}

/** Vaga do pedido que a pessoa ocupa (ou null). */
function mobVagaPara_(b, necessidade) {
  const nivel = notifNormalizar_(b.nivel);
  const lider = notifNormalizar_(b.perfil).indexOf('LIDER') > -1;
  for (let i = 0; i < necessidade.length; i++) {
    const n = necessidade[i];
    const alvo = notifNormalizar_(n.perfil);
    if (alvo === notifNormalizar_(MOB_LIDER) ? lider : alvo === nivel) return n;
  }
  return null;
}

/** {matricula: 'MOB-0003'} de quem está ativo numa mobilização que ainda não chegou à
 *  Desmobilização (quem está desmobilizando já pode ser escalado para a próxima). */
function mobOcupados_(d) {
  const ocupados = {};
  d.cards.forEach(function (c) {
    if (c.etapa === 'DESMOB') return;
    d.pessoasDe(c.id).forEach(function (x) { if (x.ativo) ocupados[x.matricula] = c.codigo; });
  });
  return ocupados;
}

/** Quantas vagas de cada perfil ainda faltam. */
function mobFaltam_(card, pessoas) {
  const faltam = card.necessidade.map(function (n) { return { perfil: n.perfil, qtd: n.qtd }; });
  pessoas.forEach(function (x) {
    if (!x.ativo) return;
    const f = faltam.filter(function (n) { return n.perfil === x.perfil; })[0];
    if (f && f.qtd > 0) f.qtd--;
  });
  return faltam;
}

/** Pendências (itens não OK) desta etapa e das anteriores, por setor. */
function mobPendencias_(card, pessoas) {
  const ate = mobIndiceEtapa_(card.etapa);
  const porSetor = {}, bloqueios = [];
  let total = 0;
  for (let e = 1; e <= ate; e++) {
    MOB_ETAPAS[e].itens.forEach(function (it) {
      pessoas.forEach(function (x) {
        if (!x.ativo) return;
        const v = x.itens[it] ? x.itens[it].v : '';
        if (v === 's') return;
        total++;
        const s = MOB_ITENS[it].setor;
        porSetor[s] = porSetor[s] || { total: 0, itens: {} };
        porSetor[s].total++;
        porSetor[s].itens[MOB_ITENS[it].nome] = (porSetor[s].itens[MOB_ITENS[it].nome] || 0) + 1;
        if (v === 'x') bloqueios.push({ matricula: x.matricula, nome: x.nome, item: MOB_ITENS[it].nome, obs: x.itens[it].obs || '' });
      });
    });
  }
  return { total: total, porSetor: porSetor, bloqueios: bloqueios };
}

/** Acerta o sino para este card: um aviso por setor com pendência + avisos da coordenação. */
function mobAvisos_(card, pessoas) {
  const prefixo = 'MOB-' + card.id + '|';
  if (card.situacao !== 'ATIVA') { notifResolver_(prefixo); return; }
  const ativos = pessoas.filter(function (x) { return x.ativo; });
  const etapa = MOB_ETAPAS[mobIndiceEtapa_(card.etapa)];
  const cab = card.codigo + ' · ' + card.parque;
  const link = MOB_LINK + '#mob-' + card.id;
  const quer = [];
  const paraCoord = 'SETOR:COORDENACAO' + (MOB_COORDENADORES.length ? ';MATRICULA:' + MOB_COORDENADORES.join(',') : '');
  const coord = function (sufixo, titulo, texto, nivel) {
    quer.push({ chave: prefixo + sufixo, para_tipo: 'VARIOS', para: paraCoord, titulo: titulo, texto: texto, link: link, nivel: nivel });
  };

  if (card.etapa === 'PEDIDO' || !ativos.length) {
    const qtd = card.necessidade.reduce(function (s, n) { return s + n.qtd; }, 0);
    coord('escolher', cab + ': escolher as pessoas', 'Pedido de ' + qtd + ' pessoa(s) para ' + card.cliente + ', início em ' + mobBr_(card.inicio) + '.', 'acao');
  } else {
    const pend = mobPendencias_(card, ativos);
    Object.keys(pend.porSetor).forEach(function (s) {
      const ps = pend.porSetor[s];
      const lista = Object.keys(ps.itens).map(function (k) { return k + ' (' + ps.itens[k] + ')'; }).join(', ');
      if (s === 'COORDENACAO') {
        coord('setor|' + s, cab + ': ' + ps.total + ' item(ns) da Coordenação', etapa.nome + ' — ' + lista + '.', 'acao');
      } else {
        quer.push({ chave: prefixo + 'setor|' + s, para_tipo: 'SETOR', para: s,
          titulo: cab + ': ' + ps.total + ' item(ns) para ' + NOTIF_SETORES[s].nome,
          texto: etapa.nome + ' — ' + lista + '.', link: link, nivel: 'acao' });
      }
    });
    if (pend.bloqueios.length) {
      const b0 = pend.bloqueios[0];
      coord('bloqueio', cab + ': ' + pend.bloqueios.length + ' bloqueio(s)',
        b0.nome + ' — ' + b0.item + (b0.obs ? ': ' + b0.obs : '') + (pend.bloqueios.length > 1 ? ' (e mais ' + (pend.bloqueios.length - 1) + ')' : '') + '.', 'alerta');
    }
    if (!pend.total) {
      const prox = MOB_ETAPAS[mobIndiceEtapa_(card.etapa) + 1];
      coord('pronta', cab + ': pronta para ' + (prox ? 'avançar para ' + prox.nome : 'encerrar'),
        'Todos os itens de ' + etapa.nome + ' estão OK.', 'acao');
    }
  }
  // Prazo: faltam 3 dias ou menos e ainda não está mobilizado.
  const hoje = mobHoje_();
  const dias = Math.round((mobData_(card.inicio) - mobData_(hoje)) / 86400000);
  if (mobIndiceEtapa_(card.etapa) < mobIndiceEtapa_('MOBILIZADO') && dias <= 3) {
    coord('prazo', cab + (dias < 0 ? ': início já passou' : dias === 0 ? ': começa hoje' : ': começa em ' + dias + ' dia(s)'),
      'Ainda em ' + etapa.nome + '. Início previsto: ' + mobBr_(card.inicio) + '.', 'alerta');
  }
  notifSincronizar_('Mobilização', prefixo, quer);
}


/* ===========================================================================
   LEITURA
   =========================================================================== */

/** Cards ativos + pessoas (todas, inclusive as que saíram). */
function mobLerTudo_() {
  const abaC = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  const abaP = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
  const cards = [];
  let encerradas = 0;
  if (abaC.getLastRow() > 1) {
    abaC.getRange(2, 1, abaC.getLastRow() - 1, COLUNAS_MOB_CARDS.length).getValues().forEach(function (l, i) {
      const o = {};
      COLUNAS_MOB_CARDS.forEach(function (c, j) { o[c] = l[j]; });
      if (!o.id) return;
      if (o.situacao !== 'ATIVA') { encerradas++; return; }
      cards.push({
        linha: i + 2, id: Number(o.id), codigo: String(o.codigo), cliente: String(o.cliente), parque: String(o.parque),
        inicio: mobIso_(o.inicio), fim: mobIso_(o.fim), etapa: String(o.etapa), necessidade: mobJson_(o.necessidade, []),
        observacoes: String(o.observacoes || ''), situacao: String(o.situacao),
        criado_por: String(o.criado_por || ''), criado_em: mobFmt_(o.criado_em),
        atualizado_por: String(o.atualizado_por || ''), atualizado_em: mobFmt_(o.atualizado_em),
        etapa_desde: mobFmt_(o.etapa_desde)
      });
    });
  }
  const porCard = {};
  if (abaP.getLastRow() > 1) {
    abaP.getRange(2, 1, abaP.getLastRow() - 1, COLUNAS_MOB_PESSOAS.length).getValues().forEach(function (l, i) {
      const id = Number(l[0]);
      if (!id) return;
      (porCard[id] = porCard[id] || []).push({
        linha: i + 2, matricula: String(l[1]).replace(/^'/, ''), nome: String(l[2]), perfil: String(l[3]),
        funcao: String(l[4]), telefone: String(l[5]).replace(/^'/, ''), itens: mobJson_(l[6], {}),
        ativo: String(l[7]) === 'SIM', motivo_saida: String(l[8] || ''), incluido_por: String(l[9] || ''),
        incluido_em: mobFmt_(l[10])
      });
    });
  }
  return { cards: cards, encerradas: encerradas, pessoasDe: function (id) { return porCard[id] || []; } };
}

function mobCardPublico_(c, pessoas) {
  const ativos = pessoas.filter(function (x) { return x.ativo; });
  const pend = mobPendencias_(c, ativos);
  const r = {};
  Object.keys(c).forEach(function (k) { if (k !== 'linha') r[k] = c[k]; });
  r.pessoas = pessoas.map(function (x) {
    const o = {};
    Object.keys(x).forEach(function (k) { if (k !== 'linha') o[k] = x[k]; });
    return o;
  });
  r.faltam = mobFaltam_(c, ativos).filter(function (f) { return f.qtd > 0; });
  r.pendentes = pend.total;
  r.bloqueios = pend.bloqueios.length;
  r.pendenciasPorSetor = pend.porSetor;
  return r;
}

function mobResponderCard_(id) {
  const d = mobLerTudo_();
  const card = d.cards.filter(function (c) { return c.id === id; })[0];
  if (!card) return { ok: true };
  mobAvisos_(card, d.pessoasDe(id));
  return { ok: true, card: mobCardPublico_(card, d.pessoasDe(id)) };
}

/** MOB_BASE já lida e indexada (cache de 6 h, trocado a cada atualização). */
function mobBase_() {
  const props = PropertiesService.getScriptProperties();
  const versao = props.getProperty('MOB_BASE_VERSAO') || '0';
  const chave = 'mob_base_' + versao;
  let lista = null;
  try { const t = lerGrande_(chave); if (t) lista = JSON.parse(t); } catch (e) { lista = null; }
  if (!lista) {
    const aba = mobAba_(ABA_MOB_BASE, COLUNAS_MOB_BASE);
    lista = [];
    if (aba.getLastRow() > 1) {
      aba.getRange(2, 1, aba.getLastRow() - 1, COLUNAS_MOB_BASE.length).getDisplayValues().forEach(function (l) {
        const o = {};
        COLUNAS_MOB_BASE.forEach(function (c, i) { o[c] = String(l[i] || '').trim(); });
        if (o.matricula) lista.push(o);
      });
    }
    try { guardarGrande_(chave, JSON.stringify(lista), 21600); } catch (e) { /* sem cache: lê de novo na próxima */ }
  }
  const porMatricula = {};
  let disponiveis = 0;
  lista.forEach(function (o) {
    o.tdocObj = mobJson_(o.tdoc, {});
    porMatricula[o.matricula] = o;
    if (MOB_DISPONIVEIS.indexOf(notifNormalizar_(o.status)) > -1) disponiveis++;
  });
  return {
    lista: lista, porMatricula: porMatricula,
    info: { atualizada: props.getProperty('MOB_BASE_ATUALIZADA') || '', total: lista.length,
            disponiveis: disponiveis, erro: props.getProperty('MOB_BASE_ERRO') || '' }
  };
}

function mobPerfisPedido_(base) {
  // Junta as variações de digitação ("N3 +ART", "N3 + ART*") e só lista o que aparece 3+ vezes.
  const conta = {};
  base.lista.forEach(function (b) {
    const n = String(b.nivel || '').toUpperCase().replace(/\*/g, '').replace(/\s*\+\s*/g, ' + ').replace(/\s+/g, ' ').trim();
    const k = notifNormalizar_(n);
    if (!n || ['ADM', 'ADM BST', 'ESTAGIARIO'].indexOf(k) > -1 || /\+$/.test(n)) return;
    conta[n] = (conta[n] || 0) + 1;
  });
  return [MOB_LIDER].concat(Object.keys(conta).filter(function (k) { return conta[k] >= 3; }).sort());
}


/* ===========================================================================
   CÓPIA DA VAGAS MESTRE (Dropbox -> MOB_BASE)
   =========================================================================== */

function mobAtualizarBase_() {
  const props = PropertiesService.getScriptProperties();
  const caminho = props.getProperty('MOB_VAGAS_CAMINHO') || MOB_VAGAS_CAMINHO_PADRAO;
  const resp = dbxPortal_('https://content.dropboxapi.com/2/files/download', { path: caminho }, true);
  const meta = plMetaDownload_(resp);
  const r = mobLerVagasMestre_(resp.getBlob().setContentType('application/zip'));

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) throw new Error('Planilha ocupada');
  try {
    const aba = mobAba_(ABA_MOB_BASE, COLUNAS_MOB_BASE);
    if (aba.getLastRow() > 1) aba.getRange(2, 1, aba.getLastRow() - 1, COLUNAS_MOB_BASE.length).clearContent();
    if (r.linhas.length) {
      aba.getRange(2, 1, r.linhas.length, COLUNAS_MOB_BASE.length).setNumberFormat('@').setValues(r.linhas);
    }
  } finally {
    trava.releaseLock();
  }
  props.setProperties({
    MOB_BASE_ATUALIZADA: Utilities.formatDate(new Date(), MOB_FUSO, "yyyy-MM-dd'T'HH:mm"),
    MOB_BASE_VERSAO: String(Date.now()),
    MOB_BASE_REV: String(meta.rev || ''),
    MOB_BASE_ERRO: ''
  });
  const disp = r.linhas.filter(function (l) { return MOB_DISPONIVEIS.indexOf(notifNormalizar_(l[6])) > -1; }).length;
  return { total: r.linhas.length, disponiveis: disp, tdoc: r.colunasTdoc };
}

/** Lê a aba BANCO DE DADOS do .xlsx (blob zip) e devolve linhas no formato de COLUNAS_MOB_BASE. */
function mobLerVagasMestre_(zipBlob) {
  const partes = Utilities.unzip(zipBlob);
  const arq = {};
  partes.forEach(function (b) { arq[b.getName()] = b; });
  const txt = function (n) { if (!arq[n]) throw new Error('Arquivo ' + n + ' não está no .xlsx'); return arq[n].getDataAsString('UTF-8'); };
  const caminhoAba = plCaminhoSheet_(txt('xl/workbook.xml'), txt('xl/_rels/workbook.xml.rels'), MOB_VAGAS_ABA);
  const compart = arq['xl/sharedStrings.xml'] ? plSharedStrings_(txt('xl/sharedStrings.xml')) : [];
  const celulas = mobCelulas_(txt(caminhoAba), compart);

  // Linha do cabeçalho: a que tem "MAT." na coluna A.
  const numeros = Object.keys(celulas).map(Number).sort(function (a, b) { return a - b; });
  const lnCab = numeros.filter(function (n) { return notifNormalizar_((celulas[n].A || '')) === 'MAT'; })[0];
  if (!lnCab) throw new Error('Cabeçalho "MAT." não encontrado na aba ' + MOB_VAGAS_ABA);
  const cab = celulas[lnCab];
  const colunas = Object.keys(cab).sort(function (a, b) { return mobColNum_(a) - mobColNum_(b); });
  const achar = function (nome, depoisDe) {
    const alvo = notifNormalizar_(nome);
    const minimo = depoisDe ? mobColNum_(depoisDe) : 0;
    for (let i = 0; i < colunas.length; i++) {
      if (mobColNum_(colunas[i]) > minimo && notifNormalizar_(cab[colunas[i]]) === alvo) return colunas[i];
    }
    return null;
  };
  const C = {
    nome: achar('NOME'), funcao: achar('FUNÇÃO'), nivel: achar('RESUMO IGOR'), perfil: achar('PERFIL'),
    local: achar('LOCAL DE ATUAÇÃO'), status: achar('RESUMO GESTAO A VISTA'), contrato: achar('CONTRATO'),
    cidade: achar('CIDADE'), uf: achar('ESTADO'), telefone: achar('TELEFONE'), passaporte: achar('PASSAPORTE'),
    visto_mex: achar('VISTO MÉXICO'), gid: achar('GID/GA'), datalife: achar('STATUS DATA LIFE')
  };
  C.val_passaporte = C.passaporte ? achar('DATA DE VALIDADE', C.passaporte) : null;
  C.val_visto = C.visto_mex ? achar('DATA DE VALIDADE', C.visto_mex) : null;
  C.obs = colunas.filter(function (c) { return notifNormalizar_(cab[c]).indexOf('OBSERVACOES DIVERSAS') === 0; })[0] || null;
  ['nome', 'nivel', 'status'].forEach(function (k) { if (!C[k]) throw new Error('Coluna ' + k + ' não encontrada na VAGAS MESTRE'); });
  const treino = MOB_TREINAMENTOS.map(function (t) { return { nome: t, col: achar(t) }; }).filter(function (t) { return t.col; });
  const colsTdoc = C.datalife ? colunas.filter(function (c) {
    return mobColNum_(c) > mobColNum_(C.datalife) && String(cab[c]).trim() && notifNormalizar_(cab[c]).indexOf('STATUS') !== 0;
  }) : [];

  const linhas = [];
  numeros.forEach(function (n) {
    if (n <= lnCab) return;
    const l = celulas[n];
    const mat = String(l.A || '').trim().replace(/\.0+$/, '');
    const nome = String(l[C.nome] || '').trim();
    if (!mat || !nome) return;
    const v = function (k) { return C[k] ? String(l[C[k]] || '').trim() : ''; };
    const tdoc = {};
    colsTdoc.forEach(function (c) { const d = mobDataCelula_(l[c]); if (d) tdoc[String(cab[c]).trim()] = d; });
    linhas.push([
      mat, nome, v('funcao'), v('nivel').replace(/\s+/g, ' '), v('perfil'), v('local'), v('status'), v('contrato'),
      v('cidade'), v('uf'), v('telefone'), v('passaporte'), mobDataCelula_(l[C.val_passaporte]), v('visto_mex'),
      mobDataCelula_(l[C.val_visto]), v('gid'),
      treino.filter(function (t) { const x = String(l[t.col] || '').trim(); return x && x !== '0'; }).map(function (t) { return t.nome; }).join(', '),
      JSON.stringify(tdoc), v('obs').slice(0, 300)
    ]);
  });
  return { linhas: linhas, colunasTdoc: colsTdoc.map(function (c) { return String(cab[c]).replace(/\s+/g, ' ').trim(); }) };
}

/** {linha: {COLUNA: valor}} de todas as colunas da aba (valores em texto). */
function mobCelulas_(xml, compart) {
  const out = {};
  const reRow = plReRow_();
  let m;
  while ((m = reRow.exec(xml))) {
    const cels = {};
    const reCell = plReCell_();
    let c;
    const corpoRow = m[2] || '';
    while ((c = reCell.exec(corpoRow))) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]);
      if (!ref) continue;
      const corpo = c[2] || '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(corpo);
      const ts = corpo.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g);
      let val;
      if (/\bt="s"/.test(c[1]) && v) val = compart[Number(v[1])] || '';
      else if (ts) val = plDesescapar_(ts.map(function (x) { return x.replace(/^<t\b[^>]*>|<\/t>$/g, ''); }).join(''));
      else val = v ? plDesescapar_(v[1]) : '';
      if (val !== '') cels[ref[1]] = val;
    }
    out[Number(m[1])] = cels;
  }
  return out;
}

/** Número de série do Excel ou "dd/mm/aaaa" -> "aaaa-mm-dd" ('' se não for data). */
function mobDataCelula_(v) {
  if (v == null) return '';
  const s = String(v).trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (br) return br[3] + '-' + ('0' + br[2]).slice(-2) + '-' + ('0' + br[1]).slice(-2);
  return '';
}

function mobColNum_(letras) {
  let n = 0;
  for (let i = 0; i < letras.length; i++) n = n * 26 + (letras.charCodeAt(i) - 64);
  return n;
}


/* ===========================================================================
   INTERNAS
   =========================================================================== */

function mobQuem_(token) {
  const eu = notifQuem_(token);
  if (!eu) return null;
  const naLista = MOB_COORDENADORES.indexOf(eu.matricula) > -1;
  eu.coordena = naLista || MOB_PERFIS_COORDENAM.indexOf(eu.perfil) > -1 || eu.setores.indexOf('COORDENACAO') > -1;
  eu.destrava = naLista || eu.perfil === 'ADMIN';
  eu.rotulo = eu.matricula + ' ' + eu.nome;
  return eu;
}

function mobPodeMarcar_(eu, item) {
  return eu.destrava || eu.setores.indexOf(MOB_ITENS[item].setor) > -1;
}

function mobComTrava_(fn) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try { return fn(); } finally { trava.releaseLock(); }
}

function mobMudarEtapa_(id, etapa, eu, detalhe) {
  const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  const agora = new Date();
  mobGravarCampos_(aba, mobLinhaCard_(aba, id), COLUNAS_MOB_CARDS,
    { etapa: etapa, etapa_desde: agora, atualizado_por: eu.rotulo, atualizado_em: agora });
  mobLog_(id, eu, 'ETAPA', MOB_ETAPAS[mobIndiceEtapa_(etapa)].nome + (detalhe ? ' (' + detalhe + ')' : ''));
}

function mobIndiceEtapa_(id) {
  for (let i = 0; i < MOB_ETAPAS.length; i++) if (MOB_ETAPAS[i].id === id) return i;
  return 0;
}

function mobAba_(nome, colunas) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(nome);
  if (!aba) {
    aba = ss.insertSheet(nome);
    aba.getRange(1, 1, 1, colunas.length).setValues([colunas])
       .setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
    aba.setFrozenRows(1);
    if (nome === ABA_MOB_CARDS) aba.getRange('E:F').setNumberFormat('@');
  }
  return aba;
}

function mobLinhaCard_(aba, id) {
  if (!id || aba.getLastRow() < 2) return 0;
  const ids = aba.getRange(2, 1, aba.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (Number(ids[i][0]) === id) return i + 2;
  return 0;
}

function mobLinhaPessoa_(aba, id, matricula) {
  if (aba.getLastRow() < 2) return 0;
  const d = aba.getRange(2, 1, aba.getLastRow() - 1, 8).getValues();
  for (let i = 0; i < d.length; i++) {
    if (Number(d[i][0]) === id && String(d[i][1]).replace(/^'/, '') === matricula && String(d[i][7]) === 'SIM') return i + 2;
  }
  return 0;
}

function mobProximoId_(aba) {
  if (aba.getLastRow() < 2) return 1;
  const ids = aba.getRange(2, 1, aba.getLastRow() - 1, 1).getValues();
  return ids.reduce(function (m, l) { return Math.max(m, Number(l[0]) || 0); }, 0) + 1;
}

function mobGravarCampos_(aba, linha, colunas, mudancas) {
  if (!linha) return;
  Object.keys(mudancas).forEach(function (k) {
    const i = colunas.indexOf(k);
    if (i > -1) aba.getRange(linha, i + 1).setValue(mudancas[k]);
  });
}

function mobLog_(id, eu, acao, detalhe) {
  try {
    mobAba_(ABA_MOB_LOG, COLUNAS_MOB_LOG).appendRow([new Date(), id, eu ? eu.matricula : '', acao, String(detalhe || '').slice(0, 500)]);
  } catch (e) { /* log nunca derruba a operação */ }
}

function mobTexto_(t, max) { return String(t == null ? '' : t).trim().slice(0, max || 300); }
function mobJson_(t, padrao) { try { return t ? JSON.parse(t) : padrao; } catch (e) { return padrao; } }

/** "aaaa-mm-dd" a partir de texto ou Date ('' se inválido). */
function mobIso_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, MOB_FUSO, 'yyyy-MM-dd');
  const s = String(v == null ? '' : v).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function mobBr_(iso) { const p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
function mobHoje_() { return Utilities.formatDate(new Date(), MOB_FUSO, 'yyyy-MM-dd'); }
function mobAgora_() { return Utilities.formatDate(new Date(), MOB_FUSO, 'yyyy-MM-dd HH:mm'); }
function mobData_(iso) { const p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function mobFmt_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, MOB_FUSO, 'yyyy-MM-dd HH:mm');
  return String(v || '');
}
