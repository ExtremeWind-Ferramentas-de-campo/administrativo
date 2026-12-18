/* ============================================================================
   SINCRONIA COM A REUNIÃO DIÁRIA DO APP (nov/2026)

   A operação monta as equipes na Reunião Diária do app mobile
   (extreme-wind-repair.github.io/extreme-wind-app-mobile). O RDO e o Gantt de
   campo, porém, leem os projetos DESTE portal (aba PROJ_CARDS), que vão para a
   aba SUPERVISORES do Banco de inputs — é de lá que o RDO preenche matrícula e
   nome dos técnicos da equipe. Antes, uma troca feita na Reunião Diária só
   chegava ao RDO se alguém repetisse a troca à mão no portal.

   Agora, a cada 10 minutos:
     1. lê a Reunião Diária (só leitura — o app não é alterado);
     2. casa cada parque da Reunião Diária com um projeto ATIVO do portal pelo
        nome ("UDV · Equipe 1" = "UDV 1", "VSM1" = "VSM 1",
        "Terra Santa/RN" = "TERRA SANTA 1");
     3. EQUIPE: converte os nomes da Reunião Diária em matrícula pela
        MINI MASTER e, se a equipe mudou, grava uma troca de equipe no projeto
        a partir de hoje (ou do início, se o projeto ainda não começou). O
        histórico anterior fica intacto;
     4. PREVISÃO DE TÉRMINO: o campo "Data" dos parques do Bloco 1 (ativos)
        vira o fimPrevisto do projeto;
     5. roda a sincronia da aba SUPERVISORES (InputsSync.gs) — o RDO já pega a
        equipe nova — e sobe a revisão dos projetos, o que faz o Gantt de campo
        e Projetos em Andamento recarregarem sozinhos.

   SÓ APLICA O QUE MUDOU NA REUNIÃO DIÁRIA
   Guarda um retrato do que a Reunião Diária dizia na última passada. Se o
   parque não mudou lá, o projeto não é tocado — então um ajuste feito à mão no
   portal continua valendo até a Reunião Diária mudar de novo aquele parque.

   FINALIZAR (18/12/2026)
     Parque FINALIZADO na Reunião Diária (registro final em RD_Finalizados, até
     45 dias) conclui o projeto ativo do mesmo nome: data de finalização = data
     do registro, status concluído. Sai de Projetos em Andamento, o RDO para de
     esperar e o projeto entra na avaliação. Periódica não conclui nada.

   O QUE NÃO FAZ
   - Parque da Reunião Diária sem projeto ativo correspondente aparece na aba
     SYNC_REUNIAO como "sem projeto no portal".
   - Não mexe em cliente, supervisor, tipo de reparo nem turbinas.
   - Técnico que não foi achado na MINI MASTER (nome incompleto ou que bate com
     mais de uma pessoa) entra no projeto só com o nome, sem matrícula, e fica
     listado na aba SYNC_REUNIAO para corrigir na Reunião Diária ou na
     MINI MASTER.

   INSTALAR
     1. Cole este arquivo (Arquivo > + > Script > SyncReuniaoDiaria).
     2. Rode simularSyncReuniaoDiaria() — não grava nada, só preenche a aba
        SYNC_REUNIAO com o que seria feito.
     3. Conferido, rode instalarSyncReuniaoDiaria() (gatilho de 10 minutos e
        primeira passada).

   Propriedade opcional: RD_API_URL (endereço /exec da Reunião Diária).
   Usa: lerProjetos_, bumparMetaProjetos_, equipeVigenteDoProjeto_,
   sincronizarInputs_, lerMiniMasterCadastro_, chaveTexto_, prop_, registrar_.
   ============================================================================ */

const RD_API_PADRAO = 'https://script.google.com/macros/s/AKfycbwIsF277Wg6QTnUDVU019h5QDzowR3ShJEdBVeNixVmWM8b_Wp-chTO0dNrcV3FVmY/exec';
const ABA_SYNC_RD = 'SYNC_REUNIAO';
const CHAVE_RETRATO_RD = 'retratoReuniaoDiaria';
const AUTOR_SYNC_RD = 'Reunião Diária (automático)';
const CHAVE_BLOCO_ANT_RD = 'rdBlocoAnterior';   // 02/12/2026: bloco de cada ParkID na passada anterior
const CHAVE_CRIADOS_RD = 'rdCardsCriados';      // ParkID -> codigo do projeto criado (nunca cria 2x)

/* 02/12/2026 (Robson): proximo numero PRJ-NNN-AAAA (o maior entre MAT_META.nextSeq e os codigos ja usados no ano + 1). */
function proximaSeqProjeto_(aba) {
  let seq = 1; try { seq = metaProjetos_().nextSeq || 1; } catch (e) { }
  const ano = String(new Date().getFullYear());
  aba.getRange(1, 2, Math.max(1, aba.getLastRow()), 1).getValues().forEach(function (r) {
    const m = String(r[0] || '').match(/^PRJ-(\d+)-(\d{4})$/);
    if (m && m[2] === ano && Number(m[1]) >= seq) seq = Number(m[1]) + 1;
  });
  return seq;
}

