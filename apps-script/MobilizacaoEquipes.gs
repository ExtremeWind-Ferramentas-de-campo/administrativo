/**
 * ============================================================================
 * MÓDULO: MOBILIZAÇÃO DE EQUIPES — prévia v1.23.0, 17/12/2026 (criado na v1.18.0)
 * Cole como novo arquivo (Arquivo > + > Script, nome "MobilizacaoEquipes") no
 * projeto do portal (Apps Script "Supervisorio"), junto com Notificacoes.gs.
 * Usa do Codigo.gs: validarSessao_, abaUsuarios_, acharPorMatricula_,
 * registrar_, guardarGrande_ e lerGrande_. Do StatusEHS.gs: dbxPortal_.
 * Do PreencherLogistica.gs: plMetaDownload_, plCaminhoSheet_, plSharedStrings_,
 * plDesescapar_, plReRow_ e plReCell_ (só leitura de .xlsx).
 *
 * v1.40.0 (30/12/2026):
 *   - A INTEGRAÇÃO vem logo depois da Documentação/EHS e fica OK com a DATA que o parque informa
 *     (Segurança preenche; é a mesma "Data Integração Cliente" da Reunião, nos dois sentidos).
 *     "Integração realizada", por técnico, é conferida em Mobilizado.
 *   - PORTA PARA O BLOCO 2: ao sair da Documentação/EHS, o projeto passa sozinho do Bloco 3 para o
 *     Bloco 2 da Reunião Diária (e volta, se o card voltar). O portal só grava lá a coluna
 *     Bloco e a data da integração. Sem especialista na Reunião, espera e avisa. Ver mobLevarParaRD_.
 *   - A REQ já é pedida desde a Documentação/EHS, em paralelo; só é cobrada no Almoxarifado.
 *   - A coleta é na mobilização: a equipe retira e sai para o destino, OU o material é enviado até
 *     os técnicos (a Logística responde). As duas formas terminam com a REQ em Concluído.
 *
 * v1.36.0 (28/12/2026):
 *   - ALIMENTADA PELA REUNIÃO: o card nasce já no Bloco 3 (Aprovação de Documentações) ou no
 *     Bloco 2, e até Mobilizado acompanha a Reunião a cada leitura (datas, cliente, supervisor,
 *     local, vagas e gente nova). O que foi editado aqui não é trocado; quem saiu lá é avisado.
 *   - MAIS RÁPIDA: abrir a tela não lê mais a Reunião; REQs em cache de 60 s; avisos em lote.
 *
 * v1.19.0 (14/12/2026):
 *   - START PELA REUNIÃO DIÁRIA: a mobilização só nasce quando a Reunião Diária
 *     avança o projeto para o Bloco 2 (Mobilização). mobSincronizarRD() lê a
 *     Reunião (só leitura, a cada 15 min e ao abrir a tela) e cria o card sozinho,
 *     com parque, cliente, datas, supervisor, as vagas e as pessoas da equipe
 *     montada lá. Não existe mais "Novo pedido" solto.
 *   - TROCA: "Precisa trocar" numa pessoa tira ela e abre um card de troca
 *     (MOB-0003-T1) só para aquela vaga. Ele aparece na coluna Troca, entra no
 *     fluxo (Seleção → EHS → Logística) e, quando alcança a etapa
 *     do card original (ou chega a Mobilizado), o substituto entra no original.
 *
 * prévia v1.23.0 (17/12/2026, só local):
 *   - a Reunião Diária avisa o start (ação mobAvisoRD, sem login: só manda ler a Reunião agora).
 *   - escolher pessoas mostra só quem pode ir: fora quem está em Parques Ativos (Bloco 1) da
 *     Reunião, quem não está em Reservas/Aguardando convocação e quem já está em mobilização.
 *
 * prévia v1.22.0 (17/12/2026, só local; regras do usuário):
 *   - etapa ALMOXARIFADO depois da EHS e etapa INTEGRAÇÃO antes de Mobilizado.
 *   - A REQUISIÇÃO É FEITA SÓ NA SOLICITAÇÃO DE MATERIAIS (aba MAT_CARDS), nunca aqui:
 *     o supervisor faz a REQ lá (catálogo, kits, quantidades) escrevendo o código
 *     da mobilização (ex.: MOB-0002) no projeto ou nas observações, ou a Coordenação
 *     vincula a REQ aqui. A Mobilização só LÊ a coluna da REQ no quadro de Materiais:
 *       Solicitação = REQ vinculada (não cancelada)
 *       Separação   = REQ já passou da coluna Separação (Envio, Em deslocamento ou Concluído)
 *       Coleta      = REQ em Concluído (retirada ou entregue) — conferida em Mobilizado
 *   - Integração no cliente (Segurança, por pessoa) saiu da EHS e foi para Integração.
 *   - A troca agora junta no original depois da Integração.
 *
 * FLUXO (um card por mobilização, MOB-0001, número dado pelo servidor):
 *   [Reunião Diária: Bloco 3 ou 2] → Pedido → Seleção → Documentação/EHS →
 *   Integração → Almoxarifado → Logística → Mobilizado → Desmobilização → encerrada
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
 *   As validades vêm da planilha de vencimentos do EHS, ligadas pela matrícula, na mesma
 *   rodada, e os cards são reconferidos em seguida. As planilhas nunca são alteradas.
 *   O botão "Atualizar planilhas" faz o mesmo na hora.
 *
 * VERIFICAÇÕES AUTOMÁTICAS (ao incluir a pessoa; marcadas como AUTOMÁTICO,
 * e qualquer pessoa do setor pode corrigir):
 *   Perfil        nível (N1, N2, N3, Reparador) da VAGAS MESTRE (RESUMO IGOR) igual ao pedido; LÍDER = PERFIL "LIDER"
 *   Treinamentos  cada curso pedido no perfil (ART/BST) dentro da validade na planilha do EHS;
 *                 sem data lá, vale o "1" da VAGAS MESTRE. Perfil que não pede curso = OK
 *   ASO e Certificações válidas   validade na planilha do EHS (ver MOB_CERTIFICACOES)
 *   Documentos    México: passaporte e visto válidos até o fim da mobilização
 *   TDOC parque   data na coluna do parque (ex.: "SIE - SÃO VITOR - BA")
 *   Validade conta na data do início (ou hoje, se já passou). Vencido = bloqueado com o
 *   motivo; sem data = pendente para o setor marcar; vence durante o projeto = OK com aviso.
 *   Marca feita por gente nunca é trocada. De Mobilizado em diante nada é reconferido.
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
const MOB_EHS_CAMINHO_PADRAO = '/02 - EXTREME WIND/5 - SEGURANCA E MEIO AMBIENTE/3 - CONTROLE DE TREINAMENTO/CONTROLE DE VENC. TREINAMENTOS EXTREME rev.xlsx';
const MOB_EHS_ABA = 'CONTR VENC TREINAM E DOCS';
const MOB_FUSO = 'America/Bahia';
const MOB_LINK = 'modulos/mobilizacao.html';

/* Matrículas que coordenam e destravam qualquer item (além do perfil ADMIN). */
const MOB_COORDENADORES = ['166'];
const MOB_PERFIS_COORDENAM = ['ADMIN', 'SUPERVISOR'];

const MOB_ETAPAS = [
  { id: 'PEDIDO',     nome: 'Pedido',           itens: [] },
  { id: 'SELECAO',    nome: 'Seleção',          itens: ['perfil', 'treinamentos', 'documentos'] },
  { id: 'EHS',        nome: 'Documentação/EHS', itens: ['aso', 'tdoc', 'cert_validade'] },
  { id: 'INTEGRACAO', nome: 'Integração',       itens: [], doCard: ['integracao_data'] },
  { id: 'ALMOX',      nome: 'Almoxarifado',     itens: [], doCard: ['almox_solicitacao', 'almox_separacao'] },
  { id: 'LOGISTICA',  nome: 'Logística e Frota', itens: ['transporte', 'passagem', 'hospedagem', 'veiculo'] },
  { id: 'MOBILIZADO', nome: 'Mobilizado',       itens: ['checkin', 'integracao', 'reuniao'], doCard: ['almox_coleta'] },
  { id: 'DESMOB',     nome: 'Desmobilização',   itens: ['retorno', 'devolucao', 'banco_horas'] }
];
/* Itens do CARD (um por equipe, não por pessoa): a data que o parque informou para a integração
   e as REQs da Solicitação de Materiais. */
const MOB_MAT_ABA = 'MAT_CARDS';
const MOB_MAT_SEPARADO = ['envio', 'deslocamento', 'concluido'];   // colunas do quadro de Materiais
const MOB_MAT_COLETADO = ['concluido'];
/* Como o material chega na equipe -> setor que responde pela entrega (sem escolha = COLETA). */
const MOB_ENTREGAS = { COLETA: 'ALMOXARIFADO', ENVIO: 'LOGISTICA' };
/* Como cada técnico vai até o parque -> itens que isso pede. Escolhido por pessoa, pela Logística. */
const MOB_TRANSPORTES = {
  CARRO: { nome: 'Carro da empresa',         pede: ['veiculo', 'hospedagem'] },
  OUTRO: { nome: 'Outro meio (ônibus, avião, Uber, carro próprio)', pede: ['passagem', 'hospedagem'] },
  AMBOS: { nome: 'Carro da empresa e outro meio', pede: ['veiculo', 'passagem', 'hospedagem'] },
  LOCAL: { nome: 'Já está na cidade',        pede: [] }
};
const MOB_ITENS_TRANSPORTE = ['passagem', 'veiculo', 'hospedagem'];   // só valem conforme o transporte escolhido

const MOB_ITENS = {
  perfil:        { nome: 'Perfil',                setor: 'COORDENACAO' },
  treinamentos:  { nome: 'Treinamentos',          setor: 'SEGURANCA' },
  documentos:    { nome: 'Documentos',            setor: 'RH' },
  aso:           { nome: 'ASO',                   setor: 'RH' },
  integracao_data: { nome: 'Data marcada pelo parque', setor: 'SEGURANCA', doCard: true },
  integracao:    { nome: 'Integração realizada',  setor: 'SEGURANCA' },
  tdoc:          { nome: 'TDOC do parque',        setor: 'SEGURANCA' },
  cert_validade: { nome: 'Certificações válidas', setor: 'SEGURANCA' },
  // tambem = outro setor que pode marcar; a pendência conta só para o setor.
  transporte:    { nome: 'Como vai',              setor: 'LOGISTICA', tambem: ['FROTA'] },
  passagem:      { nome: 'Passagem',              setor: 'LOGISTICA' },
  hospedagem:    { nome: 'Hospedagem',            setor: 'LOGISTICA' },
  veiculo:       { nome: 'Veículo',               setor: 'FROTA', tambem: ['LOGISTICA'] },
  almox_solicitacao: { nome: 'REQ na Solicitação de Materiais', setor: 'COORDENACAO', doCard: true },
  almox_separacao:   { nome: 'Separação da REQ',                setor: 'ALMOXARIFADO', doCard: true },
  almox_coleta:      { nome: 'Coleta ou entrega do material',  setor: 'ALMOXARIFADO', doCard: true },
  checkin:       { nome: 'Check-in no parque',    setor: 'RH' },
  reuniao:       { nome: 'Na Reunião Diária',     setor: 'COORDENACAO' },
  retorno:       { nome: 'Retorno',               setor: 'LOGISTICA' },
  devolucao:     { nome: 'Devolução do material', setor: 'ALMOXARIFADO' },
  banco_horas:   { nome: 'Banco de horas',        setor: 'RH' }
};

const MOB_TREINAMENTOS = ['BST', 'BTT', 'BRT', 'ART', 'BTT-E', 'LIFT USER', 'LOTO GE (TEORICO)', 'LOTO AUTORIZADO GE'];
const MOB_TREINAMENTOS_PEDIDOS = ['ART', 'BST', 'BRT', 'BTT'];   // os que aparecem no nome do perfil
/* Documentos lidos da planilha do EHS: chave -> começo do título do grupo de colunas. */
const MOB_DOCS_EHS = {
  aso: 'ASO', nr10: 'NR-10', loto: 'NR-10 LOTO', nr33: 'NR-33', nr35: 'NR-35', socorros: 'PRIMEIROS SOCORROS',
  cordas: 'ACESSO POR CORDAS', BST: 'GWO-BST', ART: 'GWO-ART'
};
/* O que "Certificações válidas" exige de todos. ART só entra quando o perfil pede (item Treinamentos). */
const MOB_CERTIFICACOES = ['nr10', 'loto', 'nr33', 'nr35', 'socorros', 'cordas', 'BST'];
const MOB_NAO_POSSUI = 'NAO POSSUI';
const MOB_DISPONIVEIS = ['RESERVAS', 'AGUARDANDO CONVOCACAO'];   // RESUMO GESTAO A VISTA
const MOB_LIDER = 'LÍDER';
const MOB_UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE',
  'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO', 'MEX'];

const ABA_MOB_CARDS = 'MOB_CARDS';
const ABA_MOB_PESSOAS = 'MOB_PESSOAS';
const ABA_MOB_LOG = 'MOB_LOG';
const ABA_MOB_BASE = 'MOB_BASE';

/* Reunião Diária (planilha e Apps Script de outro setor), pelo mesmo endereço que o site da
   Reunião usa. O portal lê, e só grava as colunas Bloco e DataIntegracaoCliente (mobLevarParaRD_).
   Propriedade MOB_RD_URL troca o endereço. */
const MOB_RD_URL_PADRAO = 'https://script.google.com/macros/s/AKfycbwIsF277Wg6QTnUDVU019h5QDzowR3ShJEdBVeNixVmWM8b_Wp-chTO0dNrcV3FVmY/exec';
const MOB_RD_BLOCOS_START = ['b3', 'b2'];        // projeto nestes blocos = mobilização em preparo
const MOB_RD_LIMITE_MS = 45000;                  // tempo para criar cards numa leitura; o resto fica para a próxima
const MOB_RD_LIMITE_ACIONADOR_MS = 180000;
const MOB_RD_CAMPOS = ['cliente', 'parque', 'inicio', 'fim', 'supervisor', 'local', 'data_integracao'];
const MOB_RD_BLOCOS = { b1: 'Parques Ativos', b2: 'Mobilização', b3: 'Aprovação de Documentações', EXCLUIDO: 'fora da Reunião' };
const MOB_RD_PORTA = 'INTEGRACAO';               // a partir desta etapa o projeto fica no Bloco 2
const MOB_RD_ANTES = 'b3', MOB_RD_DEPOIS = 'b2'; // bloco antes e depois da porta
const MOB_RD_BLOCO_CAMPO = 'b1';                 // equipe destes projetos está em campo
const MOB_REQS_CACHE = 'mob_reqs_v1';
const MOB_AVISO_RD_SEG = 20;                     // aviso da Reunião: no máximo 1 leitura a cada 20 s
const MOB_RD_EU = { matricula: 'RD', nome: 'Reunião Diária', rotulo: 'Reunião Diária (automático)', setores: [] };
// Etapa que saiu do fluxo -> onde o card que ficou nela continua (Convocação retirada na v1.37.0).
const MOB_ETAPAS_ANTIGAS = { CONVOCACAO: 'EHS' };
const MOB_ETAPA_TROCA = { id: 'TROCA', nome: 'Troca' };

/* Coluna nova entra sempre no FIM: a aba antiga ganha o cabeçalho sozinha.
   rd_dados (v1.36.0) = o que a Reunião dizia na última leitura (ver mobFotoRD_).
   rd_mover (v1.40.0) = o que ainda não chegou na Reunião: { para, motivo } do bloco e
   { data, motivoData } da integração. */
const COLUNAS_MOB_CARDS = ['id', 'codigo', 'cliente', 'parque', 'inicio', 'fim', 'etapa', 'necessidade',
  'observacoes', 'situacao', 'criado_por', 'criado_em', 'atualizado_por', 'atualizado_em', 'etapa_desde',
  'origem', 'rd_park_id', 'rd_bloco', 'supervisor', 'local', 'troca_de', 'troca_sai', 'data_integracao', 'almox', 'rd_dados', 'rd_mover'];
