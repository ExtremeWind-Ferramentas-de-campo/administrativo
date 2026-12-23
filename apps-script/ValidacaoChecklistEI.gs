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
 *
 * CORREÇÃO E PRAZOS (v1.31.0)
 *  Envio de segunda; Almoxarifado avalia até TERÇA 14:00; técnico corrige até
 *  QUARTA 14:00 (prazoCorrecao, gravado na 1ª reprovação). Se a 1ª reprovação
 *  sair depois de quarta 14:00, o técnico ganha 24 h a partir dela.
 *  Na Ferramenta de Campo o técnico vê as fotos recusadas e reenvia só elas
 *  (ChecklistEI.gs grava R<rodada>_<foto>.jpg e <Wnn>/reenvios.json). Aqui o
 *  envio volta como CORREÇÃO: só as fotos recusadas são avaliadas de novo,
 *  com a recusada e a nova lado a lado. Foto reenviada antes do prazo conta a
 *  tempo, mesmo que a reavaliação saia depois.
 *  Prazo vencido com reprovação e sem reenvio pendente: decisoes.json ganha
 *  prazoPerdido, a planilha mostra "REPROVADO (prazo perdido)" e técnico e
 *  líder recebem "prazo de correção encerrado".
 *
 * AVISOS NO SINO (Notificacoes.gs, módulo "checklistEI")
 *  - Almoxarifado (setor com "almox"): checklists para validar, com o prazo;
 *    vermelho depois de terça 14:00.
 *  - Técnico + Líder de HUB do parque (supervisor do card na Reunião Diária,
 *    ValidacaoRDO.gs): reprovação com o prazo de quarta 14:00; depois do prazo,
 *    prazo encerrado (fica 7 dias). Parque sem líder achado: vai para a
 *    Coordenação.
 *  - Técnico: checklist aprovado (informativo, fica 7 dias). Chave "chk-ok|", à
 *    parte das outras.
 *  Atualizados ao listar, ao avaliar e de hora em hora pelo gatilho
 *  vceAvisosHora (rode instalarGatilhoChecklistEI() uma vez no editor).
 * ============================================================================
 */