/* 02/12/2026 (Robson): cria o card do projeto em Projetos em Andamento (aba PROJ_CARDS) quando o parque
   avanca do Bloco 2/3 para o Bloco 1 da Reuniao Diaria e nao ha projeto ativo com o mesmo nome.
   Turbinas ficam vazias (supervisor completa). Tecnico sem matricula fica com matricula vazia e aparece na SYNC_REUNIAO. */
function criarProjetoDoBloco1_(p, pessoas, hoje, aba, ctx) {
  let nome = p.nome.replace(/\s*[-–·]\s*(?:EQ(?:UIPE)?\.?)\s*(\d+)\s*$/i, ' $1').replace(/\s+/g, ' ').trim().toUpperCase();
  if (chaveParqueRd_(nome) !== p.chave) nome = p.nome;           // garante que a proxima passada case o card com o parque
  const tec = p.tecnicos.map(function (t) {
    const a = acharPessoaRd_(pessoas, t.nome, {});
    return { nome: a ? a.nome : t.nome, matricula: a ? String(a.matricula) : '', nivel: t.nivel || '' };
  });
  const sup = p.supervisor ? acharPessoaRd_(pessoas, p.supervisor, {}) : null;
  const iso = new Date().toISOString();
  const seq = ctx.seq++;
  const pr = {
    id: 'prj_' + Utilities.getUuid().replace(/-/g, '').slice(0, 14),
    codigo: 'PRJ-' + ('000' + seq).slice(-3) + '-' + new Date().getFullYear(),
    criadoPor: AUTOR_SYNC_RD, criadoEm: iso,
    parque: nome, cliente: String(p.fabricante || '').toUpperCase(), tipoReparo: p.tipo || '',
    inicio: hoje, status: 'andamento',
    fimPrevisto: (p.fimPrevisto && p.fimPrevisto >= hoje) ? p.fimPrevisto : '',
    supervisor: { nome: sup ? sup.nome : (p.supervisor || ''), matricula: sup ? String(sup.matricula) : '' },
    semTurbina: false, turbinas: [], bladesSoltas: [],
    tecnicos: tec, equipes: [{ desde: hoje, tecnicos: tec }],
    atualizadoPor: AUTOR_SYNC_RD, atualizadoEm: iso,
    origemReuniao: p.id
  };
  aba.appendRow([pr.id, pr.codigo, 'andamento', 1, JSON.stringify(pr), new Date(), AUTOR_SYNC_RD]);
  ctx.criadosRd[p.id] = pr.codigo; ctx.criou = true;
  try { registrar_('reuniao-diaria', 'SYNC_RD_CRIA', 'OK', nome + ' ' + pr.codigo); } catch (e) { }
  return nome + ' (' + pr.codigo + ')';
}


/* ---------------------------------------------------------------------------
   PONTOS DE ENTRADA
   --------------------------------------------------------------------------- */

function simularSyncReuniaoDiaria() {
  const r = sincronizarReuniaoDiaria_({ simular: true });
  avisar_('SIMULAÇÃO (nada foi gravado)\n\n' + resumoSyncRd_(r) +
          '\n\nDetalhes na aba ' + ABA_SYNC_RD + '.');
}

function instalarSyncReuniaoDiaria() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sincronizarReuniaoDiaria') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sincronizarReuniaoDiaria').timeBased().everyMinutes(10).create();
  // Cópia oculta dos projetos como estavam antes da primeira passada.
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheetByName(ABA_PROJ_CARDS).copyTo(ss)
    .setName('PROJ_CARDS_ANTES_SYNC_RD_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmm'))
    .hideSheet();
  const r = sincronizarReuniaoDiaria_({ simular: false });
  avisar_('Sincronia com a Reunião Diária instalada (a cada 10 minutos).\n\n' +
          'Primeira passada:\n' + resumoSyncRd_(r) + '\n\nDetalhes na aba ' + ABA_SYNC_RD + '.');
}

/** Gatilho de 10 minutos. */
function sincronizarReuniaoDiaria() {
  try {
    sincronizarReuniaoDiaria_({ simular: false });
  } catch (e) {
    registrar_('', 'SYNC_RD', 'FALHA', String(e.message));
  }
}

function resumoSyncRd_(r) {
  return r.casados + ' parques casados com projetos do portal\n' +
         r.alterados.length + ' projetos atualizados' +
         (r.alterados.length ? ': ' + r.alterados.join(', ') : '') + '\n' +
         r.semProjeto.length + ' parques sem projeto no portal\n' +
         r.semMatricula + ' técnicos sem matrícula achada';
}


/* ---------------------------------------------------------------------------
   NÚCLEO
   --------------------------------------------------------------------------- */