const COLUNAS_MOB_PESSOAS = ['mob_id', 'matricula', 'nome', 'perfil', 'funcao', 'telefone', 'itens',
  'ativo', 'motivo_saida', 'incluido_por', 'incluido_em'];
const COLUNAS_MOB_LOG = ['data_hora', 'mob_id', 'matricula', 'acao', 'detalhe'];
const COLUNAS_MOB_BASE = ['matricula', 'nome', 'funcao', 'nivel', 'perfil', 'local', 'status', 'contrato',
  'cidade', 'uf', 'telefone', 'passaporte', 'val_passaporte', 'visto_mex', 'val_visto', 'gid',
  'treinamentos', 'tdoc', 'obs', 'docs'];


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
  desligarMobilizacao();
  ScriptApp.newTrigger('mobRotinaDiaria').timeBased().everyDays(1).atHour(6).inTimezone(MOB_FUSO).create();
  ScriptApp.newTrigger('mobSincronizarRD').timeBased().everyMinutes(15).create();
  const r = mobAtualizarBase_();
  Logger.log('Abas prontas. VAGAS MESTRE copiada: %s pessoas (%s disponíveis). Rotina diária das 6h ligada.',
    r.total, r.disponiveis);
  const s = mobSincronizarRD_();
  Logger.log('Reunião Diária lida: %s projeto(s) em preparo; %s mobilização(ões) criada(s) agora, %s para a próxima leitura (15 min).',
    s.projetos, s.criadas.length, s.restam);
}

/** Acionador (15 min): cria e atualiza as mobilizações com o que está na Reunião Diária. */
function mobSincronizarRD() {
  mobGuardarFrota_();
  try { mobSincronizarRD_(MOB_RD_LIMITE_ACIONADOR_MS); } catch (e) {
    PropertiesService.getScriptProperties().setProperty('MOB_RD_ERRO', String(e).slice(0, 300));
  }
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
    mobConferirCards_(mobLerTudo_());
    mobAvisosTodos_(mobLerTudo_());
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
  const rd = mobLerRD_();
  const emPreparo = rd.parques.filter(mobEmPreparoRD_);
  Logger.log('Reunião Diária: %s projetos, %s em preparo (%s).', rd.parques.length, emPreparo.length,
    emPreparo.map(function (x) { return x.NomeParque; }).join(' | '));
}

/** Rode pelo editor DEPOIS que a conta do servidor tiver acesso à MOB_DESMOB_EVENTOS.
 *  Testa a leitura; só liga se der certo. Para desligar: apague a propriedade MOB_VIAGENS_ID. */
function ligarViagensPainel() {
  SpreadsheetApp.openById(MOB_VIAGENS_ID_PADRAO).getSheetByName(MOB_VIAGENS_ABA).getLastRow();   // sem acesso, para aqui
  PropertiesService.getScriptProperties().setProperty('MOB_VIAGENS_ID', MOB_VIAGENS_ID_PADRAO);
  CacheService.getScriptCache().remove('mob_viagens_v1');
  const r = mobLerViagens_();
  Logger.log('Viagens do Painel ligadas: %s evento(s) MOB/DESMOB. Erro: %s', r.lista.length, r.erro || 'nenhum');
}

function desligarMobilizacao() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['mobRotinaDiaria', 'mobSincronizarRD'].indexOf(t.getHandlerFunction()) > -1) ScriptApp.deleteTrigger(t);
  });
}


/* ===========================================================================
   AÇÕES (chamadas pelo doPost do Codigo.gs)
   =========================================================================== */

/** { } -> { ok, eu, etapas, itens, setores, cards, base, perfis } */
function acaoMobCarregar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  // A Reunião Diária (15 s ou mais) não é lida aqui: quem lê é o acionador de 15 min e o botão.
  const d = mobLerTudo_();
  const base = mobBase_();
  const nomesSetor = {};
  Object.keys(NOTIF_SETORES).forEach(function (k) { nomesSetor[k] = NOTIF_SETORES[k].nome; });
  const props = PropertiesService.getScriptProperties();
  return {
    ok: true,
    eu: { matricula: eu.matricula, nome: eu.nome, setores: eu.setores, coordena: eu.coordena, destrava: eu.destrava },
    etapas: MOB_ETAPAS,
    etapaTroca: MOB_ETAPA_TROCA,
    itens: MOB_ITENS,
    transportes: MOB_TRANSPORTES,
    itensTransporte: MOB_ITENS_TRANSPORTE,
    setores: nomesSetor,
    blocosRD: MOB_RD_BLOCOS,
    blocosStart: MOB_RD_BLOCOS_START,
    cards: d.cards.map(function (c) { return mobCardPublico_(c, d.pessoasDe(c.id), d); }),
    encerradas: d.encerradas,
    base: base.info,
    rd: { lida: props.getProperty('MOB_RD_LIDA') || '', erro: props.getProperty('MOB_RD_ERRO') || '',
      aviso: props.getProperty('MOB_RD_AVISO') || '' },
    perfis: mobPerfisPedido_(base),
    viagens: { erro: d.viagens.erro, total: d.viagens.lista.length, link: MOB_VIAGENS_LINK },
    frota: { atualizado: mobFrota_().atualizado }
  };
}

/** { } -> lê a Reunião Diária agora (botão "Puxar da Reunião Diária"). */
function acaoMobPuxarRD_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  try {
    const s = mobSincronizarRD_();
    if (s.ocupado) return { ok: false, motivo: 'OCUPADO' };
    return { ok: true, criadas: s.criadas, atualizadas: s.atualizadas, projetos: s.projetos, restam: s.restam };
  } catch (e) {
    PropertiesService.getScriptProperties().setProperty('MOB_RD_ERRO', String(e).slice(0, 300));
    return { ok: false, motivo: 'REUNIAO' };
  }
}

/** { pedido:{ id, cliente, parque, inicio, fim, necessidade:[{perfil,qtd}], observacoes } }
 *  Só edita: a mobilização nasce da Reunião Diária (ou de uma troca). */
function acaoMobSalvarPedido_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  if (!Number((p.pedido || {}).id)) return { ok: false, motivo: 'SO_PELA_RD' };
  const ped = p.pedido || {};
  const cliente = mobTexto_(ped.cliente, 80), parque = mobTexto_(ped.parque, 120);
  const inicio = mobIso_(ped.inicio), fim = mobIso_(ped.fim);
  const nec = (ped.necessidade || []).map(function (n) {
    return { perfil: mobTexto_(n.perfil, 40), qtd: Math.max(0, Math.min(99, Math.round(Number(n.qtd) || 0))) };
  }).filter(function (n) { return n.perfil && n.qtd > 0; });
  if (!cliente || !parque || !inicio || !fim || fim < inicio || !nec.length) return { ok: false, motivo: 'DADOS_INVALIDOS' };

  return mobComTrava_(function () {
    const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
    const id = Number(ped.id);
    const linha = mobLinhaCard_(aba, id);
    if (!linha) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    mobGravarCampos_(aba, linha, COLUNAS_MOB_CARDS, {
      cliente: cliente, parque: parque, inicio: inicio, fim: fim, necessidade: JSON.stringify(nec),
      observacoes: mobTexto_(ped.observacoes, 1000), atualizado_por: eu.rotulo, atualizado_em: new Date()
    });
    mobLog_(id, eu, 'EDITAR_PEDIDO', parque + ' ' + inicio + ' a ' + fim);
    return mobResponderCard_(id);
  });
}

/** Grava um card novo (usado pela Reunião Diária e pela troca). Chamar dentro da trava. */
function mobNovoCard_(campos, eu) {
  const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  const agora = new Date();
  const id = mobProximoId_(aba);
  const o = {
    id: id, codigo: campos.codigo || 'MOB-' + ('000' + id).slice(-4), situacao: 'ATIVA', etapa: 'PEDIDO',
    criado_por: eu.rotulo, criado_em: agora, atualizado_por: eu.rotulo, atualizado_em: agora, etapa_desde: agora
  };
  Object.keys(campos).forEach(function (k) { if (k !== 'codigo') o[k] = campos[k]; });
  if (Array.isArray(o.necessidade)) o.necessidade = JSON.stringify(o.necessidade);
  aba.appendRow(COLUNAS_MOB_CARDS.map(function (c) { return o[c] == null ? '' : o[c]; }));
  mobLog_(id, eu, 'CRIAR', o.codigo + ' ' + (o.cliente || '') + ' / ' + (o.parque || '') + (o.origem ? ' (' + o.origem + ')' : ''));
  return { id: id, codigo: o.codigo };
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
  const emCampo = mobEmCampo_();
  const nec = card.necessidade;
  const ocultos = { campo: 0, indisponivel: 0, outra: 0 };
  const lista = base.lista.filter(function (b) {
    if (notifNormalizar_(b.status) === 'DESQUALIFICADO') return false;
    const fora = mobPorQueFora_(b, emCampo, ocupados, card.codigo);
    if (fora && ocultos[fora] != null) ocultos[fora]++;
    return !fora;
  }).map(function (b) {
    const vaga = mobVagaPara_(b, nec);
    const auto = mobVerificar_(b, card, vaga ? vaga.perfil : b.nivel);
    const disponivel = true;
    return {
      matricula: b.matricula, nome: b.nome, nivel: b.nivel, perfil: b.perfil, funcao: b.funcao,
      status: b.status, local: b.local, cidade: b.cidade, uf: b.uf, treinamentos: b.treinamentos,
      vaga: vaga ? vaga.perfil : '', disponivel: disponivel, emOutra: '',
      verificacoes: auto
    };
  });
  return { ok: true, candidatos: lista, ocultos: ocultos, base: base.info, rdLida: PropertiesService.getScriptProperties().getProperty('MOB_RD_LIDA') || '' };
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
    const emCampo = mobEmCampo_();
    const ocupados = mobOcupados_(d);
    const recusados = [];
    const podem = mats.filter(function (m) {
      const b = base.porMatricula[m];
      const fora = b ? mobPorQueFora_(b, emCampo, ocupados, card.codigo) : '';
      if (fora === 'campo') recusados.push(b.nome + ' (em campo: ' + emCampo[m] + ')');
      else if (fora === 'indisponivel') recusados.push(b.nome + ' (' + (b.status || 'sem status') + ')');
      return fora !== 'campo' && fora !== 'indisponivel';
    });
    const res = mobIncluirPessoas_(card, podem.map(function (m) { return { matricula: m }; }), eu, d, base);
    if (!res.incluidos.length) {
      if (recusados.length) return { ok: false, motivo: 'INDISPONIVEL', recusados: recusados };
      return { ok: false, motivo: res.emOutra.length ? 'EM_OUTRA' : 'NADA' };
    }
    mobPedirEquipe_(d, card, res.incluidos.map(function (x) { return x.matricula; }), 'E');
    const juntou = mobTalvezJuntarTroca_(card.id, eu);
    const r = mobResponderCard_(juntou || card.id);
    r.emOutra = res.emOutra.map(function (o) { return o.texto; });
    r.recusados = recusados;
    if (juntou) r.juntou = { troca: card.codigo, saiu: card.id };
    return r;
  });
}

/** Inclui pessoas da MOB_BASE no card. lista = [{ matricula, perfil? }] (perfil = vaga já decidida,
 *  ex.: a da Reunião Diária). Chamar dentro da trava. -> { incluidos:[...], emOutra:[{ matricula, texto }] } */
function mobIncluirPessoas_(card, lista, eu, d, base) {
  const ja = {};
  d.pessoasDe(card.id).forEach(function (x) { if (x.ativo) ja[x.matricula] = true; });
  const ocupados = mobOcupados_(d);
  const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
  const agora = new Date();
  const incluidos = [], emOutra = [];
  // Vagas que ainda faltam, para a pessoa ocupar a vaga certa.
  const faltam = mobFaltam_(card, d.pessoasDe(card.id));
  lista.forEach(function (it) {
    const m = String(it.matricula);
    if (ja[m]) return;
    const b = base.porMatricula[m];
    if (!b) return;
    if (ocupados[m] && ocupados[m] !== card.codigo) { emOutra.push({ matricula: m, texto: b.nome + ' (' + ocupados[m] + ')' }); return; }
    const abertas = faltam.filter(function (f) { return f.qtd > 0; });
    let vaga = it.perfil ? abertas.filter(function (f) { return f.perfil === it.perfil; })[0] : null;
    if (!vaga) vaga = mobVagaPara_(b, abertas.length ? abertas : card.necessidade);
    if (vaga) faltam.forEach(function (f) { if (f.perfil === vaga.perfil && f.qtd > 0) f.qtd--; });
    const perfil = vaga ? vaga.perfil : (it.perfil || b.nivel || b.perfil);
    const itens = Object.assign({}, it.itens);
    const auto = mobVerificar_(b, card, perfil);
    Object.keys(auto).forEach(function (k) {
      if (!itens[k] && (auto[k].v || auto[k].obs)) itens[k] = mobItemAuto_(auto[k]);
    });
    aba.appendRow([card.id, "'" + m, b.nome, perfil, b.funcao, "'" + b.telefone, JSON.stringify(itens),
      'SIM', '', eu.rotulo, agora]);
    ja[m] = true;
    incluidos.push({ matricula: m, texto: m + ' ' + b.nome });
  });
  if (incluidos.length) {
    if (card.etapa === 'PEDIDO' || card.etapa === MOB_ETAPA_TROCA.id) {
      mobMudarEtapa_(card.id, 'SELECAO', eu);
      card.etapa = 'SELECAO';
    }
    mobLog_(card.id, eu, 'INCLUIR', incluidos.map(function (x) { return x.texto; }).join('; '));
  }
  return { incluidos: incluidos, emOutra: emOutra };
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
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (card) mobPedirEquipe_(d, card, [String(p.matricula)], 'S');
    return mobResponderCard_(Number(p.id));
  });
}

/** { id, matricula, motivo } -> a pessoa precisa ser substituída: sai do card e nasce
 *  o card de troca (MOB-0003-T1) só para a vaga dela, na coluna Troca. */
function acaoMobTrocar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const motivo = mobTexto_(p.motivo, 300);
  if (!motivo) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  return mobComTrava_(function () {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    // Na troca não se abre outra troca (tira e escolhe outra pessoa); antes da Seleção não há quem trocar.
    if (card.origem === 'TROCA' || ['PEDIDO', 'DESMOB'].indexOf(card.etapa) > -1) return { ok: false, motivo: 'TROCA_NAO_CABE' };
    const pessoa = d.pessoasDe(card.id).filter(function (x) { return x.ativo && x.matricula === String(p.matricula); })[0];
    if (!pessoa) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const n = d.todos.filter(function (c) { return c.troca_de === card.id; }).length + 1;
    const codigo = card.codigo + '-T' + n;
    const novo = mobNovoCard_({
      codigo: codigo, cliente: card.cliente, parque: card.parque, inicio: card.inicio, fim: card.fim,
      etapa: MOB_ETAPA_TROCA.id, necessidade: [{ perfil: pessoa.perfil, qtd: 1 }],
      observacoes: 'Substitui ' + pessoa.nome + ' (mat. ' + pessoa.matricula + ', ' + pessoa.perfil + ') na ' + card.codigo + '. Motivo: ' + motivo,
      origem: 'TROCA', rd_park_id: '', rd_bloco: '', supervisor: card.supervisor, local: card.local,
      troca_de: card.id, troca_sai: "'" + pessoa.matricula
    }, eu);
    mobGravarCampos_(mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS), pessoa.linha, COLUNAS_MOB_PESSOAS,
      { ativo: 'NAO', motivo_saida: 'Troca (' + codigo + '): ' + motivo });
    // Em campo, quem sai continua na equipe da Reunião até o substituto chegar.
    if (card.rd_bloco !== MOB_RD_BLOCO_CAMPO) mobPedirEquipe_(d, card, [pessoa.matricula], 'S');
    mobLog_(card.id, eu, 'TROCA', pessoa.matricula + ' ' + pessoa.nome + ' -> ' + codigo + ': ' + motivo);
    mobResponderCard_(novo.id);                     // avisos do card de troca
    const r = mobResponderCard_(card.id);
    r.troca = { id: novo.id, codigo: codigo };
    return r;
  });
}