const VCE_LINK_CAMPO = 'https://extremewind-ferramentas-de-campo.github.io/Claude/Checklist%20Almoxarifado/equipamentos-individuais.html';
const VCE_LINK_PORTAL = 'modulos/solicitacao-materiais.html';
const VCE_DIAS_AVISO_PERDEU = 7;
const VCE_DIAS_AVISO_APROVADO = 7;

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
  'Precisa de foto deste item',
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
  // só as VCE_SEMANAS mais recentes pelo número (perto da virada do ano, W50+ vem antes de W01)
  const agoraW = Number(Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'w')) || 1;
  const peso = function (sem) { const n = Number(sem.slice(1)); return n > agoraW + 2 ? n - 53 : n; };
  vceSemanasNaPasta_().sort(function (a, b) { return peso(b.sem) - peso(a.sem); }).slice(0, VCE_SEMANAS).forEach(function (s) {
    const indice = vceBaixarJson_(vceSub_() + '/' + s.sem + '/indice.json') || [];
    if (!indice.length) return;
    const decisoes = vceBaixarJson_(vceSub_() + '/' + s.sem + '/decisoes.json') || {};
    const reenvios = vceBaixarJson_(vceSub_() + '/' + s.sem + '/reenvios.json') || {};
    let ultimo = '';
    const envios = indice.map(function (x) {
      if (String(x.recebidoEm) > ultimo) ultimo = String(x.recebidoEm);
      const d = decisoes[String(x.mat)];
      const vale = d && d.recebidoEm === x.recebidoEm;
      const r = reenvios[String(x.mat)];
      const corr = vale && d.status === 'REPROVADO' && r && r.recebidoEm === x.recebidoEm && r.rodada === (d.rodada || 1);
      const prazoAval = vcePrazoAvaliacao_(x.recebidoEm);
      return {
        sem: s.sem, mat: String(x.mat), tecnico: x.tecnico, parque: x.parque, data: x.data,
        recebidoEm: x.recebidoEm, qtdFotos: x.qtdFotos, equipamentoNC: x.equipamentoNC,
        checklist: x.checklist, observacoes: x.observacoes, foraDoNome: x.foraDoNome || [],
        ficouOutroParque: x.ficouOutroParque || 0, comigoOutroParque: x.comigoOutroParque || 0,
        reenvios: x.reenvios || 0, pasta: x.pasta,
        // nova | correcao (reenvio esperando reavaliação) | APROVADO | REPROVADO
        status: !vale ? 'nova' : corr ? 'correcao' : d.status, motivo: vale ? d.motivo : '',
        decididoPor: vale ? d.por : null, decididoEm: vale ? d.em : '', rodada: vale ? (d.rodada || 1) : 0,
        prazoAvaliacao: prazoAval.toISOString(),
        prazoCorrecao: vale && d.prazoCorrecao ? d.prazoCorrecao : new Date(prazoAval.getTime() + 86400000).toISOString(),
        prazoPerdido: !!(vale && d.prazoPerdido), reenvioEm: corr ? r.em : ''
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
  // ao clicar Atualizar (ou abrir a aba): marca prazos vencidos e acerta o sino; falha aqui não impede a lista
  if (p.forcar) {
    try { if (vceMarcarPrazosPerdidos_(lista).length) lista = vceMontarLista_(true); vceSincronizarAvisos_(lista); }
    catch (e) { registrar_(matricula, 'VCE_AVISOS', 'FALHA', String(e).slice(0, 200)); }
  }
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
  return vceDetalhe_(ok.matricula, p, vceMontarLista_(false));
}

/** Sem conferir sessão: só para chamadas de dentro do projeto (a ação acima e PonteChecklistApp.gs). */
function vceDetalhe_(matricula, p, lista) {
  const item = vceAchar_(lista, p.sem, p.mat);
  if (!item) return { ok: false, motivo: 'NAO_ENCONTRADO' };
  let dados = null;
  try { dados = vceBaixarJson_(item.pasta + '/dados.json'); } catch (e) { /* segue sem as respostas */ }
  let fotos = [];
  try {
    const r = JSON.parse(dbxPortal_('https://api.dropboxapi.com/2/files/list_folder',
      { path: item.pasta, recursive: false, limit: 300 }).getContentText());
    // fotos do envio; as de correção (R<rodada>_...) vêm pela decisão e pelo reenvio
    fotos = (r.entries || []).filter(function (x) { return x['.tag'] === 'file' && /\.jpe?g$/i.test(x.name) && !/^R\d+_/i.test(x.name); })
      .map(function (x) { return x.name; }).sort();
  } catch (e) {
    registrar_(matricula, 'VCE_DETALHE', 'FALHA', item.sem + ' mat ' + item.mat + ': ' + String(e).slice(0, 200));
    return { ok: false, motivo: 'DROPBOX' };
  }
  const decisoes = vceBaixarJson_(vceSub_() + '/' + item.sem + '/decisoes.json') || {};
  const d = decisoes[item.mat];
  const dec = d && d.recebidoEm === item.recebidoEm ? d : null;
  // arquivo -> { atual (foto que vale hoje), novo (reenviada esperando reavaliação) }
  const porArq = {};
  if (dec) (dec.fotos || []).forEach(function (f) { porArq[f.arquivo] = { atual: f.novo || f.arquivo }; });
  if (item.status === 'correcao') {
    const r = (vceBaixarJson_(vceSub_() + '/' + item.sem + '/reenvios.json') || {})[item.mat];
    if (r) r.fotos.forEach(function (f) { (porArq[f.arquivo] = porArq[f.arquivo] || {}).novo = f.novo; });
  }
  const c = Object.assign({}, item); delete c.pasta;
  return {
    ok: true, envio: c, respostas: (dados && dados.respostas) || {},
    fotos: fotos.map(function (n) {
      const x = porArq[n] || {};
      return { arquivo: n, titulo: vceTitulo_(n), atual: x.atual || n, novo: x.novo || '' };
    }).concat(vceSemFoto_(dados && dados.respostas).map(function (s) {
      const x = porArq[s.arquivo] || {};
      const tem = x.atual && x.atual !== s.arquivo;          // já mandou a foto pedida
      return { arquivo: s.arquivo, titulo: s.item, atual: tem ? x.atual : '', novo: x.novo || '', semFoto: true, item: s.item };
    })),
    decisao: dec
  };
}

/**
 * v1.33.0: item que "ficou no outro parque" vem sem foto. Entra na avaliação com um
 * nome de arquivo que não existe no Dropbox (00_<ITEM>.jpg): aceitar = válida;
 * pedir foto = inválida, e o técnico manda a foto pela correção normal (R1_00_...).
 */
function vceSemFoto_(respostas) {
  return Object.keys(respostas || {}).filter(function (k) { return respostas[k] && respostas[k].onde === 'ficou'; })
    .map(function (k) {
      const nome = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase().slice(0, 100);
      return { item: k, arquivo: '00_' + nome + '.jpg' };
    });
}

function vceTitulo_(arq) { return String(arq).replace(/^R\d+_/i, '').replace(/^\d+_/, '').replace(/\.jpe?g$/i, '').replace(/-/g, ' '); }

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
 * 1ª avaliação (status nova): todas as fotos. Correção (status correcao): só as
 * fotos recusadas que o técnico reenviou; as já válidas continuam válidas.
 * Todas válidas -> APROVADO. Alguma inválida -> REPROVADO com os motivos.
 */
function acaoChecklistEIDecidir_(p) {
  const ok = vcePermissao_(p);
  if (ok.erro) return ok.erro;
  return vceDecidir_(ok.matricula, vceNome_(ok.matricula), p, 'Portal Administrativo - Solicitação de Materiais > Checklists');
}

/** Sem conferir sessão: só para chamadas de dentro do projeto (a ação acima e PonteChecklistApp.gs). */
function vceDecidir_(matricula, nome, p, origem) {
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
    if (item.status !== 'nova' && item.status !== 'correcao') return { ok: false, motivo: 'JA_DECIDIDO' };
    if (item.status === 'nova' && Number(p.rodada || 0) !== 0) return { ok: false, motivo: 'JA_DECIDIDO' };
    if (item.status === 'correcao' && Number(p.rodada || 0) !== item.rodada) return { ok: false, motivo: 'JA_DECIDIDO' };

    const agoraD = new Date(), agora = agoraD.toISOString();
    const caminho = vceSub_() + '/' + item.sem + '/decisoes.json';
    const decisoes = vceBaixarJson_(caminho) || {};
    const limpa = function (f) {
      return { arquivo: String(f.arquivo), valida: f.valida === true,
               motivo: f.valida === false ? String(f.motivo).trim().slice(0, 120) : '',
               obs: String(f.obs || '').trim().slice(0, 300) };
    };
    let fotosFinais, rodada, prazoCorrecao, historico = [];

    if (item.status === 'nova') {
      fotosFinais = fotos.map(limpa);
      rodada = 1;
      // quarta 14:00; se a 1ª avaliação sair depois disso, 24 h a partir dela
      const quarta = new Date(new Date(item.prazoAvaliacao).getTime() + 86400000);
      prazoCorrecao = (agoraD > quarta ? new Date(agoraD.getTime() + 86400000) : quarta).toISOString();
    } else {
      const ant = decisoes[item.mat];
      const ree = (vceBaixarJson_(vceSub_() + '/' + item.sem + '/reenvios.json') || {})[item.mat];
      if (!ant || !ree) return { ok: false, motivo: 'NAO_ENCONTRADO' };
      const novoDe = {};
      ree.fotos.forEach(function (f) { novoDe[f.arquivo] = f.novo; });
      const porArq = {};
      fotos.forEach(function (f) { porArq[String(f.arquivo)] = f; });
      // tem de vir decisão para cada foto reenviada, e só para elas
      if (Object.keys(novoDe).some(function (a) { return !porArq[a]; })) return { ok: false, motivo: 'FALTA_FOTO' };
      if (Object.keys(porArq).some(function (a) { return !novoDe[a]; })) return { ok: false, motivo: 'DADOS' };
      fotosFinais = (ant.fotos || []).map(function (f) {
        const n = porArq[f.arquivo];
        if (!n) return f;                                   // já era válida: fica como estava
        const x = limpa(n); x.novo = novoDe[f.arquivo]; return x;
      });
      rodada = (ant.rodada || 1) + 1;
      prazoCorrecao = ant.prazoCorrecao;
      historico = (ant.historico || []).concat([{ rodada: ant.rodada || 1, status: ant.status, motivo: ant.motivo, por: ant.por, em: ant.em, fotos: ant.fotos }]);
    }

    const invalidas = fotosFinais.filter(function (f) { return f.valida === false; });
    const status = invalidas.length ? 'REPROVADO' : 'APROVADO';
    const motivo = invalidas.map(function (f) {
      const obs = String(f.obs || '').trim();
      return vceTitulo_(f.arquivo) + ': ' + String(f.motivo).trim() + (obs ? ' (' + obs + ')' : '');
    }).join('; ').slice(0, 1500) || '-';

    decisoes[item.mat] = {
      recebidoEm: item.recebidoEm, status: status, motivo: motivo, rodada: rodada,
      prazoCorrecao: prazoCorrecao,
      // reprovou de novo uma correção feita a tempo, já depois do prazo: não há mais como corrigir
      prazoPerdido: status === 'REPROVADO' && agoraD > new Date(prazoCorrecao),
      fotos: fotosFinais, historico: historico,
      por: { matricula: String(matricula), nome: nome }, em: agora,
      origem: origem
    };
    vceSubirJson_(caminho, decisoes);

    // planilha da semana refeita com o status
    let planilha = '';
    try { planilha = vceRefazerXlsx_(item.sem, decisoes); }
    catch (e) { registrar_(matricula, 'VCE_XLSX', 'FALHA', item.sem + ': ' + String(e).slice(0, 200)); }

    CacheService.getScriptCache().remove(VCE_CACHE);
    registrar_(matricula, status === 'APROVADO' ? 'VCE_APROVAR' : 'VCE_REPROVAR', 'OK', item.sem + ' mat ' + item.mat + ' rodada ' + rodada);
    try { vceSincronizarAvisos_(vceMontarLista_(true)); } catch (e) { registrar_(matricula, 'VCE_AVISOS', 'FALHA', String(e).slice(0, 200)); }
    return { ok: true, status: status, motivo: motivo, rodada: rodada, prazoCorrecao: prazoCorrecao,
             prazoPerdido: decisoes[item.mat].prazoPerdido, planilha: planilha, planilhaOk: !!planilha };
  } catch (e) {
    registrar_(matricula, 'VCE_DECIDIR', 'FALHA', String(p.sem) + ' mat ' + String(p.mat) + ': ' + String(e).slice(0, 200));
    return { ok: false, motivo: 'DROPBOX' };
  } finally {
    trava.releaseLock();
  }
}

/* ---------- prazos ---------- */

/** Terça 14:00 seguinte ao envio (Brasília, UTC-3 fixo). Igual ao eiPrazoAvaliacao do ChecklistEI.gs. */
function vcePrazoAvaliacao_(iso) {
  const t = new Date(iso).getTime() - 3 * 3600000;
  const d = new Date(t);
  let p = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 14, 0, 0);
  p += ((2 - new Date(p).getUTCDay() + 7) % 7) * 86400000;
  if (p <= t) p += 7 * 86400000;
  return new Date(p + 3 * 3600000);
}

function vceFmt_(iso) {
  const d = new Date(iso);
  const dias = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  return dias[Number(Utilities.formatDate(d, 'America/Sao_Paulo', 'u')) % 7] + ' ' + Utilities.formatDate(d, 'America/Sao_Paulo', 'dd/MM HH:mm');
}

/**
 * Reprovações que passaram de quarta 14:00 sem reenvio a tempo ganham
 * prazoPerdido (uma vez) e a planilha da semana é refeita. -> semanas alteradas.
 */
function vceMarcarPrazosPerdidos_(lista) {
  const agora = new Date(), mudou = [];
  lista.forEach(function (s) {
    const alvo = s.envios.filter(function (e) {
      return e.status === 'REPROVADO' && !e.prazoPerdido && agora > new Date(e.prazoCorrecao);
    });
    if (!alvo.length) return;
    const caminho = vceSub_() + '/' + s.sem + '/decisoes.json';
    const decisoes = vceBaixarJson_(caminho) || {};
    alvo.forEach(function (e) {
      const d = decisoes[e.mat];
      if (d && d.recebidoEm === e.recebidoEm && d.status === 'REPROVADO') { d.prazoPerdido = true; d.prazoPerdidoEm = agora.toISOString(); }
    });
    vceSubirJson_(caminho, decisoes);
    try { vceRefazerXlsx_(s.sem, decisoes); } catch (e) { registrar_('sistema', 'VCE_XLSX', 'FALHA', s.sem + ': ' + String(e).slice(0, 200)); }
    mudou.push(s.sem);
  });
  if (mudou.length) CacheService.getScriptCache().remove(VCE_CACHE);
  return mudou;
}

/* ---------- avisos no sino ---------- */

/** Matrículas do setor Almoxarifado no cadastro do portal. */
function vceMatriculasAlmox_() {
  const dados = abaUsuarios_().getDataRange().getValues();
  const cab = dados[0], iM = cab.indexOf('matricula'), iS = cab.indexOf('setor'), iSt = cab.indexOf('status');
  const out = [];
  for (let l = 1; l < dados.length; l++) {
    if (iSt > -1 && String(dados[l][iSt]).toUpperCase() !== 'ATIVO') continue;
    if (chaveTexto_(dados[l][iS]).indexOf('almox') > -1) out.push(String(dados[l][iM]).trim());
  }
  return out.filter(Boolean);
}

/** Líderes de HUB que são supervisores do parque na Reunião Diária -> [matrícula]. */
function vceLideresDoParque_(parque, mapaSup, lideres) {
  // "101 - SÃO VITOR" / "SIE - SAO VITOR - BA" -> "SÃO VITOR"
  const limpo = String(parque || '').replace(/^\s*\d+\s*-\s*/, '').replace(/^\s*(sie|ndx|nordex|ge|siemens|vestas|wobben|enercon)\s*-\s*/i, '')
    .replace(/\s*-\s*[A-Z]{2}\s*$/, '');
  let card = null;
  try { card = cardDoParqueRdo_(limpo, mapaSup) || cardDoParqueRdo_(parque, mapaSup); } catch (e) { card = null; }
  if (!card) {
    const k = chaveParqueRdValid_(limpo);
    const chaves = Object.keys(mapaSup).filter(function (c) { return k && (c.indexOf(k) === 0 || k.indexOf(c) === 0); });
    if (chaves.length) card = { sup: [].concat.apply([], chaves.map(function (c) { return mapaSup[c].sup; })) };
  }
  if (!card) return [];
  return lideres.filter(function (l) { return card.sup.some(function (s) { return mesmaPessoa_(s, l.nome); }); })
    .map(function (l) { return String(l.matricula); });
}

/**
 * Deixa o sino igual à situação atual (notifSincronizar_ do Notificacoes.gs):
 * cria, atualiza e resolve sozinho os avisos com chave "chk-ei|".
 */
function vceSincronizarAvisos_(lista) {
  const agora = new Date(), desejados = [], aprovados = [];
  const almox = vceMatriculasAlmox_();
  let mapaSup = {}, lideres = [];
  try { mapaSup = supervisoresPorParque_(); lideres = lideresDeHub_(); } catch (e) { /* sem RD: avisa a Coordenação */ }

  lista.forEach(function (s) {
    // 1) Almoxarifado: o que falta validar na semana
    const fila = s.envios.filter(function (e) { return e.status === 'nova' || e.status === 'correcao'; });
    if (fila.length && almox.length) {
      const novas = fila.filter(function (e) { return e.status === 'nova'; });
      const prazo = novas.length ? novas.map(function (e) { return e.prazoAvaliacao; }).sort()[0] : '';
      const atrasado = prazo && agora > new Date(prazo);
      const corr = fila.length - novas.length;
      desejados.push({
        chave: 'chk-ei|validar|' + s.sem, para_tipo: 'MATRICULA', para: almox.join(','),
        titulo: (atrasado ? 'Atrasado: ' : '') + fila.length + ' checklist' + (fila.length > 1 ? 's' : '') + ' de Equipamentos Individuais para validar (' + s.sem + ')',
        texto: (novas.length ? novas.length + ' novo' + (novas.length > 1 ? 's' : '') + ', avaliar até ' + vceFmt_(prazo) + (atrasado ? ' (prazo vencido)' : '') + '. ' : '')
             + (corr ? corr + ' correç' + (corr > 1 ? 'ões' : 'ão') + ' reenviada' + (corr > 1 ? 's' : '') + ' pelo técnico.' : ''),
        link: VCE_LINK_PORTAL, nivel: atrasado ? 'alerta' : 'acao'
      });
    }
    // 2) Técnico + líder: reprovação com prazo, ou prazo perdido
    s.envios.forEach(function (e) {
      // 3) Técnico: aprovado
      if (e.status === 'APROVADO' && agora - new Date(e.decididoEm) <= VCE_DIAS_AVISO_APROVADO * 86400000) {
        aprovados.push({
          chave: 'chk-ok|' + s.sem + '|' + e.mat + '|' + e.recebidoEm, para_tipo: 'MATRICULA', para: e.mat,
          titulo: 'Checklist aprovado (' + s.sem + ')',
          texto: 'O Almoxarifado aprovou o seu checklist de Equipamentos Individuais' + (e.rodada > 1 ? ', já com as fotos corrigidas' : '') + '. Não precisa fazer mais nada.',
          link: VCE_LINK_CAMPO, nivel: 'info'
        });
      }
      if (e.status !== 'REPROVADO') return;
      let para = vceLideresDoParque_(e.parque, mapaSup, lideres);
      const semLider = !para.length;
      para = [e.mat].concat(para);
      const tipo = semLider ? 'VARIOS' : 'MATRICULA';
      const dest = semLider ? 'MATRICULA:' + para.join(',') + ';SETOR:COORDENACAO' : para.join(',');
      const quem = e.tecnico + ' (mat. ' + e.mat + ', ' + e.parque + ')';
      if (e.prazoPerdido || agora > new Date(e.prazoCorrecao)) {
        if (agora - new Date(e.prazoCorrecao) > VCE_DIAS_AVISO_PERDEU * 86400000) return;
        desejados.push({
          chave: 'chk-ei|perdeu|' + s.sem + '|' + e.mat, para_tipo: tipo, para: dest,
          titulo: 'Prazo de correção encerrado: semana ' + s.sem,
          texto: 'A correção do checklist de Equipamentos Individuais (' + quem + ') não chegou até o fim do prazo. Motivo da reprovação: ' + e.motivo,
          link: VCE_LINK_CAMPO, nivel: 'alerta'
        });
      } else {
        desejados.push({
          chave: 'chk-ei|pend|' + s.sem + '|' + e.mat, para_tipo: tipo, para: dest,
          titulo: 'Checklist reprovado: corrigir até ' + vceFmt_(e.prazoCorrecao),
          texto: quem + ': o Almoxarifado recusou foto(s) do checklist de Equipamentos Individuais. ' + e.motivo
               + '. Reenvie só as fotos recusadas pelo app até ' + vceFmt_(e.prazoCorrecao) + '; depois disso o prazo de correção se encerra.'
               + (semLider ? ' (Líder de HUB do parque não encontrado na Reunião Diária.)' : ''),
          link: VCE_LINK_CAMPO, nivel: 'acao'
        });
      }
    });
  });
  notifSincronizar_('checklistEI', 'chk-ei|', desejados);
  notifSincronizar_('checklistEI', 'chk-ok|', aprovados);
  return desejados.length;
}

/** Gatilho de hora em hora: marca prazos perdidos e acerta o sino. */
function vceAvisosHora() {
  const lista = vceMontarLista_(true);
  if (vceMarcarPrazosPerdidos_(lista).length) {
    vceSincronizarAvisos_(vceMontarLista_(true));
  } else {
    vceSincronizarAvisos_(lista);
  }
}

/** Rode uma vez no editor: cria o gatilho de hora em hora (não duplica). */
function instalarGatilhoChecklistEI() {
  const ja = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'vceAvisosHora'; });
  if (!ja) ScriptApp.newTrigger('vceAvisosHora').timeBased().everyHours(1).create();
  Logger.log(ja ? 'Gatilho já existia.' : 'Gatilho criado: vceAvisosHora de hora em hora.');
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
    c.status = vale ? d.status + (d.prazoPerdido ? ' (prazo perdido)' : '') : '';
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