function sincronizarReuniaoDiaria_(opcoes) {
  const rd = lerReuniaoDiaria_();
  const pessoas = indicePessoasMiniMaster_();
  const hoje = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const res = { casados: 0, alterados: [], semProjeto: [], semMatricula: 0 };
  const relatorio = [];

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) return res;     // portal gravando: a próxima passada pega
  try {
    const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_PROJ_CARDS);
    const dados = aba.getDataRange().getValues();
    const projetos = [];                        // ativos, com a linha da aba
    for (let l = 1; l < dados.length; l++) {
      if (!dados[l][0]) continue;
      let pr; try { pr = JSON.parse(dados[l][4]); } catch (e) { continue; }
      if (pr.fim || String(pr.status).toLowerCase() === 'concluido') continue;
      projetos.push({ linha: l + 1, rev: Number(dados[l][3]) || 0, pr: pr, chave: chaveParqueRd_(pr.parque) });
    }

    // Casamento parque da Reunião Diária -> projeto. Nome repetido de um dos
    // lados = ambíguo: não casa, para não gravar a equipe no projeto errado.
    const porChave = {};
    projetos.forEach(function (x) { (porChave[x.chave] = porChave[x.chave] || []).push(x); });
    const usoChave = {};
    rd.parques.forEach(function (p) { usoChave[p.chave] = (usoChave[p.chave] || 0) + 1; });

    const retrato = lerRetratoRd_();
    const novoRetrato = {};

    const paraGantt = [];   // retrato de TODOS os parques da Reunião Diária
    const casadosRd = {};   // 04/12/2026: projetos casados nesta passada (equipeFonte)

    /* 02/12/2026 (Robson): projeto que AVANCA do Bloco 2/3 para o Bloco 1 ganha card em Projetos em Andamento. */
    const props = PropertiesService.getScriptProperties();
    let blocoAnt = {}, criadosRd = {};
    try { blocoAnt = JSON.parse(props.getProperty(CHAVE_BLOCO_ANT_RD) || '{}'); } catch (e0) { }
    try { criadosRd = JSON.parse(props.getProperty(CHAVE_CRIADOS_RD) || '{}'); } catch (e1) { }
    const primeiraPassada = !props.getProperty(CHAVE_BLOCO_ANT_RD);
    const ctxCria = { seq: proximaSeqProjeto_(aba), criou: false, criadosRd: criadosRd };
    const blocoAgora = {};

    rd.parques.forEach(function (p) {
      const alvo = porChave[p.chave] || [];
      blocoAgora[p.id] = p.bloco;
      if (alvo.length !== 1 || usoChave[p.chave] !== 1) {
        const motivo = !alvo.length ? 'sem projeto ativo no portal' : 'nome ambíguo (mais de um projeto/parque)';
        res.semProjeto.push(p.nome);
        relatorio.push([p.nome, p.bloco, '', motivo, p.tecnicosTexto.join(' ; '), '']);
        paraGantt.push(parqueParaGantt_(p, '', p.tecnicos.map(function (t) {
          const a = acharPessoaRd_(pessoas, t.nome, {});
          return { nome: a ? a.nome : t.nome, matricula: a ? a.matricula : '', nivel: t.nivel || '' };
        })));
        const avancou = p.bloco === 'b1' && /^b[23]$/.test(String(blocoAnt[p.id] || '')) && !primeiraPassada;
        if (!alvo.length && usoChave[p.chave] === 1 && avancou && !criadosRd[p.id]) {
          if (opcoes.simular) relatorio[relatorio.length - 1][3] = 'CRIARIA card em Projetos em Andamento';
          else {
            try {
              const cri = criarProjetoDoBloco1_(p, pessoas, hoje, aba, ctxCria);
              res.alterados.push(cri);
              relatorio[relatorio.length - 1][3] = 'CRIADO em Projetos em Andamento: ' + cri;
            } catch (eC) { relatorio[relatorio.length - 1][3] = 'ERRO ao criar card: ' + eC.message; }
          }
        }
        return;
      }
      res.casados++;
      const x = alvo[0], pr = x.pr;
      casadosRd[pr.id] = true;

      // Equipe da Reunião Diária -> técnicos com matrícula
      const atual = equipeVigenteDoProjeto_(pr) || [];
      const matsAtuais = {};
      atual.forEach(function (t) { if (t.matricula) matsAtuais[String(t.matricula)] = t; });
      const pend = [];
      const equipeRd = p.tecnicos.map(function (t) {
        const achado = acharPessoaRd_(pessoas, t.nome, matsAtuais);
        if (!achado) { pend.push(t.bruto); res.semMatricula++; }
        else if (achado.aprox) pend.push('"' + t.bruto + '" = ' + achado.nome + ' (' + achado.matricula + ')? nome aproximado');
        const antes = achado ? matsAtuais[achado.matricula] : null;
        return {
          nome: achado ? achado.nome : t.nome,
          matricula: achado ? achado.matricula : '',
          nivel: t.nivel || (antes && antes.nivel) || ''
        };
      });

      paraGantt.push(parqueParaGantt_(p, pr.id, equipeRd));
      const assinaturaEq = chaveEquipeRd_(equipeRd);
      const fimRd = p.bloco === 'b1' ? p.fimPrevisto : '';
      const ant = retrato[pr.id] || null;
      novoRetrato[pr.id] = { eq: assinaturaEq, fim: fimRd };

      const mudancas = [];
      // Só aplica o que mudou NA REUNIÃO DIÁRIA desde a última passada.
      const rdMudouEq = !ant || ant.eq !== assinaturaEq;
      const rdMudouFim = !ant || ant.fim !== fimRd;

      /* 04/12/2026 (Robson): a Reunião Diária é o LUGAR ÚNICO da equipe. Antes só se
         aplicava o que mudou na Reunião; uma edição feita no portal ou na aba
         SUPERVISORES ficava valendo e as duas pontas divergiam. Agora a equipe do
         projeto volta a ser a da Reunião também nesse caso, desde que todos os
         técnicos tenham sido achados com matrícula certa (sem nome aproximado). */
      const equipeLimpa = !pend.length;
      if (equipeRd.length && assinaturaEq !== chaveEquipeRd_(atual) && (rdMudouEq || equipeLimpa)) {
        if (!opcoes.simular) trocarEquipeRd_(pr, equipeRd, hoje);
        mudancas.push(rdMudouEq ? 'equipe' : 'equipe (volta a ser a da Reunião Diária)');
      }
      // Marca o projeto: o portal mostra a equipe só para leitura e aponta a Reunião.
      if (pr.equipeFonte !== 'reuniao' || pr.equipeFonteParque !== p.nome) {
        if (!opcoes.simular) { pr.equipeFonte = 'reuniao'; pr.equipeFonteParque = p.nome; }
        mudancas.push('vínculo com a Reunião Diária');
      }
      if (rdMudouFim && fimRd && fimRd !== pr.fimPrevisto && (!pr.inicio || fimRd >= pr.inicio)) {
        if (!opcoes.simular) pr.fimPrevisto = fimRd;
        mudancas.push('previsão ' + fimRd);
      }

      /* 02/12/2026 (Robson): card criado ANTES (a mao) e o projeto acabou de entrar no Bloco 1: inicio = dia real de entrada,
         equipe vale desde hoje e tipo de reparo vem da Reuniao Diaria se o card estiver sem. */
      const entrouB1 = p.bloco === 'b1' && /^b[23]$/.test(String(blocoAnt[p.id] || '')) && !primeiraPassada;
      if (entrouB1) {
        if (pr.inicio !== hoje) { if (!opcoes.simular) pr.inicio = hoje; mudancas.push('inicio ' + hoje + ' (entrou no Bloco 1)'); }
        if (!pr.tipoReparo && p.tipo) { if (!opcoes.simular) pr.tipoReparo = p.tipo; mudancas.push('tipo ' + p.tipo); }
        if (!opcoes.simular && Array.isArray(pr.equipes) && pr.equipes.length === 1 && String(pr.equipes[0].desde || '') < hoje) pr.equipes[0].desde = hoje;
        if (!opcoes.simular && pr.fimPrevisto && pr.fimPrevisto < hoje) pr.fimPrevisto = '';
      }
      relatorio.push([p.nome, p.bloco, pr.parque,
                      mudancas.length ? 'ATUALIZA: ' + mudancas.join(', ') : 'igual',
                      equipeRd.map(function (t) { return t.matricula ? t.nome + ' (' + t.matricula + ')' : t.nome + ' (SEM MATRÍCULA)'; }).join(' ; '),
                      pend.join(' ; ')]);
      if (!mudancas.length) return;

      res.alterados.push(pr.parque);
      if (opcoes.simular) return;
      pr.atualizadoPor = AUTOR_SYNC_RD;
      pr.atualizadoEm = new Date().toISOString();
      const novaRev = x.rev + 1;
      aba.getRange(x.linha, 1, 1, COLUNAS_PROJ.length).setValues([[
        pr.id, pr.codigo || '', pr.status || 'andamento', novaRev,
        JSON.stringify(pr), new Date(), AUTOR_SYNC_RD
      ]]);
      registrar_('reuniao-diaria', 'SYNC_RD', 'OK', pr.parque + ': ' + mudancas.join(', '));
    });

    /* 18/12/2026: parque FINALIZADO na Reunião Diária conclui o projeto do portal.
       Antes, finalizar só gravava em RD_Finalizados: o projeto seguia em Projetos em
       Andamento e o Status RDO continuava esperando RDO. */
    const finalizados = finalizadosParaConcluirRd_(rd, hoje);

    /* 04/12/2026: projeto que deixou de casar com a Reunião Diária (parque saiu da
       Reunião ou o nome ficou ambíguo) perde a marca e volta a ser editável no portal. */
    projetos.forEach(function (x) {
      const pr = x.pr;
      if (casadosRd[pr.id]) return;
      const fin = registroFinalDoProjetoRd_(pr, projetos, finalizados);
      if (!fin && pr.equipeFonte !== 'reuniao') return;
      const acao = fin ? 'CONCLUI: finalizado na Reunião Diária em ' + fin.fim + ' (' + fin.id + ')'
                       : 'DESVINCULA: equipe volta a ser editável no portal';
      relatorio.push([pr.equipeFonteParque || (fin ? fin.parque : ''), '', pr.parque, acao, '', '']);
      res.alterados.push(pr.parque);
      if (opcoes.simular) return;
      delete pr.equipeFonte;
      delete pr.equipeFonteParque;
      if (fin) {
        pr.fim = fin.fim;
        pr.status = 'concluido';
        pr.finalizadoNaReuniao = fin.id;
      }
      pr.atualizadoPor = AUTOR_SYNC_RD;
      pr.atualizadoEm = new Date().toISOString();
      aba.getRange(x.linha, 1, 1, COLUNAS_PROJ.length).setValues([[
        pr.id, pr.codigo || '', pr.status || 'andamento', x.rev + 1,
        JSON.stringify(pr), new Date(), AUTOR_SYNC_RD
      ]]);
      registrar_('reuniao-diaria', 'SYNC_RD', 'OK', pr.parque + (fin ? ': concluído (finalizado na Reunião Diária em ' + fin.fim + ')' : ': desvinculado da Reunião Diária'));
    });

    if (!opcoes.simular) {
      // Retrato novo só depois de gravar: se algo falhar no meio, a próxima
      // passada ainda enxerga a mudança e tenta de novo.
      PropertiesService.getScriptProperties().setProperty(CHAVE_RETRATO_RD, JSON.stringify(novoRetrato));
      props.setProperty(CHAVE_BLOCO_ANT_RD, JSON.stringify(blocoAgora));
      props.setProperty(CHAVE_CRIADOS_RD, JSON.stringify(ctxCria.criadosRd));
      if (ctxCria.criou) bumparMetaProjetos_(ctxCria.seq);
      const ganttMudou = gravarRetratoGantt_(paraGantt);
      if (ganttMudou || res.alterados.length) {
        try { CacheService.getScriptCache().remove(CACHE_GANTT_PUB); } catch (e) { /* expira sozinho */ }
      }
      if (ganttMudou && !res.alterados.length) bumparMetaProjetos_();   // só o Gantt precisa recarregar
      if (res.alterados.length) {
        bumparMetaProjetos_();                    // portal e Gantt recarregam
        sincronizarInputsSeguro_('reuniao-diaria'); // aba SUPERVISORES -> RDO
      }
    }
  } finally {
    trava.releaseLock();
  }

  escreverRelatorioRd_(relatorio, opcoes.simular);
  return res;
}

