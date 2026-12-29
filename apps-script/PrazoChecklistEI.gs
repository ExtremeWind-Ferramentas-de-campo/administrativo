/**
 * ============================================================================
 * ENVIO FORA DO PRAZO DO CHECKLIST DE EQUIPAMENTOS INDIVIDUAIS — v1.38.0, 29/12/2026
 * Cole como novo arquivo (nome "PrazoChecklistEI") no Apps Script "Supervisorio"
 * e acrescente no doPost do Código.gs, junto das outras ações:
 *
 *   case 'checklistPrazoPedir':   resposta = acaoChecklistPrazoPedir_(corpo);   break;
 *   case 'checklistPrazoListar':  resposta = acaoChecklistPrazoListar_(corpo);  break;
 *   case 'checklistPrazoDecidir': resposta = acaoChecklistPrazoDecidir_(corpo); break;
 *
 * O técnico que perdeu o prazo pede pela tela do checklist (Ferramenta de Campo),
 * com o motivo. O Almoxarifado recebe o aviso no sino e responde em Solicitação de
 * Materiais > Pedidos de prazo: libera até o dia e a hora que escolher, ou recusa.
 *
 * Só este arquivo grava prazos_extras.json, ao lado das pastas Wnn:
 *   { "2026-12-23|327": { sem, mat, tecnico, motivo, pedidoEm,
 *                         status '' | LIBERADO | RECUSADO, ate (ISO), resposta, por, em } }
 *   A data da chave é a quarta-feira em que o checklist abriu.
 * O ChecklistEI.gs (Apps Script do RDO) só lê esse arquivo para aceitar o envio.
 *
 * Usa: notifQuemPediu_, notifSincronizar_ (Notificacoes.gs); vcePermissao_, vceNome_,
 * vceBaixarJson_, vceSubirJson_, vceSub_, vceFmt_, vceMatriculasAlmox_ (ValidacaoChecklistEI.gs).
 * ============================================================================
 */

const PCE_DIAS_GUARDAR = 60;
const PCE_DIAS_ABERTO = 7;        // pedido sem resposta some da tela e do sino depois disso
const PCE_DIAS_MAX = 7;           // até quantos dias à frente dá para liberar
const PCE_DIAS_AVISO = 3;         // quanto tempo a resposta fica no sino do técnico
const PCE_LINK = 'modulos/solicitacao-materiais.html#prazos';

function pceArquivo_() { return vceSub_() + '/prazos_extras.json'; }

/** Mesma regra do eiJanela_ do ChecklistEI.gs: abre quarta 00:00, fecha segunda 23:59 (Brasília). */
function pceJanela_(agora) {
  const DIA = 86400000, FUSO = 3 * 3600000;
  const hoje = Math.floor((agora.getTime() - FUSO) / DIA) * DIA;
  const ini = hoje - ((new Date(hoje).getUTCDay() + 4) % 7) * DIA;
  const quinta = new Date(ini + DIA);
  const sem = Math.floor((quinta.getTime() - Date.UTC(quinta.getUTCFullYear(), 0, 1)) / DIA / 7) + 1;
  return { sem: 'W' + sem, dia: new Date(ini).toISOString().slice(0, 10), inicio: new Date(ini + FUSO).toISOString(),
           aberta: agora.getTime() - FUSO < ini + 6 * DIA };
}

function pceLer_() {
  const todos = vceBaixarJson_(pceArquivo_()) || {}, limite = Date.now() - PCE_DIAS_GUARDAR * 86400000;
  Object.keys(todos).forEach(function (k) { if (new Date(todos[k].pedidoEm).getTime() < limite) delete todos[k]; });
  return todos;
}

function pceEmAberto_(x) { return !x.status && Date.now() - new Date(x.pedidoEm).getTime() < PCE_DIAS_ABERTO * 86400000; }

/** Lê, altera e grava com a trava pega. fn(todos) devolve a resposta; só grava se ela for ok. */
function pceAlterar_(fn) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return { ok: false, motivo: 'OCUPADO' };
  try {
    const todos = pceLer_(), r = fn(todos);
    if (!r.ok || r.semMudanca) return r;
    vceSubirJson_(pceArquivo_(), todos);
    /* o pedido já está gravado: se o sino falhar, o gatilho de hora em hora acerta */
    try { pceAvisos_(todos); } catch (e) { registrar_('sistema', 'PCE_AVISOS', 'FALHA', String(e).slice(0, 200)); }
    return r;
  } finally {
    trava.releaseLock();
  }
}