/** Junta o card de troca ao original quando ele alcança a etapa do original
 *  (ou chega a Mobilizado). Devolve o id do original se juntou. Chamar dentro da trava. */
function mobTalvezJuntarTroca_(id, eu) {
  const d = mobLerTudo_();
  const t = d.cards.filter(function (c) { return c.id === id; })[0];
  if (!t || t.origem !== 'TROCA') return 0;
  const pai = d.cards.filter(function (c) { return c.id === t.troca_de; })[0];
  if (!pai) return 0;                                // original encerrado/cancelado: a troca segue sozinha
  const ativos = d.pessoasDe(t.id).filter(function (x) { return x.ativo; });
  if (!ativos.length || t.etapa === MOB_ETAPA_TROCA.id) return 0;
  const it = mobIndiceEtapa_(t.etapa);
  if (it < mobIndiceEtapa_(pai.etapa) && it < mobIndiceEtapa_('MOBILIZADO')) return 0;
  const abaP = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
  ativos.forEach(function (x) { abaP.getRange(x.linha, 1).setValue(pai.id); });
  mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), t.linha, COLUNAS_MOB_CARDS,
    { situacao: 'ENCERRADA', atualizado_por: eu.rotulo, atualizado_em: new Date() });
  const nomes = ativos.map(function (x) { return x.matricula + ' ' + x.nome; }).join('; ');
  mobLog_(t.id, eu, 'TROCA_CONCLUIDA', nomes + ' entrou na ' + pai.codigo);
  mobLog_(pai.id, eu, 'TROCA_CONCLUIDA', nomes + ' (vindo da ' + t.codigo + ')');
  notifResolver_('MOB-' + t.id + '|');
  mobPedirEquipe_(d, pai, ativos.map(function (x) { return x.matricula; }), 'E');
  const voltou = ativos.concat(d.pessoasDe(pai.id)).some(function (x) { return x.ativo && x.matricula === t.troca_sai; });
  if (t.troca_sai && !voltou) mobPedirEquipe_(d, pai, [t.troca_sai], 'S');
  return pai.id;
}

/** { id, matricula ('*' = todos), item, valor ('s'|'x'|''), obs } */
function acaoMobMarcar_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const item = String(p.item || '');
  if (item === 'transporte') return mobMarcarTransporte_(p, eu);
  if (!MOB_ITENS[item] || MOB_ITENS[item].doCard || ['s', 'x', ''].indexOf(p.valor) < 0) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  if (!mobPodeMarcar_(eu, item)) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const obs = mobTexto_(p.obs, 300);
  if (p.valor === 'x' && !obs) return { ok: false, motivo: 'MOTIVO_OBRIGATORIO' };
  return mobComTrava_(function () {
    const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
    const id = Number(p.id);
    const n = aba.getLastRow() - 1;
    if (n < 1) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    // Passagem só depois da data do parque: evita comprar e ter que remarcar.
    if (item === 'passagem' && p.valor === 's') {
      const card = mobLerTudo_().cards.filter(function (c) { return c.id === id; })[0];
      if (card && !card.data_integracao) return { ok: false, motivo: 'SEM_DATA_PARQUE' };
    }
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
      if (p.matricula === '*' && !mobItemVale_(itens, item)) return;             // nem em quem não precisa do item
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
    // Vaga sem gente só segura o card até a Seleção; depois disso a equipe já foi definida.
    // Vaga que já tem card de troca andando não conta como faltando.
    const faltam = i <= mobIndiceEtapa_('SELECAO')
      ? mobFaltamComTrocas_(card, pessoas, d).filter(function (f) { return f.qtd > 0; }) : [];
    if (faltam.length && !p.forcar) return { ok: false, motivo: 'FALTA_GENTE', faltam: faltam };
    if (i === MOB_ETAPAS.length - 1) {
      if (d.trocasDe(card.id).length) return { ok: false, motivo: 'TROCA_ABERTA' };
      mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
        { situacao: 'ENCERRADA', atualizado_por: eu.rotulo, atualizado_em: new Date() });
      mobLog_(card.id, eu, 'ENCERRAR', card.codigo);
      notifResolver_('MOB-' + card.id + '|');
      return { ok: true, encerrada: true };
    }
    mobMudarEtapa_(card.id, MOB_ETAPAS[i + 1].id, eu, faltam.length ? 'com vagas faltando' : '');
    if (MOB_ETAPAS[i + 1].id === MOB_RD_PORTA) mobPedirBloco_(card, MOB_RD_DEPOIS);
    // Card de troca: ao alcançar o original, o substituto entra nele.
    const juntou = mobTalvezJuntarTroca_(card.id, eu);
    // Card original: se passou à frente de uma troca, nada muda (a troca junta quando alcançar).
    const r = mobResponderCard_(juntou || card.id);
    if (juntou) r.juntou = { troca: card.codigo, saiu: card.id };
    return r;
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
    if (card.etapa === MOB_RD_PORTA) mobPedirBloco_(card, MOB_RD_ANTES);
    return mobResponderCard_(card.id);
  });
}

/** { id, code, desvincular? } -> liga (ou solta) uma REQ da Solicitação de Materiais ao card.
 *  A requisição em si é feita só lá; aqui só se diz qual REQ é desta mobilização. */
function acaoMobVincularReq_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const code = mobTexto_(p.code, 40).toUpperCase();
  if (!code) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  mobEsquecerReqs_();
  return mobComTrava_(function () {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    if (!p.desvincular && !d.reqs.porCode[code]) return { ok: false, motivo: 'REQ_NAO_EXISTE' };
    const a = card.almox || {};
    a.reqs = (a.reqs || []).filter(function (c) { return c !== code; });
    a.soltas = (a.soltas || []).filter(function (c) { return c !== code; });
    if (p.desvincular) a.soltas.push(code);            // soltar vale também para a ligação automática
    else a.reqs.push(code);
    mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
      { almox: JSON.stringify(a), atualizado_por: eu.rotulo, atualizado_em: new Date() });
    mobLog_(card.id, eu, 'REQ', code + (p.desvincular ? ' desvinculada' : ' vinculada'));
    return mobResponderCard_(card.id);
  });
}

/** Como o técnico (ou a equipe toda, matrícula "*") vai até o parque. Chega por mobMarcar: item transporte + forma. */
function mobMarcarTransporte_(p, eu) {
  const forma = String(p.forma || '');
  if (!MOB_TRANSPORTES[forma]) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  if (!mobPodeMarcar_(eu, 'transporte')) return { ok: false, motivo: 'SEM_PERMISSAO' };
  return mobComTrava_(function () {
    const id = Number(p.id), d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === id; })[0];
    const alvo = d.pessoasDe(id).filter(function (x) { return x.ativo && (p.matricula === '*' || x.matricula === String(p.matricula)); });
    if (!card || !alvo.length) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS), iItens = COLUNAS_MOB_PESSOAS.indexOf('itens') + 1;
    alvo.forEach(function (x) {
      // Relê a célula: o que veio do Painel só existe na leitura e não pode ser gravado aqui.
      const celula = aba.getRange(x.linha, iItens), itens = mobJson_(celula.getValues()[0][0], {});
      itens.transporte = { v: 's', forma: forma, por: eu.rotulo, em: mobAgora_(), obs: '' };
      celula.setValue(JSON.stringify(itens));
    });
    mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
      { atualizado_por: eu.rotulo, atualizado_em: new Date() });
    mobLog_(id, eu, 'TRANSPORTE', MOB_TRANSPORTES[forma].nome + ' (' + (p.matricula === '*' ? alvo.length + ' pessoas' : p.matricula) + ')');
    return mobResponderCard_(id);
  });
}

/** Passagem, Veículo e Hospedagem dependem de como a pessoa vai; os outros itens valem para todos. */
function mobItemVale_(itens, item) {
  if (MOB_ITENS_TRANSPORTE.indexOf(item) < 0) return true;
  const t = MOB_TRANSPORTES[(itens.transporte || {}).forma];
  return !!t && t.pede.indexOf(item) > -1;
}

/** Plano da viagem no Painel ("AÉREO + VEÍCULO ALUGADO") -> forma daqui. Alugado = carro da empresa. */
function mobFormaDoPlano_(plano) {
  const partes = String(plano || '').split('+').map(notifNormalizar_).filter(String);
  if (!partes.length) return '';
  const carro = partes.indexOf('VEICULO ALUGADO') > -1;
  const outro = partes.some(function (x) { return x !== 'VEICULO ALUGADO' && x !== 'MESMA CIDADE'; });
  return carro ? (outro ? 'AMBOS' : 'CARRO') : outro ? 'OUTRO' : 'LOCAL';
}

/** O que não combina entre a viagem, o material e a data do parque. */
function mobAlertasViagem_(card, ativos) {
  if (mobIndiceEtapa_(card.etapa) >= mobIndiceEtapa_('MOBILIZADO')) return [];
  const datas = function (campo) {
    return ativos.map(function (x) { return (x.itens.transporte || {})[campo] || ''; }).filter(String).sort();
  };
  const saida = datas('saida')[0], chegada = datas('chegada').pop(), r = [];
  if (saida && !card.almoxStatus.separacao) r.push('A viagem sai em ' + mobBr_(saida) + ' e o material ainda não foi separado.');
  if (chegada && card.data_integracao && chegada > card.data_integracao) {
    r.push('Tem técnico chegando em ' + mobBr_(chegada) + ', depois da integração de ' + mobBr_(card.data_integracao) + '.');
  }
  return r;
}

/** { id, forma } -> como o material chega na equipe: 'COLETA' (retira e viaja) ou 'ENVIO' (vai até eles). */
function acaoMobEntrega_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  const forma = String(p.forma || '');
  if (!MOB_ENTREGAS[forma]) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  if (!mobEscolheEntrega_(eu)) return { ok: false, motivo: 'SEM_PERMISSAO' };
  return mobComTrava_(function () {
    const card = mobLerTudo_().cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    card.almox.entrega = forma;
    mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
      { almox: JSON.stringify(card.almox), atualizado_por: eu.rotulo, atualizado_em: new Date() });
    mobLog_(card.id, eu, 'ENTREGA', forma === 'ENVIO' ? 'material enviado até os técnicos' : 'equipe coleta o material');
    return mobResponderCard_(card.id);
  });
}

/** { id, data:'aaaa-mm-dd' } -> data que o parque informou para a integração ('' = desmarcou). */
function acaoMobIntegracao_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!mobPodeMarcar_(eu, 'integracao_data')) return { ok: false, motivo: 'SEM_PERMISSAO' };
  const data = mobIso_(p.data);
  if (p.data && !data) return { ok: false, motivo: 'DADOS_INVALIDOS' };
  return mobComTrava_(function () {
    const card = mobLerTudo_().cards.filter(function (c) { return c.id === Number(p.id); })[0];
    if (!card) return { ok: false, motivo: 'NAO_ENCONTRADA' };
    if (data === card.data_integracao) return mobResponderCard_(card.id);
    mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
      { data_integracao: data, atualizado_por: eu.rotulo, atualizado_em: new Date() });
    mobPedirRD_(card, 'data', data);
    mobLog_(card.id, eu, 'INTEGRACAO', data ? 'marcada para ' + mobBr_(data) : 'desmarcada');
    return mobResponderCard_(card.id);
  });
}

function mobEscolheEntrega_(eu) {
  return eu.coordena || Object.keys(MOB_ENTREGAS).some(function (f) { return eu.setores.indexOf(MOB_ENTREGAS[f]) > -1; });
}

/** { id } -> REQs que podem ser vinculadas (não canceladas, ainda sem mobilização). */
function acaoMobReqs_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  mobEsquecerReqs_();
  const d = mobLerTudo_();
  const usadas = {};
  d.cards.forEach(function (c) { (c.almoxStatus.reqs || []).forEach(function (r) { usadas[r.code] = c.codigo; }); });
  const lista = d.reqs.lista.filter(function (r) { return r.coluna !== 'cancelado'; }).map(function (r) {
    return { code: r.code, projeto: r.projeto, coluna: r.coluna, colunaNome: r.colunaNome, itens: r.itens.length,
             criada: r.criada, solicitante: r.solicitante, emMob: usadas[r.code] || '' };
  });
  return { ok: true, reqs: lista };
}

/** Lê as REQs da Solicitação de Materiais (só leitura). */
function mobLerReqs_() {
  let lista = null;
  try { lista = mobJson_(lerGrande_(MOB_REQS_CACHE), null); } catch (e) { lista = null; }
  if (!lista) {
    lista = mobLerReqsDaAba_();
    try { guardarGrande_(MOB_REQS_CACHE, JSON.stringify(lista), 60); } catch (e) { /* sem cache: lê de novo na próxima */ }
  }
  const porCode = {};
  lista.forEach(function (r) { porCode[r.code] = r; });
  return { lista: lista, porCode: porCode };
}

/** As próximas leituras vão direto à aba (quem acabou de criar a REQ precisa achá-la). */
function mobEsquecerReqs_() {
  CacheService.getScriptCache().remove(MOB_REQS_CACHE + '_n');
}

function mobLerReqsDaAba_() {
  const lista = [];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName(MOB_MAT_ABA);
  if (!aba || aba.getLastRow() < 2) return lista;
  let nomes = {};
  try {
    const meta = ss.getSheetByName('MAT_META');
    if (meta) meta.getDataRange().getValues().forEach(function (l) {
      if (String(l[0]) === 'columns') mobJson_(l[1], []).forEach(function (c) { nomes[c.id] = c.name; });
    });
  } catch (e) { nomes = {}; }
  aba.getRange(2, 1, aba.getLastRow() - 1, 5).getValues().forEach(function (l) {
    if (!l[0]) return;
    const c = mobJson_(l[4], null);
    if (!c || !c.code) return;
    const r = {
      code: String(c.code).toUpperCase(), coluna: String(c.columnId || l[2] || ''), projeto: String(c.projeto || ''),
      solicitante: String(c.solicitante || ''), criada: String(c.createdAt || '').slice(0, 10),
      texto: [c.title, c.projeto, c.observacoes].join(' '),
      itens: (c.itens || []).map(function (it) { return { item: String(it.descricao || it.item || ''), qtd: Number(it.quantidade || it.qtd) || 0, um: String(it.um || '') }; })
    };
    r.colunaNome = nomes[r.coluna] || { nova: 'Nova Solicitação', separacao: 'Separação (Almoxarifado)', envio: 'Envio (Logística)',
      deslocamento: 'Em deslocamento', concluido: 'Concluído', cancelado: 'Cancelado' }[r.coluna] || r.coluna;
    lista.push(r);
  });
  return lista.reverse();                                // mais novas primeiro
}

/** REQs do card (vinculadas + as que citam o código da MOB) e em que passo estão. */
function mobAlmoxStatus_(card, reqs) {
  const a = card.almox || {};
  const soltas = a.soltas || [];
  const codes = (a.reqs || []).slice();
  const re = new RegExp('\\b' + card.codigo.replace(/[-]/g, '\\-') + '(?![\\w-])', 'i');   // MOB-0001 não pega MOB-0001-T1
  reqs.lista.forEach(function (r) {
    if (re.test(r.texto) && codes.indexOf(r.code) < 0 && soltas.indexOf(r.code) < 0) codes.push(r.code);
  });
  const lista = codes.map(function (code) {
    const r = reqs.porCode[code];
    return r ? { code: code, coluna: r.coluna, colunaNome: r.colunaNome, projeto: r.projeto, itens: r.itens,
                 automatica: (a.reqs || []).indexOf(code) < 0 }
             : { code: code, coluna: 'sumiu', colunaNome: 'não está mais no quadro de Materiais', projeto: '', itens: [] };
  }).filter(function (r) { return r.coluna !== 'cancelado'; });
  const validas = lista.filter(function (r) { return r.coluna !== 'sumiu'; });
  return {
    reqs: lista,
    solicitacao: validas.length > 0,
    entrega: a.entrega || 'COLETA',
    separacao: validas.length > 0 && validas.every(function (r) { return MOB_MAT_SEPARADO.indexOf(r.coluna) > -1; }),
    coleta: validas.length > 0 && validas.every(function (r) { return MOB_MAT_COLETADO.indexOf(r.coluna) > -1; })
  };
}