/* 18/12/2026: registros FINAIS de RD_Finalizados (não as periódicas) dos últimos
   45 dias cujo parque não está mais ativo na Reunião Diária. Lidos pela mesma
   função da avaliação (Avaliacao.gs), com o mesmo casamento de nomes. */
const DIAS_FINALIZADO_RD = 45;
function finalizadosParaConcluirRd_(rd, hoje) {
  let regs = [];
  try { regs = projetosFinalizadosRd_(); } catch (e) { return []; }
  const desde = Utilities.formatDate(new Date(Date.now() - DIAS_FINALIZADO_RD * 864e5), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const ativos = {};
  rd.parques.forEach(function (p) { ativos[chaveParqueAval_(p.nome)] = true; });
  return regs.filter(function (r) {
    return !/peri/i.test(String(r.avaliacao || '')) && r.fim && r.fim >= desde && r.fim <= hoje;
  }).map(function (r) {
    return { id: r.id, parque: r.parque, fim: r.fim, chave: chaveParqueAval_(r.parque) };
  }).filter(function (r) { return r.chave && !ativos[r.chave]; });
}

/* Registro final da Reunião Diária que conclui este projeto: mesmo parque, fim
   depois do início do projeto. Dois projetos ativos com o mesmo nome = ambíguo,
   não conclui nenhum (fica para fazer à mão). */
function registroFinalDoProjetoRd_(pr, projetos, finalizados) {
  const k = chaveParqueAval_(pr.parque);
  if (!k || !finalizados.length) return null;
  const mesmos = projetos.filter(function (x) { return chaveParqueAval_(x.pr.parque) === k; });
  if (mesmos.length !== 1) return null;
  const inicio = dataISO_(pr.inicio);
  const cands = finalizados.filter(function (r) { return r.chave === k && (!inicio || r.fim >= inicio); });
  cands.sort(function (a, b) { return String(b.fim).localeCompare(String(a.fim)); });
  return cands[0] || null;
}

/* Troca de equipe no formato do portal: formação nova "desde" hoje (ou desde o
   início, se o projeto ainda não começou). Formações marcadas para a mesma
   data ou depois são substituídas — a Reunião Diária é a equipe de agora. */
function trocarEquipeRd_(pr, equipe, hoje) {
  const desde = pr.inicio && pr.inicio > hoje ? pr.inicio : hoje;
  let eqs = Array.isArray(pr.equipes) ? pr.equipes.filter(function (e) { return e && e.desde; }) : [];
  if (!eqs.length && Array.isArray(pr.tecnicos) && pr.tecnicos.length) {
    eqs = [{ desde: pr.inicio || hoje, tecnicos: pr.tecnicos }];
  }
  eqs = eqs.filter(function (e) { return String(e.desde) < desde; });
  eqs.push({ desde: desde, tecnicos: equipe });
  eqs.sort(function (a, b) { return String(a.desde).localeCompare(String(b.desde)); });
  pr.equipes = eqs;
  pr.tecnicos = equipeVigenteDoProjeto_(pr);
}

/* Mesma equipe = mesmas pessoas, em qualquer ordem. */
function chaveEquipeRd_(lista) {
  return (lista || []).map(function (t) {
    return t.matricula ? 'm' + soNumero_(t.matricula) : 'n' + chaveTexto_(t.nome);
  }).sort().join(',');
}

/* ---------------------------------------------------------------------------
   RETRATO PARA O GANTT DE CAMPO
   Todos os parques da Reunião Diária — inclusive Mobilização e Aprovação de
   Documentações, que ainda não têm projeto no portal — com etapa, datas e
   técnicos. Fica na aba oculta RD_GANTT (célula A1, JSON) e vai junto na
   resposta de projetosCarregar. Mudou: sobe a revisão e o Gantt recarrega.

   Datas, como a Reunião Diária usa:
     Bloco 1 (Ativos) e 2 (Mobilização): Data = previsão de término;
       na Mobilização, o início é a data de integração no cliente;
     Bloco 3 (Aprovação de Documentações): Data = data prevista de INÍCIO.
   --------------------------------------------------------------------------- */
const ABA_RD_GANTT = 'RD_GANTT';
const ETAPA_RD = { b1: 'ativo', b2: 'mobilizacao', b3: 'documentacao' };

function parqueParaGantt_(p, projetoId, tecnicos) {
  const etapa = ETAPA_RD[p.bloco] || 'outro';
  return {
    rdId: p.id, projetoId: projetoId || '', nome: p.nome, etapa: etapa, status: p.status,
    fabricante: p.fabricante, cliente: p.cliente, supervisor: p.supervisor, ordem: p.ordem,
    inicio: etapa === 'documentacao' ? p.dataIso : (etapa === 'mobilizacao' ? p.integracaoIso : ''),
    fimPrevisto: etapa === 'documentacao' ? '' : p.dataIso,
    condicao: p.condicao,
    tecnicos: tecnicos || []
  };
}

/** Grava o retrato; devolve true se mudou desde a última passada. */
function gravarRetratoGantt_(lista) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(ABA_RD_GANTT);
  if (!aba) { aba = ss.insertSheet(ABA_RD_GANTT); aba.hideSheet(); }
  const json = JSON.stringify(lista);
  const antes = String(aba.getRange(1, 1).getValue() || '');
  if (antes === json) return false;
  aba.getRange(1, 1).setValue(json);
  aba.getRange(2, 1).setValue(new Date());
  return true;
}