/** { tokenCampo, motivo } -> { ok, pedido } */
function acaoChecklistPrazoPedir_(p) {
  const eu = p.tokenCampo ? notifQuemPediu_(p) : { motivo: 'SESSAO_CAMPO' };
  if (eu.motivo) return { ok: false, motivo: eu.motivo };
  const motivo = String(p.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (motivo.length < 5) return { ok: false, motivo: 'SEM_MOTIVO' };
  const janela = pceJanela_(new Date());
  if (janela.aberta) return { ok: false, motivo: 'AINDA_ABERTO' };
  const indice = vceBaixarJson_(vceSub_() + '/' + janela.sem + '/indice.json') || [];
  if (indice.some(function (x) { return String(x.mat) === eu.matricula && String(x.recebidoEm) >= janela.inicio; })) return { ok: false, motivo: 'JA_ENVIADO' };

  return pceAlterar_(function (todos) {
    const chave = janela.dia + '|' + eu.matricula, x = todos[chave];
    const vencido = x && x.status === 'LIBERADO' && new Date(x.ate) < new Date();
    if (x && !vencido) return { ok: true, semMudanca: true, pedido: pceDoTecnico_(x) };
    todos[chave] = { sem: janela.sem, mat: eu.matricula, tecnico: String(eu.nome || '').trim() || vceNome_(eu.matricula),
                     motivo: motivo, pedidoEm: new Date().toISOString(), status: '', ate: '', resposta: '', por: '', em: '' };
    return { ok: true, pedido: pceDoTecnico_(todos[chave]) };
  });
}

function pceDoTecnico_(x) { return { status: x.status, em: x.pedidoEm, ate: x.ate, resposta: x.resposta }; }

/** { token } -> { ok, pedidos: [em aberto primeiro, depois os respondidos] } */
function acaoChecklistPrazoListar_(p) {
  const perm = vcePermissao_(p);
  if (perm.erro) return perm.erro;
  const todos = pceLer_();
  const pedidos = Object.keys(todos)
    .filter(function (k) { return todos[k].status || pceEmAberto_(todos[k]); })
    .map(function (k) { return Object.assign({ chave: k }, todos[k]); })
    .sort(function (a, b) { return (a.status ? 1 : 0) - (b.status ? 1 : 0) || String(b.pedidoEm).localeCompare(String(a.pedidoEm)); })
    .slice(0, 40);
  return { ok: true, pedidos: pedidos, diasMax: PCE_DIAS_MAX };
}

/** { token, chave, liberar, ate:'2026-12-30T18:00' (Brasília), resposta } -> { ok } */
function acaoChecklistPrazoDecidir_(p) {
  const perm = vcePermissao_(p);
  if (perm.erro) return perm.erro;
  const agora = new Date();
  let ate = null;
  if (p.liberar) {
    ate = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(String(p.ate)) ? new Date(p.ate + ':59-03:00') : null;
    if (!ate || isNaN(ate) || ate <= agora || ate - agora > (PCE_DIAS_MAX + 1) * 86400000) return { ok: false, motivo: 'DATA_INVALIDA' };
  }
  const nome = vceNome_(perm.matricula);
  const r = pceAlterar_(function (todos) {
    const x = todos[String(p.chave)];
    if (!x) return { ok: false, motivo: 'NAO_ENCONTRADO' };
    if (x.status) return { ok: false, motivo: 'JA_RESPONDIDO', por: x.por };
    x.status = p.liberar ? 'LIBERADO' : 'RECUSADO';
    x.ate = ate ? ate.toISOString() : '';
    x.resposta = String(p.resposta || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    x.por = nome;
    x.em = agora.toISOString();
    return { ok: true };
  });
  registrar_(perm.matricula, 'CHECKLIST_PRAZO', r.ok ? 'OK' : 'FALHA', p.chave + ' ' + (p.liberar ? 'liberado até ' + p.ate : 'recusado') + (r.motivo ? ' ' + r.motivo : ''));
  return r;
}

/** Deixa o sino igual ao arquivo: pedido em aberto para o Almoxarifado, resposta para o técnico. */
function pceAvisos_(todos) {
  const agora = Date.now(), pedidos = [], respostas = [];
  const almox = vceMatriculasAlmox_();
  Object.keys(todos).forEach(function (k) {
    const x = todos[k];
    if (pceEmAberto_(x)) {
      pedidos.push({
        chave: 'chk-pz|' + k, para_tipo: almox.length ? 'MATRICULA' : 'PERFIL', para: almox.length ? almox.join(',') : 'ADMIN',
        titulo: 'Pedido de envio fora do prazo: checklist ' + x.sem,
        texto: x.tecnico + ' (mat. ' + x.mat + ') não enviou o checklist de Equipamentos Individuais no prazo e pediu para enviar agora. Motivo: ' + x.motivo,
        link: PCE_LINK, nivel: 'acao'
      });
    } else if (x.status && agora - new Date(x.em).getTime() < PCE_DIAS_AVISO * 86400000) {
      const lib = x.status === 'LIBERADO';
      if (lib && new Date(x.ate).getTime() < agora) return;
      respostas.push({
        chave: 'chk-pzr|' + k + '|' + x.pedidoEm, para_tipo: 'MATRICULA', para: x.mat,
        titulo: lib ? 'Checklist ' + x.sem + ' liberado até ' + vceFmt_(x.ate) : 'Pedido de prazo recusado: checklist ' + x.sem,
        texto: (lib ? 'O Almoxarifado liberou o envio fora do prazo. Envie até ' + vceFmt_(x.ate) + '.' : 'O Almoxarifado não liberou o envio fora do prazo.')
             + (x.resposta ? ' Recado: ' + x.resposta : ''),
        link: VCE_LINK_CAMPO, nivel: lib ? 'acao' : 'info'
      });
    }
  });
  notifSincronizar_('checklistEI', 'chk-pz|', pedidos);
  notifSincronizar_('checklistEI', 'chk-pzr|', respostas);
}

/** Chamado pelo vceAvisosHora: tira do sino o que venceu. */
function pceAvisosHora_() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return;   // fica para a próxima hora
  try { pceAvisos_(pceLer_()); } finally { trava.releaseLock(); }
}