/** Setor de um item do card. A entrega do material muda de setor conforme a forma escolhida. */
function mobSetorDoCard_(card, item) {
  return item === 'almox_coleta' ? MOB_ENTREGAS[card.almoxStatus.entrega] : MOB_ITENS[item].setor;
}

function mobFeitoDoCard_(card, item) {
  if (item === 'integracao_data') return !!card.data_integracao;
  const k = { almox_solicitacao: 'solicitacao', almox_separacao: 'separacao', almox_coleta: 'coleta' }[item];
  return !!(card.almoxStatus && card.almoxStatus[k]);
}

/* ===========================================================================
   CARRO DA EQUIPE (v1.44.0, só leitura)
   Vem da planilha Controle de Frota, pelos dados que o Painel publica na tela da Frota
   (a mesma fonte do quadro Veículos / Frota da Reunião). O acionador de 15 min guarda uma
   cópia em MOB_FROTA; abrir a tela não espera por essa leitura.
   =========================================================================== */
const MOB_FROTA_URL = 'https://extreme-wind-repair.github.io/extreme-wind-app-mobile/dashboard-frota-manutencao.html';
const MOB_FROTA_APELIDOS = { ST: 'SANTO', STO: 'SANTO', S: 'SAO', 'LAGOA DOS VENTOS': 'LDV' };
let mobFrotaLida_ = null;

/** Se a leitura falhar, a última cópia boa continua valendo. */
function mobGuardarFrota_() {
  try {
    const resp = UrlFetchApp.fetch(MOB_FROTA_URL + '?_=' + Date.now(), { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return;
    const m = resp.getContentText().match(/<script[^>]*id="frotaPlanilhaData"[^>]*>([\s\S]*?)<\/script>/);
    const j = m && JSON.parse(m[1]);
    if (!j || !Array.isArray(j.veiculos) || !j.veiculos.length) return;
    const texto = JSON.stringify({ atualizado: String(j.atualizado || ''), veiculos: j.veiculos.filter(function (v) { return v.placa && v.ativo !== false; })
      .map(function (v) {
        return { placa: String(v.placa).toUpperCase(), parque: String(v.parque || ''), condutor: String(v.condutor || ''), locadora: String(v.locadora || ''),
          checklist: String(v.checklist_data || ''), avarias: v.nok || [] };
      }) });
    PropertiesService.getScriptProperties().setProperty('MOB_FROTA', texto);   // ~4 mil letras; o limite do Google é 9 mil
    mobFrotaLida_ = null;
  } catch (e) { Logger.log('Frota não lida: ' + e); }
}

function mobFrota_() {
  mobFrotaLida_ = mobFrotaLida_ || mobJson_(PropertiesService.getScriptProperties().getProperty('MOB_FROTA'), { atualizado: '', veiculos: [] });
  return mobFrotaLida_;
}

/** "TROCA · LDV MCU - EQ. 1" e "LDV 1/PI" -> { base: 'LDV', num: 1 } (mesma regra da Reunião). */
function mobChaveFrota_(nome) {
  const palavras = notifNormalizar_(String(nome || '').replace(/^\s*TROCA\s*[·\-–—]\s*/i, '').replace(/\/[A-Za-z]{2,3}\b.*$/, '').replace(/[·\-_.–—]/g, ' '))
    .replace(/\b([A-Z]{2,})(\d+)\b/g, '$1 $2').replace(/\b(MCU|CORDAS|INSPECAO|INTERNA|CONSTRUCAO|EQUIPE|EQ)\b/g, ' ').split(/\s+/).filter(String);
  const num = palavras.length && /^\d+$/.test(palavras[palavras.length - 1]) ? Number(palavras.pop()) : null;
  const base = palavras.map(function (p) { return MOB_FROTA_APELIDOS[p] || p; }).join(' ');
  return { base: MOB_FROTA_APELIDOS[base] || base, num: num };
}

/** Carros do projeto na planilha da Frota + os que alguém anotou no item Veículo (pela placa). */
function mobCarrosDoCard_(card, ativos) {
  const lista = mobFrota_().veiculos, k = mobChaveFrota_(card.parque);
  const anotado = ativos.map(function (x) { return (x.itens.veiculo || {}).obs || ''; }).join(' ').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const comNumero = {};
  lista.forEach(function (v) { const f = mobChaveFrota_(v.parque); if (f.base === k.base && f.num !== null) comNumero[f.num] = true; });
  return lista.map(function (v) {
    const f = mobChaveFrota_(v.parque);
    const doProjeto = !!k.base && f.base === k.base && f.base !== 'ADM' &&
      (k.num === null || f.num === k.num || (f.num === null && !comNumero[k.num]));   // carro sem número: só para equipe que não tem o seu
    if (!doProjeto && anotado.indexOf(v.placa) < 0) return null;
    return Object.assign({ doProjeto: doProjeto }, v);
  }).filter(Boolean);
}

/* ===========================================================================
   VIAGENS DA MOB E DESMOB DO PAINEL (prévia 23/12/2026)
   A Logística lança a viagem de cada técnico na tela "Mob e Desmob" do Painel
   Geral (planilha MOB_DESMOB_EVENTOS, só leitura aqui). Pela matrícula + parque
   da Reunião Diária (ParkID), três itens ficam OK sozinhos:
     Passagem  = há mobilização lançada para a pessoa neste parque;
     Check-in  = a chegada (ou a saída, se não houver chegada) já passou;
     Retorno   = há desmobilização lançada e a chegada em casa já passou.
   Marca feita à mão (OK ou bloqueio) sempre vale mais que a do Painel.
   Nada é gravado: a marca é calculada a cada leitura (como a REQ do Almox).
   DESLIGADA até rodar ligarViagensPainel(): se a conta do servidor não puder abrir a
   planilha, o Google marca a execução inteira como falha (mesmo com try/catch) e a
   tela cairia. Por isso só lê com a propriedade MOB_VIAGENS_ID gravada.
   =========================================================================== */
const MOB_VIAGENS_ID_PADRAO = '1dLPC5wc1oD9DHItKOwm3lAMXc85OBnfKYcZJ5MH16kQ';   // MOB_DESMOB_EVENTOS do Painel
const MOB_VIAGENS_ABA = 'EVENTOS';
const MOB_VIAGENS_LINK = 'https://extreme-wind-repair.github.io/extreme-wind-app-mobile/dashboard-mob-desmob.html';
const MOB_VIAGENS_JANELA_DIAS = 30;   // viagem conta se saiu até 30 dias antes de o card nascer

/** { lista: [{ tipo, mat, parque, saida, chegada, plano, id }], erro } (cache de 5 min). */
function mobLerViagens_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get('mob_viagens_v1');
  if (guardado) return mobJson_(guardado, { lista: [], erro: '' });
  const id = PropertiesService.getScriptProperties().getProperty('MOB_VIAGENS_ID');
  if (!id) return { lista: [], erro: 'DESLIGADA' };
  let r = { lista: [], erro: '' };
  try {
    const aba = SpreadsheetApp.openById(id).getSheetByName(MOB_VIAGENS_ABA);
    if (!aba) throw new Error('aba ' + MOB_VIAGENS_ABA + ' não encontrada');
    const v = aba.getDataRange().getValues();
    const cab = (v[0] || []).map(function (c) { return String(c).trim().toUpperCase(); });
    const col = function (nome) { return cab.indexOf(nome); };
    const c = { id: col('ID_EVENTO'), data: col('DATA'), tipo: col('TIPO'), mat: col('MAT'), parque: col('PARQUE'),
      chegada: col('CHEGADA'), plano: col('PLANO'), status: col('STATUS_RH') };
    if (c.data < 0 || c.tipo < 0 || c.mat < 0 || c.parque < 0) throw new Error('colunas DATA/TIPO/MAT/PARQUE não encontradas');
    for (let i = 1; i < v.length; i++) {
      const tipo = String(v[i][c.tipo]).trim().toUpperCase();
      if (tipo !== 'MOB' && tipo !== 'DESMOB') continue;   // CANCEL e outros não contam
      if (c.status >= 0 && String(v[i][c.status]).trim().toUpperCase() === 'CANCELADO') continue;
      const saida = mobViagemIso_(v[i][c.data]);
      const mat = String(v[i][c.mat]).replace(/^'/, '').trim();
      if (!saida || !mat) continue;
      r.lista.push({ tipo: tipo, mat: mat, parque: String(v[i][c.parque]).trim(), saida: saida,
        chegada: c.chegada >= 0 ? mobViagemIso_(v[i][c.chegada]) : '', plano: c.plano >= 0 ? String(v[i][c.plano] || '') : '',
        id: c.id >= 0 ? String(v[i][c.id] || '') : '' });
    }
  } catch (e) {
    r = { lista: [], erro: String(e && e.message || e).slice(0, 200) };
  }
  try { cache.put('mob_viagens_v1', JSON.stringify(r), r.erro ? 60 : 300); } catch (e) { }
  return r;
}

/** Data da planilha do Painel (Date ou "dd/mm/aaaa") -> "aaaa-mm-dd". */
function mobViagemIso_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, MOB_FUSO, 'yyyy-MM-dd');
  const m = String(v == null ? '' : v).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : mobIso_(v);
}

/** Códigos de parque que valem para o card. O Painel grava em maiúsculas; na troca, usa o do projeto que recebe o técnico. */
function mobParquesDaViagem_(parque) {
  const p = String(parque || '').trim().toLowerCase();
  const troca = /^b3-troca-(.+?)--/.exec(p);
  return troca ? [p, troca[1]] : p ? [p] : [];
}

/** Sobrepõe (só na memória) as marcas vindas do Painel nos itens ainda sem marca manual. */
function mobAplicarViagens_(cards, porCard, viagens) {
  if (!viagens.lista.length) return;
  const hoje = mobHoje_();
  const porId = {};
  cards.forEach(function (c) { porId[c.id] = c; });
  cards.forEach(function (c) {
    const pai = c.origem === 'TROCA' ? porId[c.troca_de] : null;
    const parques = mobParquesDaViagem_(c.rd_park_id || (pai && pai.rd_park_id));
    if (!parques.length) return;
    const desde = c.criado_em ? Utilities.formatDate(new Date(mobData_(c.criado_em.slice(0, 10)) - MOB_VIAGENS_JANELA_DIAS * 864e5), 'UTC', 'yyyy-MM-dd') : '';
    (porCard[c.id] || []).forEach(function (x) {
      if (!x.ativo) return;
      const dele = viagens.lista.filter(function (e) { return e.mat === x.matricula && parques.indexOf(String(e.parque).toLowerCase()) > -1 && e.saida >= desde; })
        .sort(function (a, b) { return a.saida < b.saida ? -1 : a.saida > b.saida ? 1 : 0; });
      const mob = dele.filter(function (e) { return e.tipo === 'MOB'; }).pop();
      const des = mob ? dele.filter(function (e) { return e.tipo === 'DESMOB' && e.saida >= mob.saida; }).pop() : null;
      const marca = function (item, viagem, quando) {
        const atual = x.itens[item];
        if (atual && (atual.v === 's' || atual.v === 'x')) return;   // marca manual vale mais
        x.itens[item] = { v: 's', por: 'PAINEL', em: mobBr_(quando),
          obs: (viagem.tipo === 'MOB' ? 'Mobilização' : 'Desmobilização') + ' lançada na Mob e Desmob do Painel: saída ' + mobBr_(viagem.saida) +
            (viagem.chegada ? ', chegada ' + mobBr_(viagem.chegada) : '') + (viagem.plano ? ' · ' + viagem.plano : '') };
      };
      if (mob) {
        // O plano lançado é o que vale: troca o que tinha sido escolhido aqui.
        const forma = mobFormaDoPlano_(mob.plano);
        if (forma) x.itens.transporte = { v: 's', forma: forma, por: 'PAINEL', em: mobBr_(mob.saida), obs: mob.plano };
        if (x.itens.transporte) { x.itens.transporte.saida = mob.saida; x.itens.transporte.chegada = mob.chegada; }
        marca('passagem', mob, mob.saida);
        const chegou = mob.chegada || mob.saida;
        if (chegou <= hoje) marca('checkin', mob, chegou);
      }
      if (des && (des.chegada || des.saida) <= hoje) marca('retorno', des, des.chegada || des.saida);
    });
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
    // Cancelar o original cancela junto as trocas dele que ainda estão andando.
    const d = mobLerTudo_();
    const ids = [Number(p.id)].concat(d.trocasDe(Number(p.id)).map(function (t) { return t.id; }));
    // Troca cancelada: o substituto sai da equipe da Reunião. Cancelar o original não mexe na equipe de lá.
    const troca = d.cards.filter(function (c) { return c.id === Number(p.id) && c.origem === 'TROCA'; })[0];
    if (troca) mobPedirEquipe_(d, troca, mobAtivos_(d, troca.id), 'S');
    ids.forEach(function (id) {
      mobGravarCampos_(aba, mobLinhaCard_(aba, id), COLUNAS_MOB_CARDS,
        { situacao: 'CANCELADA', atualizado_por: eu.rotulo, atualizado_em: new Date() });
      mobLog_(id, eu, 'CANCELAR', id === Number(p.id) ? motivo : 'junto com o card original: ' + motivo);
      notifResolver_('MOB-' + id + '|');
    });
    const levar = troca && mobLerTudo_().cards.filter(function (c) { return c.id === troca.troca_de && Object.keys(c.rd_mover).length; })[0];
    return { ok: true, cancelada: true, canceladas: ids, levar: levar ? levar.id : 0 };
  });
}

function mobItemAuto_(a) {
  const it = { v: a.v, por: 'AUTOMÁTICO', em: mobAgora_(), obs: a.obs };
  if (a.aviso) it.aviso = true;
  return it;
}

/** Refaz as verificações automáticas de um card. Devolve quantas pessoas mudaram. */
function mobConferirCard_(d, card, base) {
  if (mobIndiceEtapa_(card.etapa) >= mobIndiceEtapa_('MOBILIZADO')) return 0;   // equipe já saiu
  const aba = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
  const iItens = COLUNAS_MOB_PESSOAS.indexOf('itens');
  let mudou = 0;
  d.pessoasDe(card.id).forEach(function (x) {
    if (!x.ativo || !base.porMatricula[x.matricula]) return;
    const auto = mobVerificar_(base.porMatricula[x.matricula], card, x.perfil);
    const itens = x.itens;
    let alterou = false;
    Object.keys(auto).forEach(function (k) {
      const atual = itens[k], novo = auto[k];
      if (atual && atual.por !== 'AUTOMÁTICO') return;          // decisão de gente não é desfeita
      if (!novo.v && !novo.obs) { if (atual) { delete itens[k]; alterou = true; } return; }
      if (!atual || atual.v !== novo.v || atual.obs !== novo.obs) { itens[k] = mobItemAuto_(novo); alterou = true; }
    });
    if (alterou) { aba.getRange(x.linha, iItens + 1).setValue(JSON.stringify(itens)); mudou++; }
  });
  return mudou;
}