/** Usado por acaoProjetosCarregar_ (SupervisaoCampo.gs). */
function lerRetratoGantt_() {
  try {
    const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_RD_GANTT);
    if (!aba) return null;
    return JSON.parse(String(aba.getRange(1, 1).getValue() || 'null'));
  } catch (e) { return null; }
}

/* ---------------------------------------------------------------------------
   GANTT NO APP (Controle de Equipes) — leitura pública por GET ?acao=gantt
   O app mobile tem login próprio, diferente do portal, então não tem token
   para projetosCarregar. Este endpoint devolve só o necessário para desenhar
   o Gantt: parque, fabricante, etapa, datas e equipe (nome, matrícula, nível)
   — o mesmo tipo de dado que a API da Reunião Diária já entrega aberta.
   Nada de CPF, telefone, email ou dado de login. Cache de 5 minutos.
   --------------------------------------------------------------------------- */
const CACHE_GANTT_PUB = 'gantt_publico_v1';

function ganttPublico_() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(CACHE_GANTT_PUB);
  if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* relê */ } }

  const hoje = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const limpaTec = function (t) { return { nome: String(t.nome || ''), matricula: String(t.matricula || ''), nivel: String(t.nivel || '') }; };
  const limpaEqs = function (pr) {
    const eqs = Array.isArray(pr.equipes) && pr.equipes.length ? pr.equipes
              : [{ desde: pr.inicio || hoje, tecnicos: pr.tecnicos || [] }];
    return eqs.filter(function (e) { return e && e.desde; }).map(function (e) {
      return { desde: String(e.desde), tecnicos: (e.tecnicos || []).map(limpaTec) };
    });
  };
  const maisMeses = function (iso, n) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return '';
    return Utilities.formatDate(new Date(+m[1], +m[2] - 1 + n, +m[3]), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  };

  const projetos = lerProjetos_().filter(function (p) {
    return !p.fim && String(p.status).toLowerCase() !== 'concluido';
  });
  const porId = {};
  projetos.forEach(function (p) { porId[String(p.id)] = p; });
  const usados = {};
  const linhas = [];

  (lerRetratoGantt_() || []).forEach(function (r) {
    const pr = r.projetoId ? porId[String(r.projetoId)] : null;
    if (pr) {
      usados[String(pr.id)] = true;
      linhas.push({
        id: String(pr.id), parque: pr.parque, fabricante: r.fabricante || pr.cliente || '',
        cliente: r.cliente || '', supervisor: r.supervisor || (pr.supervisor && pr.supervisor.nome) || '',
        etapa: r.etapa, inicio: pr.inicio || '', fimPrevisto: pr.fimPrevisto || '', equipes: limpaEqs(pr)
      });
      return;
    }
    const ini = r.inicio || '';
    linhas.push({
      id: 'rd:' + r.rdId, parque: r.nome, fabricante: r.fabricante || '', cliente: r.cliente || '',
      supervisor: r.supervisor || '', etapa: r.etapa, inicio: ini,
      fimPrevisto: r.fimPrevisto || (ini ? maisMeses(ini, 2) : ''), estimado: !r.fimPrevisto,
      equipes: (r.tecnicos || []).length ? [{ desde: ini || hoje, tecnicos: r.tecnicos.map(limpaTec) }] : []
    });
  });
  // Projeto ativo do portal que não está na Reunião Diária também aparece.
  projetos.forEach(function (pr) {
    if (usados[String(pr.id)]) return;
    linhas.push({
      id: String(pr.id), parque: pr.parque, fabricante: pr.cliente || '', cliente: '',
      supervisor: (pr.supervisor && pr.supervisor.nome) || '', etapa: '',
      inicio: pr.inicio || '', fimPrevisto: pr.fimPrevisto || '', equipes: limpaEqs(pr)
    });
  });

  const resp = { ok: true, gerado: new Date().toISOString(), linhas: linhas };
  try { cache.put(CACHE_GANTT_PUB, JSON.stringify(resp), 300); } catch (e) { /* grande demais: segue sem */ }
  return resp;
}

