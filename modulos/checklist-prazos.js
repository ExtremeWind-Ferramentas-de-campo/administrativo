/* ============================================================================
   PEDIDOS DE PRAZO DO CHECKLIST DE EQUIPAMENTOS INDIVIDUAIS (v1.38.0)
   Botão "Pedidos de prazo" da Solicitação de Materiais. Só aparece para quem o
   servidor deixa responder: setor Almoxarifado ou ADMIN.
   Servidor: apps-script/PrazoChecklistEI.gs. O endereço com #prazos (aviso do
   sino) abre a janela direto.
   ============================================================================ */
(function () {
  'use strict';
  var botao = document.getElementById('prazosBtn'), modal = document.getElementById('prazosModal'), lista = document.getElementById('prazosLista');
  if (!botao || !modal || (typeof MODO_DEMO !== 'undefined' && MODO_DEMO) || typeof API_URL === 'undefined') return;

  var pedidos = [], diasMax = 7, ocupado = false;
  var ERROS = {
    DATA_INVALIDA: 'Escolha um dia e uma hora entre agora e 7 dias à frente.',
    OCUPADO: 'O servidor está ocupado. Tente de novo em instantes.',
    SESSAO: 'Sua sessão expirou. Entre de novo pelo portal.'
  };

  function chamar(acao, dados) {
    var s = null;
    try { s = JSON.parse(localStorage.getItem('ew_sessao') || 'null'); } catch (_) { /* sem sessão */ }
    if (!s || !s.token) return Promise.resolve({ ok: false, motivo: 'SESSAO' });
    return fetch(API_URL, {
      method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ acao: acao, token: s.token }, dados || {}))
    }).then(function (r) { return r.json(); }).catch(function () { return { ok: false, motivo: 'REDE' }; });
  }

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* sempre no horário de Brasília, que é o do servidor */
  function quando(iso) {
    return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function campoData(ms) { return new Date(ms - 3 * 3600000).toISOString().slice(0, 16); }
  function hoje2359() { return campoData(Date.now()).slice(0, 10) + 'T23:59'; }

  function mostrarBotao() {
    var n = pedidos.filter(function (p) { return !p.status; }).length;
    botao.hidden = false;
    botao.classList.toggle('btn-primary', n > 0);
    botao.textContent = 'Pedidos de prazo' + (n ? ' (' + n + ')' : '');
  }

  function carregar() {
    return chamar('checklistPrazoListar').then(function (r) {
      if (!r || !r.ok) return r || {};
      pedidos = r.pedidos; diasMax = r.diasMax || diasMax;
      mostrarBotao();
      return r;
    });
  }

  function cartao(p) {
    var cab = '<b>' + esc(p.tecnico) + '</b> · mat. ' + esc(p.mat) + ' · checklist ' + esc(p.sem)
      + '<div class="prazo-meta">Pediu ' + esc(quando(p.pedidoEm)) + '</div><p class="prazo-motivo">' + esc(p.motivo) + '</p>';
    if (p.status) {
      return '<article class="prazo-item resp">' + cab + '<div class="prazo-meta">'
        + (p.status === 'LIBERADO' ? 'Liberado até ' + esc(quando(p.ate)) : 'Recusado') + ' por ' + esc(p.por)
        + (p.resposta ? '. Recado: ' + esc(p.resposta) : '') + '</div></article>';
    }
    return '<article class="prazo-item" data-chave="' + esc(p.chave) + '">' + cab
      + '<div class="field"><label>Pode enviar até<input type="datetime-local" class="prazo-ate" value="' + hoje2359() + '" min="' + campoData(Date.now()) + '" max="' + campoData(Date.now() + diasMax * 86400000).slice(0, 10) + 'T23:59"></label></div>'
      + '<div class="field"><label>Recado para o técnico (opcional)<input type="text" class="prazo-recado" maxlength="300"></label></div>'
      + '<div class="prazo-acoes"><button type="button" class="btn btn-sm" data-liberar="0">Recusar</button>'
      + '<button type="button" class="btn btn-sm btn-primary" data-liberar="1">Liberar envio</button></div></article>';
  }

  function desenhar() {
    lista.innerHTML = pedidos.length ? pedidos.map(cartao).join('') : '<p class="prazo-meta">Nenhum pedido no momento.</p>';
  }

  function abrir() {
    modal.hidden = false;
    lista.innerHTML = '<p class="prazo-meta">Carregando…</p>';
    carregar().then(function (r) {
      if (r.ok) return desenhar();
      lista.innerHTML = '<p class="prazo-erro" role="alert">' + esc(r.motivo === 'SEM_PERMISSAO' ? 'Só o Almoxarifado responde os pedidos de prazo.' : ERROS[r.motivo] || 'Não consegui carregar os pedidos. Tente de novo.') + '</p>';
    });
  }
  function fechar() { modal.hidden = true; }

  function responder(item, liberar) {
    if (ocupado) return;
    var chave = item.dataset.chave, ate = item.querySelector('.prazo-ate').value, recado = item.querySelector('.prazo-recado').value;
    var aviso = item.querySelector('.prazo-erro');
    if (aviso) aviso.remove();
    ocupado = true;
    item.querySelectorAll('button,input').forEach(function (b) { b.disabled = true; });
    chamar('checklistPrazoDecidir', { chave: chave, liberar: liberar, ate: ate, resposta: recado }).then(function (r) {
      ocupado = false;
      if (r.ok || r.motivo === 'JA_RESPONDIDO' || r.motivo === 'NAO_ENCONTRADO') return carregar().then(desenhar);
      /* deu errado: mantém o que foi digitado e mostra o motivo */
      item.querySelectorAll('button,input').forEach(function (b) { b.disabled = false; });
      item.querySelector('.prazo-acoes').insertAdjacentHTML('beforebegin', '<p class="prazo-erro" role="alert">' + esc(ERROS[r.motivo] || 'Não consegui gravar. Tente de novo.') + '</p>');
    });
  }

  botao.addEventListener('click', abrir);
  document.getElementById('prazosFechar').addEventListener('click', fechar);
  modal.addEventListener('click', function (e) {
    if (e.target === modal) return fechar();
    var b = e.target.closest('[data-liberar]');
    if (b) responder(b.closest('.prazo-item'), b.dataset.liberar === '1');
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) fechar(); });
  window.addEventListener('hashchange', function () { if (location.hash === '#prazos') abrir(); });

  if (location.hash === '#prazos') abrir(); else carregar();
})();