/** Todos os cards ativos (rotina das 6h e botão "Atualizar planilhas"). Chamar com a trava. */
function mobConferirCards_(d) {
  const base = mobBase_();
  let total = 0;
  d.cards.forEach(function (card) {
    const n = mobConferirCard_(d, card, base);
    if (n) mobLog_(card.id, { matricula: 'AUTOMATICO' }, 'RECONFERIR', n + ' pessoa(s) com verificação automática alterada');
    total += n;
  });
  return total;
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
    const mudou = mobConferirCard_(d, card, mobBase_());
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
    const c = mobComTrava_(function () { return { ok: true, alteradas: mobConferirCards_(mobLerTudo_()) }; });
    mobLog_('', eu, 'ATUALIZAR_BASE', r.total + ' pessoas');
    return { ok: true, base: mobBase_().info, alteradas: c.alteradas || 0 };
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
  const temVaga = !!perfilVaga && card.necessidade.some(function (n) { return n.perfil === perfilVaga; });
  const nivel = mobNivel_(perfilVaga);
  if (temVaga && (nivel ? nivel === mobNivel_(b.nivel) : mobVagaPara_(b, [{ perfil: perfilVaga, qtd: 1 }]))) out.perfil = { v: 's', obs: 'VAGAS MESTRE: ' + (b.nivel || b.perfil) };
  else if (temVaga) {
    out.perfil = { v: 'x', obs: 'Vaga de ' + perfilVaga + ', mas na VAGAS MESTRE é ' + (b.nivel || b.perfil || 'perfil vazio') };
  } else out.perfil = { v: 'x', obs: 'Pedido não tem vaga de ' + (b.nivel || b.perfil || 'perfil vazio') };

  // Treinamentos pedidos no nome do perfil (ex.: "N1 + ART")
  const pede = mobTreinamentosDoPerfil_(perfilVaga);
  const tem = b.treinamentos ? b.treinamentos.split(', ') : [];
  const falta = pede.filter(function (t) { return tem.indexOf(t) < 0; });
  const cursos = pede.filter(function (t) { return b.docsObj[t]; });            // com data (ou "não possui") no EHS
  if (!pede.length) out.treinamentos = { v: 's', obs: 'O perfil não pede ART nem BST' };
  else if (pede.length === cursos.length) out.treinamentos = mobValidade_(b, card, pede);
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

  // ASO e certificações: planilha do EHS
  out.aso = mobValidade_(b, card, ['aso']);
  const reparador = notifNormalizar_(perfilVaga).indexOf('REPARADOR') > -1;      // reparador não sobe por cordas
  out.cert_validade = mobValidade_(b, card, MOB_CERTIFICACOES.filter(function (k) { return k !== 'cordas' || !reparador; }));

  // TDOC do parque
  const tdoc = mobTdocDoParque_(b, card.parque);
  out.tdoc = tdoc && tdoc.data ? { v: 's', obs: 'TDOC ' + tdoc.coluna + ' em ' + mobBr_(tdoc.data) } : { v: '', obs: '' };
  return out;
}

/* Só o nível: "N1 + BST + ART" -> "N1". Os cursos são conferidos em Treinamentos. */
function mobNivel_(perfil) {
  const m = /^(N[123]|REPARADOR)\b/.exec(notifNormalizar_(perfil));
  return m ? m[1] : '';
}

/* Validade dos documentos no início da mobilização, pela planilha do EHS. */
function mobValidade_(b, card, chaves) {
  if (!Object.keys(b.docsObj).length) return { v: '', obs: 'Sem cadastro na planilha do EHS' };
  const hoje = mobHoje_();
  const ref = card.inicio > hoje ? card.inicio : hoje;
  const ruins = [], semData = [], noMeio = [];
  let primeiro = '';
  chaves.forEach(function (k) {
    const nome = k !== 'aso' ? MOB_DOCS_EHS[k] + ' ' : '', d = b.docsObj[k];
    if (!d) semData.push(MOB_DOCS_EHS[k]);
    else if (d === MOB_NAO_POSSUI) ruins.push('não possui ' + MOB_DOCS_EHS[k]);
    else if (d < ref) ruins.push(nome + (d < hoje ? 'venceu em ' : 'vence em ') + mobBr_(d) + (d < hoje ? '' : ', antes do início'));
    else {
      if (card.fim && d < card.fim) noMeio.push(nome + 'vence em ' + mobBr_(d));
      if (!primeiro || d < primeiro) primeiro = d;
    }
  });
  if (ruins.length) return { v: 'x', obs: ruins.join('; ') + ' (planilha do EHS)' };
  if (semData.length) return { v: '', obs: 'Sem data na planilha do EHS: ' + semData.join(', ') };
  if (noMeio.length) return { v: 's', obs: noMeio.join('; ') + ', durante o projeto (planilha do EHS)', aviso: true };
  return { v: 's', obs: 'válido até ' + mobBr_(primeiro) + ' (planilha do EHS)' };
}

function mobTreinamentosDoPerfil_(perfil) {
  const p = ' ' + notifNormalizar_(perfil) + ' ';
  return MOB_TREINAMENTOS_PEDIDOS.filter(function (t) { return p.indexOf(' ' + t + ' ') > -1; });
}

function mobEhMexico_(card) {
  const t = ' ' + notifNormalizar_(card.cliente + ' ' + card.parque + ' ' + (card.local || '')) + ' ';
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
        if (!x.ativo || !mobItemVale_(x.itens, it)) return;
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
    (MOB_ETAPAS[e].doCard || []).forEach(function (it) {
      if (mobFeitoDoCard_(card, it)) return;
      total++;
      const s = mobSetorDoCard_(card, it);
      porSetor[s] = porSetor[s] || { total: 0, itens: {} };
      porSetor[s].total++;
      porSetor[s].itens[MOB_ITENS[it].nome] = (porSetor[s].itens[MOB_ITENS[it].nome] || 0) + 1;
    });
  }
  return { total: total, porSetor: porSetor, bloqueios: bloqueios };
}

/** Acerta o sino para este card: um aviso por setor com pendência + avisos da coordenação. */
function mobAvisos_(card, pessoas) {
  notifSincronizar_('Mobilização', 'MOB-' + card.id + '|', mobAvisosDe_(card, pessoas));
}

/** Avisos de todos os cards ativos com uma leitura e uma gravação só da aba de avisos. */
function mobAvisosTodos_(d) {
  const meus = {};
  let quer = [];
  d.cards.forEach(function (c) {
    meus['MOB-' + c.id] = true;
    quer = quer.concat(mobAvisosDe_(c, d.pessoasDe(c.id)));
  });
  notifAplicar_('Mobilização', function (chave) { return meus[chave.split('|')[0]] === true; }, quer);
}

function mobAvisosDe_(card, pessoas) {
  const prefixo = 'MOB-' + card.id + '|';
  if (card.situacao !== 'ATIVA') return [];
  const ativos = pessoas.filter(function (x) { return x.ativo; });
  const etapa = MOB_ETAPAS[mobIndiceEtapa_(card.etapa)];
  const cab = card.codigo + ' · ' + card.parque;
  const link = MOB_LINK + '#mob-' + card.id;
  const quer = [];
  const paraCoord = 'SETOR:COORDENACAO' + (MOB_COORDENADORES.length ? ';MATRICULA:' + MOB_COORDENADORES.join(',') : '');
  const coord = function (sufixo, titulo, texto, nivel) {
    quer.push({ chave: prefixo + sufixo, para_tipo: 'VARIOS', para: paraCoord, titulo: titulo, texto: texto, link: link, nivel: nivel });
  };

  const ehTroca = card.origem === 'TROCA';
  if (card.etapa === 'PEDIDO' || card.etapa === MOB_ETAPA_TROCA.id || !ativos.length) {
    const qtd = card.necessidade.reduce(function (s, n) { return s + n.qtd; }, 0);
    if (ehTroca) {
      coord('escolher', cab + ': escolher o substituto', card.observacoes.split('. Motivo:')[0] + '.', 'acao');
    } else if (!qtd || !card.inicio || !card.fim) {
      coord('escolher', cab + ': completar o pedido', 'Nasceu da Reunião Diária. Confira datas, vagas e escolha as pessoas.', 'acao');
    } else {
      coord('escolher', cab + ': escolher as pessoas', (card.origem === 'RD' ? 'Nasceu da Reunião Diária. ' : '') +
        'Pedido de ' + qtd + ' pessoa(s) para ' + card.cliente + ', início em ' + mobBr_(card.inicio) + '.', 'acao');
    }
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
    const ie = mobIndiceEtapa_(card.etapa);
    if (ie >= mobIndiceEtapa_('EHS') && ie < mobIndiceEtapa_('ALMOX') && !card.almoxStatus.solicitacao) {
      coord('material', cab + ': já dá para pedir o material',
        'Faça a REQ na Solicitação de Materiais citando ' + card.codigo + '. O Almoxarifado separa enquanto a documentação anda.', 'acao');
    }
    // Data nova ou trocada muda o texto, e o aviso volta a aparecer como não lido.
    if (card.data_integracao >= mobHoje_() && ie >= mobIndiceEtapa_('EHS') && ie <= mobIndiceEtapa_('LOGISTICA')) {
      quer.push({ chave: prefixo + 'integracao', para_tipo: 'SETOR', para: 'LOGISTICA', titulo: cab + ': integração em ' + mobBr_(card.data_integracao),
        texto: 'Data informada pelo parque. A equipe precisa estar lá nesse dia.', link: link, nivel: 'info' });
    }
    const semTransporte = ativos.filter(function (x) { return !x.itens.transporte; }).length;
    if (ie >= mobIndiceEtapa_('EHS') && ie < mobIndiceEtapa_('LOGISTICA') && semTransporte) {
      quer.push({ chave: prefixo + 'viagem', para_tipo: 'VARIOS', para: 'SETOR:LOGISTICA;SETOR:FROTA', titulo: cab + ': já dá para planejar a viagem',
        texto: 'Defina como cada técnico vai (' + semTransporte + ' sem definir). A passagem espera a data do parque.', link: link, nivel: 'acao' });
    }
    const alertas = mobAlertasViagem_(card, ativos);
    if (alertas.length) {
      quer.push({ chave: prefixo + 'viagemAlerta', para_tipo: 'VARIOS', para: 'SETOR:LOGISTICA;SETOR:FROTA;SETOR:ALMOXARIFADO', titulo: cab + ': confira a viagem',
        texto: alertas.join(' '), link: link, nivel: 'alerta' });
    }
    if (!pend.total) {
      const prox = MOB_ETAPAS[mobIndiceEtapa_(card.etapa) + 1];
      coord('pronta', cab + ': pronta para ' + (prox ? 'avançar para ' + prox.nome : 'encerrar'),
        'Todos os itens de ' + etapa.nome + ' estão OK.', 'acao');
    }
  }
  if (card.rd_mover.motivo) {
    coord('bloco', cab + ': ainda não foi para ' + MOB_RD_BLOCOS[card.rd_mover.para] + ' na Reunião',
      MOB_MOVER_MOTIVOS[card.rd_mover.motivo] + ' O portal tenta de novo a cada 15 minutos.', 'alerta');
  }
  if (card.rd_mover.motivoData) {
    coord('dataRD', cab + ': a data da integração ainda não foi para a Reunião',
      MOB_MOVER_MOTIVOS[card.rd_mover.motivoData] + ' O portal tenta de novo a cada 15 minutos.', 'alerta');
  }
  const equipe = mobEquipeParada_(card);
  if (equipe.length) coord('rdEquipe', cab + ': a equipe da Reunião ainda está diferente', equipe.join(' ') + ' O portal tenta de novo a cada 15 minutos.', 'alerta');
  // A Reunião Diária tirou o projeto da preparação depois do start.
  if (card.rd_park_id && card.rd_bloco && MOB_RD_BLOCOS_START.indexOf(card.rd_bloco) < 0) {
    const onde = MOB_RD_BLOCOS[card.rd_bloco] || card.rd_bloco;
    if (card.rd_bloco === 'b1') {
      if (mobIndiceEtapa_(card.etapa) < mobIndiceEtapa_('MOBILIZADO')) {
        coord('rd', cab + ': já está em Parques Ativos na Reunião', 'Aqui ainda está em ' + etapa.nome + '. Confira o que falta.', 'alerta');
      }
    } else {
      coord('rd', cab + ': a Reunião Diária tirou o projeto da Mobilização',
        'Na Reunião agora está em: ' + onde + '. Decida se segue ou se cancela aqui.', 'alerta');
    }
  }
  // Prazo: faltam 3 dias ou menos e ainda não está mobilizado (troca não: a data é a do original).
  const hoje = mobHoje_();
  const dias = card.inicio ? Math.round((mobData_(card.inicio) - mobData_(hoje)) / 86400000) : 99;
  if (!ehTroca && mobIndiceEtapa_(card.etapa) < mobIndiceEtapa_('MOBILIZADO') && dias <= 3) {
    coord('prazo', cab + (dias < 0 ? ': início já passou' : dias === 0 ? ': começa hoje' : ': começa em ' + dias + ' dia(s)'),
      'Ainda em ' + etapa.nome + '. Início previsto: ' + mobBr_(card.inicio) + '.', 'alerta');
  }
  return quer;
}


/* ===========================================================================
   LEITURA
   =========================================================================== */