function lerRetratoRd_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(CHAVE_RETRATO_RD) || '{}'); }
  catch (e) { return {}; }
}


/* ---------------------------------------------------------------------------
   LEITURA DA REUNIÃO DIÁRIA
   --------------------------------------------------------------------------- */

function lerReuniaoDiaria_() {
  const url = prop_('RD_API_URL', RD_API_PADRAO);
  const resp = UrlFetchApp.fetch(url + (url.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now(),
                                 { muteHttpExceptions: true, followRedirects: true });
  if (resp.getResponseCode() !== 200) throw new Error('Reunião Diária respondeu HTTP ' + resp.getResponseCode());
  const d = JSON.parse(resp.getContentText());
  if (!Array.isArray(d.parques) || !Array.isArray(d.equipe)) throw new Error('Reunião Diária sem parques/equipe na resposta.');

  const eqPorParque = {};
  d.equipe.forEach(function (e) { (eqPorParque[e.ParkID] = eqPorParque[e.ParkID] || []).push(e); });

  const parques = d.parques.filter(function (p) {
    return p && !p.Placeholder && String(p.NomeParque || '').trim();
  }).map(function (p) {
    const linhas = (eqPorParque[p.ParkID] || []).sort(function (a, b) { return (a.Ordem || 0) - (b.Ordem || 0); });
    const tecnicos = [];
    linhas.forEach(function (e) {
      const bruto = String(e.Val1 || '').trim();
      if (!bruto) return;
      tecnicos.push({ bruto: bruto, nome: nomeTecnicoRd_(bruto), nivel: nivelRd_(bruto + ' ' + (e.Val2 || '')) });
    });
    return {
      id: p.ParkID, nome: String(p.NomeParque).trim(), bloco: String(p.Bloco || ''),
      status: String(p.Status || ''), fabricante: String(p.Fabricante || '').trim(),
      cliente: String(p.Cliente || '').trim(), supervisor: String(p.Supervisor || '').trim(),
      dataIso: dataRdIso_(p.Data), integracaoIso: dataRdIso_(p.DataIntegracaoCliente),
      condicao: String(p.Condicao || '').trim(), ordem: Number(p.Ordem) || 0,
      chave: chaveParqueRd_(p.NomeParque), fimPrevisto: dataRdIso_(p.Data),
      tecnicos: tecnicos.filter(function (t) { return t.nome; }),
      tecnicosTexto: tecnicos.map(function (t) { return t.bruto; }),
      tipo: String(p.Tipo || '').trim()   // 02/12/2026: para o card criado automaticamente
    };
  });
  return { parques: parques };
}

/* Nome do parque comparável entre os dois sistemas:
   "Santana do Livramento/RS · Equipe 1" -> "SANTANA DO LIVRAMENTO 1"
   "VSM1" -> "VSM 1"   "Terra Santa/RN" -> "TERRA SANTA 1"   "DOLORES 3 -México" -> "DOLORES 3" */
function chaveParqueRd_(nome) {
  let s = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  s = s.replace(/\(.*?\)/g, ' ')
       .replace(/\/[A-Z]{2}\b/g, ' ')            // "/RN", "/RS"
       .replace(/\bEQUIPE\s*(\d+)/g, ' $1')
       .replace(/\bEQ\b\.?\s*(\d+)/g, ' $1')    // 02/12/2026: Reuniao Diaria passou a usar "PARQUE - EQ. 1"
       .replace(/\bMEXICO\b/g, ' ')
       .replace(/([A-Z])(\d)/g, '$1 $2')
       .replace(/[^A-Z0-9]+/g, ' ')
       .replace(/\s+/g, ' ').trim();
  if (!/\d$/.test(s)) s += ' 1';
  return s;
}

/* "JONATO DIAS FEITOZA — CE/N1" -> "JONATO DIAS FEITOZA";  "ERANDI N1" -> "ERANDI" */
function nomeTecnicoRd_(bruto) {
  let s = String(bruto).split(/\s[—–-]\s|\s[—–]|[—–]\s/)[0];
  s = s.replace(/\(.*?\)/g, ' ').replace(/\bN\s?[123]\b/gi, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

function nivelRd_(texto) {
  const m = String(texto).toUpperCase().match(/\bN\s?([123])\b/);
  return m ? 'N' + m[1] : '';
}

/* "31/12/2026", "31/01/27" -> "2026-12-31"; texto sem data -> '' */
function dataRdIso_(v) {
  const m = String(v == null ? '' : v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/);
  if (!m) return '';
  let y = +m[3]; if (y < 100) y += 2000;
  return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}


/* ---------------------------------------------------------------------------
   NOME -> MATRÍCULA (MINI MASTER)
   --------------------------------------------------------------------------- */

function indicePessoasMiniMaster_() {
  return lerMiniMasterCadastro_().map(function (p) {
    return { matricula: p.matricula, nome: p.nome, chave: chaveTexto_(p.nome).toUpperCase(),
             fora: /deslig|desqualif|indispon|inativ|demit/.test(chaveTexto_(p.resumo)) };
  });
}

/* 1º nome completo igual; 2º (com 2+ palavras) todas as palavras na mesma
   ordem ("VICENTE PAULO" = "VICENTE PAULO SOUSA DAMASCENA"). Mais de um
   candidato: vale quem já está na equipe; depois, quem não está
   desqualificado/indisponível. Continuou empatado: não chuta. */
function acharPessoaRd_(pessoas, nome, matsAtuais) {
  const alvo = chaveTexto_(nome).toUpperCase();
  if (!alvo) return null;
  let cands = pessoas.filter(function (p) { return p.chave === alvo; });
  const palavras = alvo.split(' ');
  let aprox = false;
  if (!cands.length && palavras.length >= 2) {
    aprox = true;
    cands = pessoas.filter(function (p) {
      const tk = p.chave.split(' '); let i = 0;
      for (let k = 0; k < tk.length && i < palavras.length; k++) if (tk[k] === palavras[i]) i++;
      return i === palavras.length && tk[0] === palavras[0];
    });
  }
  let escolhido = cands.length === 1 ? cands[0] : null;
  if (cands.length > 1) {
    const naEquipe = cands.filter(function (p) { return matsAtuais[p.matricula]; });
    const ativos = cands.filter(function (p) { return !p.fora; });
    escolhido = naEquipe.length === 1 ? naEquipe[0] : (ativos.length === 1 ? ativos[0] : null);
  }
  return escolhido ? { matricula: escolhido.matricula, nome: escolhido.nome, aprox: aprox } : null;
}


/* ---------------------------------------------------------------------------
   RELATÓRIO (aba SYNC_REUNIAO — reescrita a cada passada, é só leitura)
   --------------------------------------------------------------------------- */

function escreverRelatorioRd_(linhas, simulacao) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(ABA_SYNC_RD);
  if (!aba) aba = ss.insertSheet(ABA_SYNC_RD);
  aba.clearContents();
  const cab = ['parque na Reunião Diária', 'bloco', 'projeto no portal', 'situação', 'equipe (Reunião Diária)', 'conferir'];
  aba.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold').setBackground('#14181b').setFontColor('#ecede8');
  aba.setFrozenRows(1);
  if (linhas.length) aba.getRange(2, 1, linhas.length, cab.length).setValues(linhas);
  aba.getRange(1, cab.length + 2).setValue((simulacao ? 'SIMULAÇÃO em ' : 'Última passada em ') +
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm'));
}


/* 02/12/2026 (Robson, opcao B): card so nasce quando o projeto entra no Bloco 1 da Reuniao Diaria.
   Tira de Projetos em Andamento os cards criados a mao ANTES da hora (projeto ainda no Bloco 2/3).
   Nada se perde: a linha inteira vai para a aba PROJ_CARDS_ARQUIVO (com data e motivo).
   Quando o projeto entrar no Bloco 1, a sincronia cria o card novo com os dados da Reuniao Diaria. Rodar UMA vez. */
function arquivarCardsAntecipados() {
  const rd = lerReuniaoDiaria_();
  const blocoPorChave = {}, conta = {};
  rd.parques.forEach(function (p) { blocoPorChave[p.chave] = p.bloco; conta[p.chave] = (conta[p.chave] || 0) + 1; });
  const trava = LockService.getScriptLock(); trava.waitLock(30000);
  const feitos = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet(), aba = ss.getSheetByName(ABA_PROJ_CARDS);
    let arq = ss.getSheetByName('PROJ_CARDS_ARQUIVO');
    if (!arq) { arq = ss.insertSheet('PROJ_CARDS_ARQUIVO'); arq.appendRow(COLUNAS_PROJ.concat(['arquivado_em', 'motivo'])); }
    const dados = aba.getDataRange().getValues(), apagar = [];
    for (let l = 1; l < dados.length; l++) {
      if (!dados[l][0]) continue;
      let pr; try { pr = JSON.parse(dados[l][4]); } catch (e) { continue; }
      if (pr.fim || String(pr.status).toLowerCase() === 'concluido' || pr.criadoPor === AUTOR_SYNC_RD) continue;
      const ch = chaveParqueRd_(pr.parque), b = blocoPorChave[ch];
      if (!/^b[23]$/.test(String(b || '')) || conta[ch] !== 1) continue;
      arq.appendRow(dados[l].slice(0, COLUNAS_PROJ.length).concat([new Date(), 'Criado antes do projeto entrar no Bloco 1 (' + b + ' na Reuniao Diaria)']));
      apagar.push(l + 1); feitos.push(pr.parque + ' (' + (pr.codigo || '') + ', ' + b + ')');
    }
    apagar.sort(function (a, c) { return c - a; }).forEach(function (linha) { aba.deleteRow(linha); });
    if (apagar.length) bumparMetaProjetos_();
  } finally { trava.releaseLock(); }
  if (feitos.length) { try { sincronizarInputs_('reuniao-diaria'); } catch (e) { Logger.log('aba SUPERVISORES: ' + e.message); } }
  try { registrar_('reuniao-diaria', 'ARQUIVA_CARDS', 'OK', feitos.join(' ; ')); } catch (e) { }
  Logger.log('Arquivados ' + feitos.length + ': ' + feitos.join(' | '));
}