/** Cards ativos + pessoas (todas, inclusive as que saíram). */
function mobLerTudo_() {
  const abaC = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  const abaP = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS);
  const cards = [], todos = [];
  let encerradas = 0;
  if (abaC.getLastRow() > 1) {
    abaC.getRange(2, 1, abaC.getLastRow() - 1, COLUNAS_MOB_CARDS.length).getValues().forEach(function (l, i) {
      const o = {};
      COLUNAS_MOB_CARDS.forEach(function (c, j) { o[c] = l[j]; });
      if (!o.id) return;
      // Todas (inclusive encerradas): para não recriar o que a Reunião já mandou e numerar trocas.
      todos.push({ linha: i + 2, id: Number(o.id), codigo: String(o.codigo), situacao: String(o.situacao),
        rd_park_id: String(o.rd_park_id || ''), rd_bloco: String(o.rd_bloco || ''), troca_de: Number(o.troca_de) || 0 });
      if (o.situacao !== 'ATIVA') { encerradas++; return; }
      cards.push({
        linha: i + 2, id: Number(o.id), codigo: String(o.codigo), cliente: String(o.cliente), parque: String(o.parque),
        inicio: mobIso_(o.inicio), fim: mobIso_(o.fim), etapa: MOB_ETAPAS_ANTIGAS[o.etapa] || String(o.etapa), necessidade: mobJson_(o.necessidade, []),
        observacoes: String(o.observacoes || ''), situacao: String(o.situacao),
        criado_por: String(o.criado_por || ''), criado_em: mobFmt_(o.criado_em),
        atualizado_por: String(o.atualizado_por || ''), atualizado_em: mobFmt_(o.atualizado_em),
        etapa_desde: mobFmt_(o.etapa_desde),
        origem: String(o.origem || ''), rd_park_id: String(o.rd_park_id || ''), rd_bloco: String(o.rd_bloco || ''),
        supervisor: String(o.supervisor || ''), local: String(o.local || ''),
        troca_de: Number(o.troca_de) || 0, troca_sai: String(o.troca_sai || '').replace(/^'/, ''),
        data_integracao: mobIso_(o.data_integracao), almox: mobJson_(o.almox, {}), rd_dados: mobJson_(o.rd_dados, {}),
        rd_mover: mobJson_(o.rd_mover, {})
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
  const reqs = mobLerReqs_();
  cards.forEach(function (c) { c.almoxStatus = mobAlmoxStatus_(c, reqs); });
  const viagens = mobLerViagens_();
  mobAplicarViagens_(cards, porCard, viagens);
  let base = null;
  return {
    cidadeDe: function (mat) {
      base = base || mobBase_().porMatricula;
      const b = base[mat];
      return b && b.cidade ? b.cidade + (b.uf ? '/' + b.uf : '') : '';
    },
    cards: cards, todos: todos, encerradas: encerradas, reqs: reqs, viagens: viagens,
    pessoasDe: function (id) { return porCard[id] || []; },
    trocasDe: function (id) { return cards.filter(function (c) { return c.origem === 'TROCA' && c.troca_de === id; }); }
  };
}

/** Vagas que faltam, sem contar as que já têm card de troca andando. */
function mobFaltamComTrocas_(card, pessoas, d) {
  const faltam = mobFaltam_(card, pessoas);
  if (d) d.trocasDe(card.id).forEach(function (t) {
    t.necessidade.forEach(function (n) {
      const f = faltam.filter(function (x) { return x.perfil === n.perfil; })[0];
      if (f) f.qtd = Math.max(0, f.qtd - n.qtd);
    });
  });
  return faltam;
}

function mobCardPublico_(c, pessoas, d) {
  const ativos = pessoas.filter(function (x) { return x.ativo; });
  const pend = mobPendencias_(c, ativos);
  const r = {};
  Object.keys(c).forEach(function (k) { if (k !== 'linha' && k !== 'rd_dados') r[k] = c[k]; });
  if (c.rd_dados.campos) r.naRD = mobResumoRD_(c, d);
  r.pessoas = pessoas.map(function (x) {
    const o = {};
    Object.keys(x).forEach(function (k) { if (k !== 'linha') o[k] = x[k]; });
    if (d) o.cidade = d.cidadeDe(x.matricula);
    return o;
  });
  r.faltam = mobFaltamComTrocas_(c, ativos, d).filter(function (f) { return f.qtd > 0; });
  r.pendentes = pend.total;
  r.bloqueios = pend.bloqueios.length;
  r.pendenciasPorSetor = pend.porSetor;
  r.alertasViagem = mobAlertasViagem_(c, ativos);
  r.carros = mobCarrosDoCard_(c, ativos);
  r.trocas = d ? d.trocasDe(c.id).map(function (t) { return { id: t.id, codigo: t.codigo, etapa: t.etapa }; }) : [];
  if (c.origem === 'TROCA' && d) {
    const pai = d.cards.filter(function (x) { return x.id === c.troca_de; })[0];
    r.pai = pai ? { id: pai.id, codigo: pai.codigo, etapa: pai.etapa } : null;
  }
  return r;
}

function mobResponderCard_(id) {
  const d = mobLerTudo_();
  const card = d.cards.filter(function (c) { return c.id === id; })[0];
  if (!card) return { ok: true };
  mobAvisos_(card, d.pessoasDe(id));
  const alvo = card.origem === 'TROCA' ? d.cards.filter(function (c) { return c.id === card.troca_de; })[0] : card;
  return { ok: true, card: mobCardPublico_(card, d.pessoasDe(id), d), levar: alvo && Object.keys(alvo.rd_mover).length ? alvo.id : 0 };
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
    o.docsObj = mobJson_(o.docs, {});
    porMatricula[o.matricula] = o;
    if (MOB_DISPONIVEIS.indexOf(notifNormalizar_(o.status)) > -1) disponiveis++;
  });
  return {
    lista: lista, porMatricula: porMatricula,
    info: { atualizada: props.getProperty('MOB_BASE_ATUALIZADA') || '', total: lista.length,
            disponiveis: disponiveis, erro: props.getProperty('MOB_BASE_ERRO') || '',
            docs: props.getProperty('MOB_DOCS_ATUALIZADA') || '', erroDocs: props.getProperty('MOB_DOCS_ERRO') || '' }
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
   O QUE O PORTAL GRAVA NA REUNIÃO DIÁRIA (v1.40.0; equipe desde a v1.41.0)
   ---------------------------------------------------------------------------
     Bloco                  ao avançar ou voltar pela porta (Documentação/EHS);
     DataIntegracaoCliente  ao informar no card a data que o parque marcou;
     RD_Equipe              ao incluir, tirar ou trocar alguém no card (mobEscreverEquipe_).
   A ação só ANOTA o pedido no card (rd_mover), sem esperar a Reunião, que leva uns
   15 s. Quem grava é mobLevarParaRD_: a tela chama logo em seguida (acaoMobLevarRD_)
   e o acionador de 15 min repete o que não deu certo.
   O pedido só sai do card quando uma leitura confirma o valor no projeto certo.
   =========================================================================== */
const MOB_RD_GRAVA = {
  para: { campo: 'Bloco', motivo: 'motivo', ler: function (x) { return x.Bloco; } },
  data: { campo: 'DataIntegracaoCliente', motivo: 'motivoData', ler: function (x) { return mobDataRD_(x.DataIntegracaoCliente); } }
};
const MOB_MOVER_MOTIVOS = {
  SEM_ESPECIALISTA: 'Falta o especialista do projeto na Reunião Diária. Preencha lá.',
  RECUSOU: 'A Reunião Diária não aceitou a mudança.',
  LINHA_MUDOU: 'A planilha da Reunião mudou no meio da gravação; o que foi mexido voltou ao que era.'
};
const MOB_EQUIPE_MOTIVOS = {
  SEM_VAGA: 'não entrou, porque a equipe de lá já está completa. Tire alguém aqui ou lá.',
  RECUSOU: 'não foi aceito pela Reunião. Confira a situação na VAGAS MESTRE.',
  LINHA_MUDOU: 'não foi gravado, porque a planilha da Reunião mudou no meio.'
};
const MOB_RD_VAGAS = 3;                            // a equipe na Reunião tem 3 linhas

function mobPedirBloco_(card, para) { mobPedirRD_(card, 'para', para); }

/** Anota no card o que a Reunião precisa receber. tipo = chave de MOB_RD_GRAVA. */
function mobPedirRD_(card, tipo, valor) {
  if (!card.rd_park_id) return;                          // card de troca: não existe na Reunião
  const mover = Object.assign({}, card.rd_mover);
  mover[tipo] = valor;
  delete mover[MOB_RD_GRAVA[tipo].motivo];
  mobGravarMover_(card, mover);
}

function mobGravarMover_(card, mover) {
  const txt = Object.keys(mover).length ? JSON.stringify(mover) : '';
  if (txt === (Object.keys(card.rd_mover).length ? JSON.stringify(card.rd_mover) : '')) return;
  const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  mobGravarCampos_(aba, mobLinhaCard_(aba, card.id), COLUNAS_MOB_CARDS, { rd_mover: txt });
  card.rd_mover = mover;
}

/** { id } -> leva agora os projetos anotados para o bloco certo e devolve o card. */
function acaoMobLevarRD_(p) {
  const eu = mobQuem_(p.token);
  if (!eu) return { ok: false, motivo: 'SESSAO' };
  if (!eu.coordena && !mobPodeMarcar_(eu, 'integracao_data')) return { ok: false, motivo: 'SEM_PERMISSAO' };
  try { mobLevarParaRD_(mobLerRD_()); } catch (e) { return { ok: false, motivo: 'REUNIAO' }; }
  return mobComTrava_(function () { return mobResponderCard_(Number(p.id)); });
}

/** Leva à Reunião os pedidos anotados nos cards. rd = leitura feita agora. Devolve a leitura mais nova. */
function mobLevarParaRD_(rd) {
  // Lê dentro da trava: fora dela, uma leitura simultânea poderia recriar os cards.
  const lido = mobComTrava_(function () {
    return { ok: true, pedidos: mobLerTudo_().cards.filter(function (c) { return Object.keys(c.rd_mover).length; }) };
  });
  const pedidos = lido.pedidos || [];
  if (!pedidos.length) return rd;
  const fim = {}, enviados = [];                         // fim[id][tipo] = '' (chegou) ou o motivo de não ter ido
  pedidos.forEach(function (c) {
    const x = mobProjetoRD_(rd, c.rd_park_id);
    fim[c.id] = {};
    Object.keys(MOB_RD_GRAVA).forEach(function (tipo) {
      if (!(tipo in c.rd_mover)) return;
      const valor = c.rd_mover[tipo], g = MOB_RD_GRAVA[tipo];
      if (!mobFaltaNaRD_(x, tipo, valor)) fim[c.id][tipo] = '';
      else if (valor === MOB_RD_DEPOIS && !String(x.Especialista || '').trim()) fim[c.id][tipo] = 'SEM_ESPECIALISTA';
      else if (!mobGravarRD_(x, g.campo, valor)) fim[c.id][tipo] = 'RECUSOU';
      else enviados.push({ card: c, x: x, tipo: tipo, valor: valor, de: g.ler(x) });
    });
  });
  const base = mobBase_(), nomes = mobIndiceNomes_(base), equipes = {}, linhas = [];   // equipes[id][matrícula] = '' ou o motivo
  pedidos.forEach(function (c) {
    if (!c.rd_mover.equipe) return;
    const plano = mobPlanoEquipe_(c, rd, base, nomes);
    equipes[c.id] = plano.fim;
    plano.gravar.forEach(function (w) {
      w.campos = mobEscreverEquipe_(w);
      if (w.campos) linhas.push(w);
      w.mats.forEach(function (m) { plano.fim[m] = w.campos ? '' : 'RECUSOU'; });
    });
  });
  let depois = rd;
  if (enviados.length || linhas.length) {
    // A Reunião grava pelo número da linha: confere que nenhuma linha mudou de lugar no meio.
    depois = mobLerRD_();
    enviados.forEach(function (e) {
      const g = MOB_RD_GRAVA[e.tipo];
      const agora = mobProjetoRD_(depois, e.card.rd_park_id);
      const naLinha = depois.parques.filter(function (y) { return y._row === e.x._row; })[0];
      if (naLinha && naLinha.ParkID !== e.x.ParkID) {
        const era = mobProjetoRD_(rd, naLinha.ParkID);
        if (era && g.ler(era) !== g.ler(naLinha) && g.ler(naLinha) === e.valor && mobGravarRD_(naLinha, g.campo, era[g.campo])) {
          naLinha[g.campo] = era[g.campo];
        }
      }
      fim[e.card.id][e.tipo] = !agora || g.ler(agora) === e.valor ? '' : 'LINHA_MUDOU';
    });
    linhas.forEach(function (w) { mobDesfazerLinhaErrada_(w, rd, depois); });
    linhas.forEach(function (w) {
      const la = mobLinhasRD_(depois, w.x.ParkID);
      w.mats.forEach(function (m) {
        const chegou = !!mobLinhaDe_(la, m, base, nomes) === (w.card.rd_mover.equipe[m].op === 'E');
        if (!chegou) equipes[w.card.id][m] = 'LINHA_MUDOU';
      });
    });
  }
  mobComTrava_(function () {
    mobLerTudo_().cards.forEach(function (c) {
      if (!fim[c.id]) return;
      const antes = pedidos.filter(function (x) { return x.id === c.id; })[0].rd_mover;
      const mover = Object.assign({}, c.rd_mover);
      Object.keys(fim[c.id]).forEach(function (tipo) {
        const g = MOB_RD_GRAVA[tipo], motivo = fim[c.id][tipo];
        if (mover[tipo] !== antes[tipo]) return;         // pediram outra coisa enquanto gravava
        delete mover[g.motivo];
        if (motivo) mover[g.motivo] = motivo; else delete mover[tipo];
        const e = enviados.filter(function (x) { return x.card.id === c.id && x.tipo === tipo; })[0];
        if (motivo || !e || tipo !== 'para') return;
        mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), c.linha, COLUNAS_MOB_CARDS, { rd_bloco: e.valor });
        mobLog_(c.id, MOB_RD_EU, 'BLOCO', MOB_RD_BLOCOS[e.de] + ' -> ' + MOB_RD_BLOCOS[e.valor]);
      });
      if (equipes[c.id]) mobFecharEquipe_(c, mover, antes.equipe, equipes[c.id]);
      mobGravarMover_(c, mover);
    });
    return { ok: true };
  });
  return depois;
}

/* --- Equipe: rd_mover.equipe = { matrícula: { op: 'E' entra | 'S' sai, nome, motivo } } --- */

/** Anota que a equipe da Reunião precisa mudar. Chamar dentro da trava, com d recém-lido.
 *  O substituto de uma troca conta na equipe do card original; se o projeto já está em campo,
 *  a Reunião só muda quando ele entra no original (quem sai segue no parque até lá). */
function mobPedirEquipe_(d, card, mats, op) {
  const deTroca = card.origem === 'TROCA';
  const alvo = deTroca ? d.cards.filter(function (c) { return c.id === card.troca_de; })[0] : card;
  if (!alvo || !alvo.rd_park_id || alvo.rd_bloco === 'EXCLUIDO' || !mats.length) return;
  if (deTroca && alvo.rd_bloco === MOB_RD_BLOCO_CAMPO) return;
  const base = mobBase_(), equipe = Object.assign({}, alvo.rd_mover.equipe);
  mats.forEach(function (m) { equipe[m] = { op: op, nome: (base.porMatricula[m] || {}).nome || m }; });
  mobGravarMover_(alvo, Object.assign({}, alvo.rd_mover, { equipe: equipe }));
}

/** Frases do que não conseguiu entrar ou sair da equipe na Reunião. */
function mobEquipeParada_(card) {
  const equipe = card.rd_mover.equipe || {};
  return Object.keys(equipe).filter(function (m) { return equipe[m].motivo; }).map(function (m) {
    return equipe[m].nome + (equipe[m].op === 'S' ? ' (saída) ' : ' ') + MOB_EQUIPE_MOTIVOS[equipe[m].motivo];
  });
}

function mobAtivos_(d, id) {
  return d.pessoasDe(id).filter(function (x) { return x.ativo; }).map(function (x) { return x.matricula; });
}

function mobLinhasRD_(rd, parkId) {
  return rd.equipe.filter(function (e) { return e.ParkID === parkId; })
    .sort(function (a, b) { return (Number(a.Ordem) || 0) - (Number(b.Ordem) || 0); });
}

/** Linha da equipe em que a pessoa está. Compara também o nome, por causa de homônimos na VAGAS MESTRE. */
function mobLinhaDe_(linhas, matricula, base, nomes) {
  const b = base.porMatricula[matricula];
  return linhas.filter(function (l) {
    const nome = mobNomeRD_(l.Val1);
    if (!nome) return false;
    const quem = mobAcharNome_(nomes, nome);
    return quem ? quem.matricula === matricula : !!b && notifNormalizar_(nome) === notifNormalizar_(b.nome);
  })[0];
}

/** O que gravar na RD_Equipe: quem entra ocupa a linha de quem sai ou uma vaga em branco, nunca a de outra pessoa. */
function mobPlanoEquipe_(card, rd, base, nomes) {
  const x = mobProjetoRD_(rd, card.rd_park_id), pedido = card.rd_mover.equipe, fim = {}, gravar = [];
  const linhas = x ? mobLinhasRD_(rd, x.ParkID) : [];
  const livres = linhas.filter(function (l) { return !mobNomeRD_(l.Val1); });
  const entram = [], saem = [];
  let total = linhas.length;
  Object.keys(pedido).forEach(function (m) {
    const linha = mobLinhaDe_(linhas, m, base, nomes), entra = pedido[m].op === 'E';
    if (!x || !!linha === entra) fim[m] = '';
    else if (entra) entram.push(m);
    else saem.push({ m: m, linha: linha });
  });
  entram.forEach(function (m) {
    const b = base.porMatricula[m];
    if (!b) { fim[m] = 'RECUSOU'; return; }
    const sai = saem.shift(), linha = sai ? sai.linha : livres.shift();
    if (!linha && total >= MOB_RD_VAGAS) { fim[m] = 'SEM_VAGA'; return; }
    if (!linha) total++;
    gravar.push({ card: card, x: x, linha: linha, ordem: total, b: b, mats: sai ? [m, sai.m] : [m] });
  });
  saem.forEach(function (s) { gravar.push({ card: card, x: x, linha: s.linha, b: null, mats: [s.m] }); });
  return { fim: fim, gravar: gravar };
}

/** Troca a pessoa de uma linha como a tela da Reunião faz: a certificação é a de quem entra e o resto da
 *  linha (observação, integração, data de mobilização) era de quem saiu. Devolve o que gravou, ou null se recusou. */
function mobEscreverEquipe_(w) {
  const colunas = String(w.x.ColunasEquipe || 'Nome — Estado,Certificação').split(',');
  let iCert = -1;
  colunas.forEach(function (c, i) { if (iCert < 0 && notifNormalizar_(c).indexOf('CERTIFICA') === 0) iCert = i; });
  const campos = { Val1: w.b ? w.b.nome : '' };
  ['Val2', 'Val3', 'Val4', 'Val5', 'Val6', 'Val7', 'IntRH', 'IntDP', 'IntFrota', 'IntEHS', 'IntMedicao', 'MobData']
    .forEach(function (k) { campos[k] = ''; });
  campos['Val' + ((iCert < 0 ? 1 : iCert) + 1)] = w.b ? mobCertificacao_(w.b) : '';
  if (w.b && w.x.Bloco === MOB_RD_BLOCO_CAMPO) campos.MobData = mobBr_(mobHoje_());
  if (!w.linha) {
    return mobPostRD_({ action: 'addRow', sheet: 'RD_Equipe', template: Object.assign({ ParkID: w.x.ParkID, Ordem: w.ordem }, campos) }) ? campos : null;
  }
  const mudar = Object.keys(campos).filter(function (k) { return String(w.linha[k] == null ? '' : w.linha[k]).trim() !== campos[k]; });
  const gravou = {};
  for (let i = 0; i < mudar.length; i++) {                // Val1 vai primeiro: é ele que a Reunião confere
    const ok = mobPostRD_({ action: 'updateCell', sheet: 'RD_Equipe', row: w.linha._row, parkId: w.x.ParkID,
      field: mudar[i], value: campos[mudar[i]], autoUnblank: false });
    if (ok) gravou[mudar[i]] = campos[mudar[i]];
    else if (mudar[i] === 'Val1') return null;
  }
  return gravou;
}

/** "N1 + BST + ART": nível da VAGAS MESTRE e os cursos BST e ART, igual à coluna Certificação da Reunião. */
function mobCertificacao_(b) {
  const nivel = (/\bN\s*[123]\b/i.exec(b.nivel) || [b.nivel])[0].replace(/\s+/g, '').toUpperCase();
  const cursos = String(b.treinamentos || '').split(', ');
  return [nivel].concat(['BST', 'ART'].filter(function (c) { return cursos.indexOf(c) > -1; })).filter(String).join(' + ');
}

/** Se a linha mudou de lugar no meio, devolve o que era de outra pessoa. */
function mobDesfazerLinhaErrada_(w, rd, depois) {
  if (!w.linha) return;
  const agora = depois.equipe.filter(function (e) { return e._row === w.linha._row; })[0];
  if (!agora || (agora.ParkID === w.linha.ParkID && Number(agora.Ordem) === Number(w.linha.Ordem))) return;
  const era = rd.equipe.filter(function (e) { return e.ParkID === agora.ParkID && Number(e.Ordem) === Number(agora.Ordem); })[0];
  if (!era) return;
  Object.keys(w.campos).forEach(function (k) {
    const antes = String(era[k] == null ? '' : era[k]);
    if (String(agora[k] || '') !== w.campos[k] || antes === w.campos[k]) return;
    if (mobPostRD_({ action: 'updateCell', sheet: 'RD_Equipe', row: agora._row, parkId: agora.ParkID, field: k, value: antes, autoUnblank: false })) agora[k] = antes;
  });
}

/** Tira do card o que a Reunião já recebeu e guarda isso como "a equipe de lá na última leitura". */
function mobFecharEquipe_(c, mover, pedido, fim) {
  const equipe = Object.assign({}, mover.equipe), dados = c.rd_dados;
  let mudou = false;
  Object.keys(fim).forEach(function (m) {
    if (!equipe[m] || equipe[m].op !== pedido[m].op) return;   // pediram outra coisa enquanto gravava
    if (fim[m]) { equipe[m] = Object.assign({}, equipe[m], { motivo: fim[m] }); return; }
    if (dados.equipe) {
      dados.equipe = dados.equipe.filter(function (y) { return y !== m; }).concat(equipe[m].op === 'E' ? [m] : []);
      if (dados.vindos.indexOf(m) < 0) dados.vindos.push(m);
      mudou = true;
    }
    mobLog_(c.id, MOB_RD_EU, 'EQUIPE_RD', m + ' ' + equipe[m].nome + (equipe[m].op === 'E' ? ' está' : ' não está mais') + ' na equipe da Reunião');
    delete equipe[m];
  });
  if (Object.keys(equipe).length) mover.equipe = equipe; else delete mover.equipe;
  if (mudou) mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), c.linha, COLUNAS_MOB_CARDS, { rd_dados: JSON.stringify(dados) });
}

/** O projeto ainda precisa receber este valor? Bloco só muda se ele ainda estiver do outro lado da porta. */
function mobFaltaNaRD_(x, tipo, valor) {
  if (!x) return false;
  if (tipo === 'para') return x.Bloco === (valor === MOB_RD_DEPOIS ? MOB_RD_ANTES : MOB_RD_DEPOIS);
  return MOB_RD_GRAVA[tipo].ler(x) !== valor;
}

function mobProjetoRD_(rd, parkId) {
  return rd.parques.filter(function (x) { return x.ParkID === parkId; })[0];
}

/** Data vai como texto dd/mm/aaaa, com apóstrofo, igual à tela da Reunião (senão o Sheets troca dia e mês). */
function mobGravarRD_(x, campo, valor) {
  const iso = mobIso_(valor), texto = iso ? mobBr_(iso) : String(valor == null ? '' : valor);
  return mobPostRD_({ action: 'updateCell', sheet: 'RD_Parques', row: x._row, parkId: x.ParkID,
    field: campo, value: (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(texto) ? "'" : '') + texto, autoUnblank: false });
}

function mobPostRD_(pedido) {
  const url = PropertiesService.getScriptProperties().getProperty('MOB_RD_URL') || MOB_RD_URL_PADRAO;
  try {
    const resp = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8', muteHttpExceptions: true,
      payload: JSON.stringify(pedido) });
    return resp.getResponseCode() === 200 && mobJson_(resp.getContentText(), { ok: false }).ok !== false;
  } catch (e) { return false; }
}


/* ===========================================================================
   START PELA REUNIÃO DIÁRIA (só leitura)
   =========================================================================== */

/** Lê a Reunião Diária e devolve os projetos de verdade (sem as vagas em branco). */
function mobLerRD_() {
  const url = PropertiesService.getScriptProperties().getProperty('MOB_RD_URL') || MOB_RD_URL_PADRAO;
  const resp = UrlFetchApp.fetch(url + '?_=' + Date.now(), { muteHttpExceptions: true, followRedirects: true });
  if (resp.getResponseCode() !== 200) throw new Error('Reunião Diária respondeu ' + resp.getResponseCode());
  const j = JSON.parse(resp.getContentText());
  if (!j || !Array.isArray(j.parques) || !j.parques.length) throw new Error('Resposta da Reunião Diária sem a lista de projetos');
  const vazio = function (v) { return v === true || String(v).toUpperCase() === 'TRUE'; };
  return {
    parques: j.parques.filter(function (x) { return x.ParkID && !vazio(x.Placeholder) && String(x.NomeParque || '').trim(); }),
    equipe: Array.isArray(j.equipe) ? j.equipe : []
  };
}

/** Quem está na equipe de um projeto em Parques Ativos (Bloco 1) da Reunião = em campo.
 *  Guarda { matricula: parque } para a escolha de pessoas esconder essa gente. */
function mobGuardarEmCampo_(rd, base) {
  const ativos = {};
  rd.parques.forEach(function (x) { if (x.Bloco === MOB_RD_BLOCO_CAMPO) ativos[x.ParkID] = String(x.NomeParque || '').trim(); });
  const idx = mobIndiceNomes_(base);
  const emCampo = {};
  rd.equipe.forEach(function (e) {
    if (!ativos[e.ParkID] || !String(e.Val1 || '').trim()) return;
    const b = mobAcharNome_(idx, mobNomeRD_(e.Val1));
    if (b) emCampo[b.matricula] = ativos[e.ParkID];
  });
  PropertiesService.getScriptProperties().setProperty('MOB_EM_CAMPO', JSON.stringify(emCampo));
  return emCampo;
}

function mobEmCampo_() {
  return mobJson_(PropertiesService.getScriptProperties().getProperty('MOB_EM_CAMPO'), {});
}

/** Por que a pessoa não pode ser escolhida ('' = pode). Só vale para a escolha manual:
 *  a equipe que a própria Reunião montou entra como veio. */
function mobPorQueFora_(b, emCampo, ocupados, codigoCard) {
  if (ocupados[b.matricula]) return ocupados[b.matricula] === codigoCard ? 'neste' : 'outra';
  if (emCampo[b.matricula]) return 'campo';
  if (MOB_DISPONIVEIS.indexOf(notifNormalizar_(b.status)) < 0) return 'indisponivel';
  return '';
}

/** { parkId? } sem sessão: a Reunião Diária avisa que mudou um projeto. Só manda ler a Reunião agora, o que já é seguro repetir; por isso não pede senha. */
function acaoMobAvisoRD_(p) {
  const cache = CacheService.getScriptCache();
  if (cache.get('mob_aviso_rd')) return { ok: true, pulou: true };
  cache.put('mob_aviso_rd', '1', MOB_AVISO_RD_SEG);
  try {
    const s = mobSincronizarRD_();
    if (s.ocupado) return { ok: true, ocupado: true };
    PropertiesService.getScriptProperties().setProperty('MOB_RD_AVISO',
      Utilities.formatDate(new Date(), MOB_FUSO, "yyyy-MM-dd'T'HH:mm"));
    return { ok: true, criadas: s.criadas.map(function (c) { return c.codigo; }) };
  } catch (e) {
    PropertiesService.getScriptProperties().setProperty('MOB_RD_ERRO', String(e).slice(0, 300));
    return { ok: false, motivo: 'REUNIAO' };
  }
}

/** Projeto da Reunião que vira mobilização. "TÉCNICO · FULANO" é uma pessoa solta, não um projeto. */
function mobEmPreparoRD_(x) {
  return MOB_RD_BLOCOS_START.indexOf(x.Bloco) > -1 && !/^T[ÉE]CNICO\s*·/i.test(String(x.NomeParque).trim());
}

/** Deixa as mobilizações iguais à Reunião Diária: atualiza as que existem e cria as que faltam.
 *  A trava é a mesma de todos os módulos do portal: por isso cada card novo pega e solta a sua,
 *  e o que não couber em limiteMs fica para a próxima leitura. */
function mobSincronizarRD_(limiteMs) {
  const rd = mobLevarParaRD_(mobLerRD_());
  const ate = Date.now() + (limiteMs || MOB_RD_LIMITE_MS);
  const base = mobBase_();
  const nomes = mobIndiceNomes_(base);
  const emPreparo = rd.parques.filter(mobEmPreparoRD_);
  const saida = { criadas: [], atualizadas: 0, projetos: emPreparo.length, restam: 0 };

  const feito = mobComTrava_(function () {
    const d = mobLerTudo_();
    saida.atualizadas = mobAtualizarDaRD_(rd, d, base, nomes);
    mobGuardarEmCampo_(rd, base);
    return { ok: true, faltam: emPreparo.filter(function (x) { return !mobTemCardRD_(d, x.ParkID); }) };
  });
  if (!feito.ok) return { criadas: [], ocupado: true };

  feito.faltam.forEach(function (x) {
    if (Date.now() > ate) { saida.restam++; return; }
    const r = mobComTrava_(function () {
      const d = mobLerTudo_();
      // Outra leitura (botão e acionador juntos) pode ter criado enquanto a trava estava solta.
      return mobTemCardRD_(d, x.ParkID) ? { ok: true } : { ok: true, criada: mobCriarDaRD_(x, rd, base, nomes) };
    });
    if (r.criada) saida.criadas.push(r.criada);
    else if (!r.ok) saida.restam++;
  });

  mobComTrava_(function () { mobAvisosTodos_(mobLerTudo_()); return { ok: true }; });
  PropertiesService.getScriptProperties().setProperties({
    MOB_RD_LIDA: Utilities.formatDate(new Date(), MOB_FUSO, "yyyy-MM-dd'T'HH:mm"), MOB_RD_ERRO: ''
  });
  return saida;
}

function mobTemCardRD_(d, parkId) {
  return d.todos.some(function (c) { return c.rd_park_id === parkId; });
}

/** O que a Reunião diz de um projeto agora. Fica guardado no card (rd_dados) para a próxima leitura
 *  saber o que mudou LÁ e não passar por cima do que alguém editou AQUI. */
function mobFotoRD_(x, rd, nomes, perfis) {
  // "TROCA · PARQUE": a linha não tem cliente nem local; valem os do projeto original.
  const deTroca = /^b3-troca-(.+?)--/.exec(x.ParkID);
  const original = (deTroca && rd.parques.filter(function (p) { return p.ParkID === deTroca[1]; })[0]) || {};
  const vale = function (campo) { return String(x[campo] || original[campo] || '').trim(); };
  const inicio = mobDataRD_(x.Data);
  const linhas = rd.equipe.filter(function (e) { return e.ParkID === x.ParkID; })
    .sort(function (a, b) { return (Number(a.Ordem) || 0) - (Number(b.Ordem) || 0); });
  const foto = {
    campos: {
      cliente: mobTexto_(vale('Cliente'), 80) || '—', parque: mobTexto_(x.NomeParque, 120),
      inicio: inicio, fim: mobSomarDuracao_(inicio, x.Duracao), supervisor: mobTexto_(vale('Supervisor'), 80),
      local: mobTexto_([vale('Cidade'), vale('Estado')].filter(String).join(' / '), 120),
      data_integracao: mobDataRD_(x.DataIntegracaoCliente)
    },
    datas: [x.Data, x.Duracao].map(function (v) { return String(v || '—').trim(); }).join(' · '),
    pessoas: [], semCadastro: [], semNome: 0, troca: ''
  };
  const conta = {};
  linhas.forEach(function (e) {
    const nome = mobNomeRD_(e.Val1);
    if (!nome) { foto.semNome++; return; }
    const b = mobAcharNome_(nomes, nome);
    const perfil = (b && perfis && perfis[b.matricula]) || mobPerfilRD_(e.Val2) || (b ? mobPerfilRD_(b.nivel) : '');
    if (perfil) conta[perfil] = (conta[perfil] || 0) + 1;
    if (b) foto.pessoas.push({ matricula: b.matricula, perfil: perfil });
    else foto.semCadastro.push(nome);
    if (deTroca && !foto.troca) foto.troca = mobTexto_(e.Val3, 200);
  });
  if (deTroca) foto.semNome = linhas.some(function (e) { return mobNomeRD_(e.Val1); }) ? 0 : 1;   // troca é de uma pessoa só
  foto.nec = Object.keys(conta).map(function (k) { return { perfil: k, qtd: conta[k] }; });
  return foto;
}

/** O que vai para a coluna rd_dados. Quem está preso em outra mobilização (emOutra) fica fora de
 *  "equipe" de propósito: a próxima leitura tenta incluir de novo. */
function mobDadosRD_(foto, antes, emOutra) {
  const equipe = foto.pessoas.map(function (x) { return x.matricula; })
    .filter(function (m) { return !emOutra.some(function (o) { return o.matricula === m; }); });
  const vindos = (antes.vindos || []).slice();
  equipe.forEach(function (m) { if (vindos.indexOf(m) < 0) vindos.push(m); });
  return { campos: foto.campos, datas: foto.datas, nec: foto.nec, equipe: equipe, vindos: vindos,
    semCadastro: foto.semCadastro, semNome: foto.semNome, troca: foto.troca,
    emOutra: emOutra.map(function (o) { return o.texto; }) };
}

/** Quem saiu da equipe na Reunião sai do card (ou da troca dele). Quem foi incluído aqui e não chegou lá é pedido de novo.
 *  Projeto que sumiu da Reunião mantém a equipe, menos quem já aparece em outro projeto de lá.
 *  Devolve { matrícula: { itens, parque } } de quem saiu, para não perder o que já estava marcado. */
function mobTirarQuemSaiu_(rd, d, base, nomes) {
  const abaP = mobAba_(ABA_MOB_PESSOAS, COLUNAS_MOB_PESSOAS), saiu = {}, emParque = {};
  if (!rd.equipe.length) return saiu;
  rd.equipe.forEach(function (e) {
    const x = mobProjetoRD_(rd, e.ParkID), b = x && mobNomeRD_(e.Val1) ? mobAcharNome_(nomes, mobNomeRD_(e.Val1)) : null;
    if (b) emParque[b.matricula] = String(x.NomeParque).trim();
  });
  const tirar = function (card, p, motivo) {
    mobGravarCampos_(abaP, p.linha, COLUNAS_MOB_PESSOAS, { ativo: 'NAO', motivo_saida: motivo });
    mobLog_(card.id, MOB_RD_EU, 'REMOVER', p.matricula + ': ' + motivo);
    p.ativo = false;
    saiu[p.matricula] = { itens: p.itens, parque: card.rd_park_id };
  };
  d.cards.forEach(function (card) {
    if (!card.rd_park_id || card.etapa === 'DESMOB' || !card.rd_dados.vindos) return;
    const la = mobProjetoRD_(rd, card.rd_park_id) ? mobLinhasRD_(rd, card.rd_park_id) : null;
    if (la && !la.length) return;                        // projeto sem nenhuma linha de equipe: leitura no meio da criação
    const pedido = card.rd_mover.equipe || {};
    [card].concat(d.trocasDe(card.id)).forEach(function (t) {
      const faltaLa = [];
      d.pessoasDe(t.id).forEach(function (p) {
        if (!p.ativo || pedido[p.matricula]) return;
        if (!la) { if (emParque[p.matricula]) tirar(t, p, 'Na Reunião, passou para ' + emParque[p.matricula]); return; }
        if (mobLinhaDe_(la, p.matricula, base, nomes)) return;
        if (card.rd_dados.vindos.indexOf(p.matricula) > -1) tirar(t, p, 'Saiu da equipe na Reunião Diária');
        else faltaLa.push(p.matricula);
      });
      mobPedirEquipe_(d, t, faltaLa, 'E');
    });
  });
  return saiu;
}

/** Leva para os cards o que mudou na Reunião. Devolve quantos mudaram. Chamar dentro da trava.
 *  A equipe acompanha até a Desmobilização; os outros campos, até Mobilizado, e só se não foram editados aqui. */
function mobAtualizarDaRD_(rd, d, base, nomes) {
  const aba = mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS);
  const naRD = {}, ativo = {};
  rd.parques.forEach(function (x) { naRD[x.ParkID] = x; });
  d.cards.forEach(function (c) { ativo[c.id] = c; });
  let mudaram = 0;
  const saiu = mobTirarQuemSaiu_(rd, d, base, nomes);
  d.todos.forEach(function (t) {
    if (!t.rd_park_id) return;
    const x = naRD[t.rd_park_id], card = ativo[t.id];
    const bloco = x ? x.Bloco : 'EXCLUIDO';
    const muda = {};
    if (t.rd_bloco !== bloco) muda.rd_bloco = bloco;
    if (x && card && card.etapa !== 'DESMOB') {
      const daqui = [card].concat(d.trocasDe(card.id)), perfis = {};
      daqui.forEach(function (c) { d.pessoasDe(c.id).forEach(function (p) { if (p.ativo) perfis[p.matricula] = p.perfil; }); });
      const antes = card.rd_dados, foto = mobFotoRD_(x, rd, nomes, perfis);
      let emOutra = [];
      if (antes.campos) {
        if (mobIndiceEtapa_(card.etapa) < mobIndiceEtapa_('MOBILIZADO')) MOB_RD_CAMPOS.forEach(function (k) {
          const novo = foto.campos[k];
          if (novo && novo !== antes.campos[k] && card[k] === antes.campos[k]) muda[k] = card[k] = novo;
        });
        // Vaga que ficou sem nome lá continua sendo vaga aqui.
        const vagas = function (l) { return l.reduce(function (s, n) { return s + n.qtd; }, 0); };
        if (foto.semNome && vagas(foto.nec) < vagas(antes.nec)) foto.nec = antes.nec;
        const nec = JSON.stringify(foto.nec);
        if (nec !== JSON.stringify(antes.nec) && JSON.stringify(card.necessidade) === JSON.stringify(antes.nec)) {
          muda.necessidade = nec;
          card.necessidade = foto.nec;
        }
        const pedido = card.rd_mover.equipe || {};
        const novas = foto.pessoas.filter(function (p) {
          return antes.equipe.indexOf(p.matricula) < 0 && !perfis[p.matricula] && !pedido[p.matricula];
        });
        novas.forEach(function (p) {                     // voltou, ou veio da troca deste parque: mantém o que já estava marcado
          const veio = saiu[p.matricula], troca = veio && /^b3-troca-(.+?)--/.exec(veio.parque);
          const volta = d.pessoasDe(card.id).filter(function (y) { return y.matricula === p.matricula && /^Saiu da equipe na Reunião/.test(y.motivo_saida); }).pop();
          if (troca && troca[1] === card.rd_park_id) p.itens = veio.itens;
          else if (volta) p.itens = volta.itens;
        });
        if (novas.length) {
          const res = mobIncluirPessoas_(card, novas, MOB_RD_EU, d, base);
          emOutra = res.emOutra;
          if (res.incluidos.length) d = mobLerTudo_();   // o próximo card precisa saber que essa gente já está ocupada
        }
      }
      const dados = JSON.stringify(mobDadosRD_(foto, antes, emOutra));
      if (dados !== JSON.stringify(antes)) muda.rd_dados = dados;
    }
    const campos = Object.keys(muda);
    if (!campos.length) return;
    mobGravarCampos_(aba, t.linha, COLUNAS_MOB_CARDS, muda);
    mudaram++;
    const visiveis = campos.filter(function (k) { return MOB_RD_CAMPOS.indexOf(k) > -1; });
    if (visiveis.length) mobLog_(t.id, MOB_RD_EU, 'REUNIAO', visiveis.map(function (k) { return k + ': ' + muda[k]; }).join('; '));
  });
  return mudaram;
}

/** Gente da equipe de lá que não está neste card nem nas trocas dele. Em campo, quem está sendo trocado não conta. */
function mobSoNaRD_(card, d) {
  if (!card.rd_dados.equipe || card.etapa === 'DESMOB') return [];
  const pedido = card.rd_mover.equipe || {}, aqui = {};
  mobAtivos_(d, card.id).forEach(function (m) { aqui[m] = true; });
  d.trocasDe(card.id).forEach(function (t) {
    mobAtivos_(d, t.id).forEach(function (m) { aqui[m] = true; });
    if (card.rd_bloco === MOB_RD_BLOCO_CAMPO) aqui[t.troca_sai] = true;
  });
  return card.rd_dados.equipe.filter(function (m) { return !aqui[m] && !pedido[m]; }).map(function (m) {
    return (d.pessoasDe(card.id).filter(function (p) { return p.matricula === m; })[0] || { nome: 'matrícula ' + m }).nome;
  });
}

function mobResumoRD_(card, d) {
  const dados = card.rd_dados;
  return {
    diferente: ['inicio', 'fim', 'supervisor'].filter(function (k) { return dados.campos[k] && dados.campos[k] !== card[k]; })
      .map(function (k) { return { campo: k, valor: dados.campos[k] }; }),
    datas: card.inicio && card.fim ? '' : dados.datas,
    soLa: d ? mobSoNaRD_(card, d) : [],
    semCadastro: dados.semCadastro, semNome: dados.semNome, emOutra: dados.emOutra, troca: dados.troca
  };
}

/** Card novo a partir de um projeto da Reunião: datas, vagas (perfil da equipe montada lá)
 *  e as pessoas, achadas pelo nome na VAGAS MESTRE. Chamar dentro da trava. */
function mobCriarDaRD_(x, rd, base, nomes) {
  const foto = mobFotoRD_(x, rd, nomes);
  const campos = { necessidade: foto.nec, origem: 'RD', rd_park_id: x.ParkID, rd_bloco: x.Bloco,
    observacoes: 'Nasceu da Reunião Diária em ' + mobBr_(mobHoje_()) + '.', rd_dados: JSON.stringify(mobDadosRD_(foto, {}, [])) };
  MOB_RD_CAMPOS.forEach(function (k) { campos[k] = foto.campos[k]; });
  const novo = mobNovoCard_(campos, MOB_RD_EU);
  let res = { incluidos: [], emOutra: [] };
  if (foto.pessoas.length) {
    const d = mobLerTudo_();
    const card = d.cards.filter(function (c) { return c.id === novo.id; })[0];
    res = mobIncluirPessoas_(card, foto.pessoas, MOB_RD_EU, d, base);
    if (res.emOutra.length) {
      mobGravarCampos_(mobAba_(ABA_MOB_CARDS, COLUNAS_MOB_CARDS), card.linha, COLUNAS_MOB_CARDS,
        { rd_dados: JSON.stringify(mobDadosRD_(foto, {}, res.emOutra)) });
    }
  }
  return { id: novo.id, codigo: novo.codigo, parque: x.NomeParque, pessoas: res.incluidos.length, semCadastro: foto.semCadastro.length };
}

/** "DIEGO BARBOZA ELIAS — RJ" -> "DIEGO BARBOZA ELIAS" */
function mobNomeRD_(v) {
  return String(v || '').split(/\s+[—–]\s+/)[0].replace(/\s+-\s+[A-Z]{2}$/, '').trim();
}

/** "N3 +ART*" -> "N3 + ART" (mesmo formato da lista de perfis do pedido). Recado digitado no campo não é perfil. */
function mobPerfilRD_(v) {
  return String(v || '').toUpperCase().replace(/\*/g, '').replace(/\s*\+\s*/g, ' + ').replace(/\s+/g, ' ').replace(/^\+ | \+$/g, '').trim()
    .replace(/^.{31,}$/, '');
}

function mobIndiceNomes_(base) {
  const idx = {};
  base.lista.forEach(function (b) {
    const k = notifNormalizar_(b.nome);
    (idx[k] = idx[k] || []).push(b);
  });
  return idx;
}

/** Nome igual (sem acento); se não houver, um único cadastro que comece com o nome (ou vice-versa). */
function mobAcharNome_(idx, nome) {
  const k = notifNormalizar_(nome);
  if (!k) return null;
  if (idx[k] && idx[k].length === 1) return idx[k][0];
  if (idx[k]) return null;                           // homônimos: melhor a Coordenação escolher
  const parecidos = Object.keys(idx).filter(function (n) {
    return (n.indexOf(k + ' ') === 0 || k.indexOf(n + ' ') === 0) && idx[n].length === 1;
  });
  return parecidos.length === 1 ? idx[parecidos[0]][0] : null;
}

/** "04/01/27", "04/01/2027" ou "2027-01-04" -> "2027-01-04" ('' se não der). */
function mobDataRD_(v) {
  const s = String(v == null ? '' : v).trim().replace(/^'/, '');
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  if (!m) return '';
  const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return ano + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}

/** Fim previsto = início + "2 meses" / "3 semanas" / "45 dias" ('' se não der). */
function mobSomarDuracao_(inicio, duracao) {
  const m = /(\d+)\s*(m[eê]s|meses|sem|dia)/i.exec(String(duracao || ''));
  if (!inicio || !m) return '';
  const n = Number(m[1]), p = inicio.split('-').map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  const u = m[2].toLowerCase();
  if (u.indexOf('m') === 0) dt.setUTCMonth(dt.getUTCMonth() + n);
  else if (u === 'sem') dt.setUTCDate(dt.getUTCDate() + 7 * n);
  else dt.setUTCDate(dt.getUTCDate() + n);
  dt.setUTCDate(dt.getUTCDate() - 1);               // 2 meses a partir de 04/01 terminam em 03/03
  return dt.getUTCFullYear() + '-' + ('0' + (dt.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + dt.getUTCDate()).slice(-2);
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
  const ehs = mobBaixarDocs_(props);
  r.linhas.forEach(function (l) { l.push(JSON.stringify(ehs.docs[l[0]] || {})); });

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
    MOB_BASE_ERRO: '',
    MOB_DOCS_ERRO: ehs.erro
  });
  if (!ehs.erro) props.setProperty('MOB_DOCS_ATUALIZADA', Utilities.formatDate(new Date(), MOB_FUSO, "yyyy-MM-dd'T'HH:mm"));
  const disp = r.linhas.filter(function (l) { return MOB_DISPONIVEIS.indexOf(notifNormalizar_(l[6])) > -1; }).length;
  return { total: r.linhas.length, disponiveis: disp, tdoc: r.colunasTdoc };
}

/** Validades por matrícula, da planilha do EHS. Se ela falhar, valem as da última leitura. */
function mobBaixarDocs_(props) {
  try {
    const resp = dbxPortal_('https://content.dropboxapi.com/2/files/download',
      { path: props.getProperty('MOB_EHS_CAMINHO') || MOB_EHS_CAMINHO_PADRAO }, true);
    return { docs: mobLerDocsEHS_(resp.getBlob().setContentType('application/zip')), erro: '' };
  } catch (e) {
    registrar_('AUTOMACAO', 'MOB_DOCS', 'FALHA', String(e).slice(0, 300));
    const docs = {};
    mobBase_().lista.forEach(function (o) { docs[o.matricula] = o.docsObj; });
    return { docs: docs, erro: String(e).slice(0, 300) };
  }
}

/** Abre uma aba de um .xlsx (blob zip): { linha: { coluna: valor } }. */
function mobAbrirAba_(zipBlob, nomeAba) {
  const arq = {};
  Utilities.unzip(zipBlob).forEach(function (b) { arq[b.getName()] = b; });
  const txt = function (n) { if (!arq[n]) throw new Error('Arquivo ' + n + ' não está no .xlsx'); return arq[n].getDataAsString('UTF-8'); };
  const caminho = plCaminhoSheet_(txt('xl/workbook.xml'), txt('xl/_rels/workbook.xml.rels'), nomeAba);
  return mobCelulas_(txt(caminho), arq['xl/sharedStrings.xml'] ? plSharedStrings_(txt('xl/sharedStrings.xml')) : []);
}

/** Planilha do EHS: { matrícula: { aso: 'aaaa-mm-dd' | 'NAO POSSUI', ... } }.
    Cada documento é um grupo de colunas: o título fica na linha de cima da que tem "MAT.". */
function mobLerDocsEHS_(zipBlob) {
  const celulas = mobAbrirAba_(zipBlob, MOB_EHS_ABA);
  const numeros = Object.keys(celulas).map(Number).sort(function (a, b) { return a - b; });
  const lnCab = numeros.filter(function (n) { return notifNormalizar_(celulas[n].A || '') === 'MAT'; })[0];
  if (!lnCab) throw new Error('Cabeçalho "MAT." não encontrado na aba ' + MOB_EHS_ABA);
  const cab = celulas[lnCab], titulos = celulas[lnCab - 1] || {};
  const colunas = Object.keys(Object.assign({}, cab, titulos)).sort(function (a, b) { return mobColNum_(a) - mobColNum_(b); });
  const cols = {};
  let grupo = '', primeira = '';
  colunas.forEach(function (c) {
    if (String(titulos[c] || '').trim()) { grupo = notifNormalizar_(String(titulos[c]).replace(/\(.*$/, '')); primeira = c; }
    if (notifNormalizar_(cab[c] || '') !== 'VALIDADE') return;
    Object.keys(MOB_DOCS_EHS).forEach(function (k) {
      if (!cols[k] && notifNormalizar_(MOB_DOCS_EHS[k]) === grupo) cols[k] = { feito: primeira, validade: c };
    });
  });
  const faltam = Object.keys(MOB_DOCS_EHS).filter(function (k) { return !cols[k]; });
  if (faltam.length) throw new Error('Planilha do EHS sem a coluna de validade de: ' + faltam.join(', '));

  const out = {};
  numeros.forEach(function (n) {
    if (n <= lnCab) return;
    const l = celulas[n], mat = String(l.A || '').trim().replace(/\.0+$/, '');
    if (!/^\d+$/.test(mat)) return;
    const docs = {};
    Object.keys(cols).forEach(function (k) {
      const d = mobDataCelula_(l[cols[k].validade]);
      if (d) docs[k] = d;
      else if (notifNormalizar_(l[cols[k].feito] || '') === MOB_NAO_POSSUI) docs[k] = MOB_NAO_POSSUI;
    });
    out[mat] = docs;
  });
  return out;
}

/** Lê a aba BANCO DE DADOS do .xlsx (blob zip) e devolve linhas no formato de COLUNAS_MOB_BASE. */
function mobLerVagasMestre_(zipBlob) {
  const celulas = mobAbrirAba_(zipBlob, MOB_VAGAS_ABA);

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
  const setores = [MOB_ITENS[item].setor].concat(MOB_ITENS[item].tambem || []);
  return eu.destrava || setores.some(function (s) { return eu.setores.indexOf(s) > -1; });
}

/* O Google guarda leituras e gravações da planilha em memória. Sem descarregar ao pegar e ao
   soltar a trava, duas execuções juntas não se enxergam e o mesmo card nasce duas vezes. */
function mobComTrava_(fn) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    SpreadsheetApp.flush();
    const r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally { trava.releaseLock(); }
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
  } else if (aba.getLastColumn() < colunas.length) {
    // Aba de versão anterior: acrescenta no fim o cabeçalho das colunas novas.
    const de = aba.getLastColumn() + 1;
    aba.getRange(1, de, 1, colunas.length - de + 1).setValues([colunas.slice(de - 1)])
       .setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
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
