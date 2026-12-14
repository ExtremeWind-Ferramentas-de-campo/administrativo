/* ============================================================================
   SINO DE NOTIFICAÇÕES (v1.18.0)
   Coloque <span data-sino></span> onde o sino deve aparecer e carregue este
   arquivo depois de config/config.js. Funciona no portal (index.html) e nos
   módulos (modulos/*.html): usa a mesma sessão (localStorage 'ew_sessao').

   Servidor: apps-script/Notificacoes.gs (ações notifResumo, notifListar,
   notifMarcarLidas). Cada pessoa vê o que é dela, do seu setor ou do seu perfil.
   O contador é conferido a cada 2 minutos e quando a aba volta a ficar visível.
   Um módulo pode pedir conferência na hora com  window.SinoPortal.atualizar().
   EM TESTE: aberto para todos, com a faixa "Em testes" no topo da lista.
   ============================================================================ */
(function () {
  'use strict';
  var INTERVALO = 120000;
  var raiz = /\/modulos\//.test(location.pathname) ? '../' : '';
  var estado = { naoLidas: 0, itens: [], aberto: false, timer: null, montados: [] };

  function sessao() {
    try {
      var s = JSON.parse(localStorage.getItem('ew_sessao') || 'null');
      if (!s || !s.token || (s.expira && Date.now() > s.expira)) return null;
      return s;
    } catch (e) { return null; }
  }
  function token() { var s = sessao(); return s ? s.token : null; }

  /* Enquanto a Mobilização estiver em teste (MOB_TESTE_MATRICULAS em config/config.js),
     os avisos dela só aparecem para quem está na lista: os outros não abrem a tela. */
  function visivel(item) {
    if (item.modulo === 'Mobilização') return false;   // Mobilização retirada do portal (v1.20.1)
    return true;
    if (typeof MOB_TESTE_MATRICULAS === 'undefined' || !MOB_TESTE_MATRICULAS.length) return true;
    var s = sessao();
    return !!s && MOB_TESTE_MATRICULAS.indexOf(String(s.matricula)) > -1;
  }

  function chamar(acao, dados) {
    var t = token();
    if (!t || typeof API_URL === 'undefined' || (typeof MODO_DEMO !== 'undefined' && MODO_DEMO)) {
      return Promise.reject({ motivo: 'SEM_SESSAO' });
    }
    var corpo = { acao: acao, token: t };
    for (var k in (dados || {})) corpo[k] = dados[k];
    return fetch(API_URL, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(corpo)
    }).then(function (r) { if (!r.ok) throw { motivo: 'REDE' }; return r.json(); })
      .then(function (r) { if (r && r.ok === false) throw r; return r; });
  }

  function esc(t) {
    return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function quando(iso) {
    if (!iso) return '';
    var p = iso.split(/[-T:]/);
    var d = new Date(+p[0], +p[1] - 1, +p[2], +(p[3] || 0), +(p[4] || 0));
    var min = Math.round((Date.now() - d.getTime()) / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return 'há ' + min + ' min';
    if (min < 24 * 60) return 'há ' + Math.round(min / 60) + ' h';
    var dias = Math.round(min / 1440);
    if (dias < 7) return 'há ' + dias + (dias === 1 ? ' dia' : ' dias');
    return p[2] + '/' + p[1];
  }

  var CSS = '' +
    '.sino{position:relative;display:inline-flex}' +
    '.sino__bt{position:relative;width:40px;height:40px;border-radius:50%;border:1px solid var(--linha,var(--card-line,#dbe6f0));' +
    'background:var(--card,#fff);color:var(--ink,#0e2033);display:grid;place-items:center;cursor:pointer;padding:0}' +
    '.sino__bt:hover{border-color:var(--azul,#2b7fd0)}' +
    '.sino__bt:focus-visible{outline:2px solid var(--azul,#2b7fd0);outline-offset:2px}' +
    '.sino__n{position:absolute;top:-4px;right:-4px;min-width:19px;height:19px;padding:0 5px;border-radius:10px;' +
    'background:var(--erro,#b02a1e);color:#fff;font:700 11px/19px system-ui,sans-serif;text-align:center;border:2px solid var(--card,#fff)}' +
    '.sino__painel{position:absolute;top:48px;right:0;z-index:150;width:min(390px,calc(100vw - 20px));max-height:min(560px,75vh);' +
    'display:flex;flex-direction:column;background:var(--card,#fff);color:var(--ink,#0e2033);border:1px solid var(--linha,#dbe6f0);' +
    'border-radius:14px;box-shadow:0 18px 44px rgba(9,34,64,.22);text-align:left;font-size:14px;font-weight:400}' +
    '.sino__cab{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--linha,#dbe6f0)}' +
    '.sino__cab b{font-size:15px}' +
    '.sino__teste{margin:0;padding:9px 14px;font-size:12.5px;line-height:1.4;color:var(--alerta,#c26a12);background:var(--alerta-fraco,rgba(194,106,18,.14));border-bottom:1px solid var(--linha,#dbe6f0)}' +
    '.sino__lidas{border:0;background:none;color:var(--azul,#2b7fd0);font-weight:600;font-size:13px;cursor:pointer;padding:6px 4px;font-family:inherit}' +
    '.sino__lista{overflow-y:auto;flex:1}' +
    '.sino__item{display:grid;grid-template-columns:10px 1fr;gap:10px;width:100%;text-align:left;border:0;border-bottom:1px solid var(--linha,#dbe6f0);' +
    'background:none;color:inherit;padding:11px 14px;cursor:pointer;font-family:inherit;font-size:14px}' +
    '.sino__item:hover{background:var(--azul-fraco,rgba(43,127,208,.08))}' +
    '.sino__item.nl{background:var(--azul-fraco,rgba(43,127,208,.08))}' +
    '.sino__item.res{opacity:.55}.sino__item.res .sino__tit{text-decoration:line-through}' +
    '.sino__ponto{width:9px;height:9px;border-radius:50%;margin-top:6px;background:var(--azul,#2b7fd0)}' +
    '.sino__ponto.alerta{background:var(--erro,#b02a1e)}.sino__ponto.info{background:var(--faint,#8798a8)}' +
    '.sino__tit{font-weight:700;line-height:1.3;display:block}' +
    '.sino__txt{color:var(--muted,#4f6273);line-height:1.35;display:block;margin-top:2px}' +
    '.sino__meta{color:var(--faint,#8798a8);font-size:12px;display:block;margin-top:4px}' +
    '.sino__vazio{padding:28px 16px;text-align:center;color:var(--muted,#4f6273)}' +
    '@media(max-width:600px){.sino__painel{position:fixed;top:64px;right:10px;left:10px;width:auto}}';

  function montar(el) {
    if (el.__sino) return;
    el.__sino = true;
    el.classList.add('sino');
    el.innerHTML =
      '<button type="button" class="sino__bt" aria-haspopup="dialog" aria-expanded="false" aria-label="Notificações">' +
      '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>' +
      '<span class="sino__n" hidden></span></button>' +
      '<div class="sino__painel" role="dialog" aria-label="Notificações" hidden>' +
      '<div class="sino__cab"><b>Notificações</b><button type="button" class="sino__lidas">Marcar todas como lidas</button></div>' +
      '<p class="sino__teste"><strong>🧪 Em testes.</strong> Os avisos ainda estão sendo ajustados e podem mudar. Na dúvida, confirme com o Administrativo.</p>' +
      '<div class="sino__lista"><p class="sino__vazio">Carregando…</p></div></div>';
    var bt = el.querySelector('.sino__bt');
    bt.addEventListener('click', function (e) { e.stopPropagation(); alternar(el); });
    el.querySelector('.sino__lidas').addEventListener('click', function (e) {
      e.stopPropagation();
      chamar('notifMarcarLidas', { todas: true }).then(function () {
        estado.itens.forEach(function (i) { i.lida = true; });
        estado.naoLidas = 0; desenhar();
      }).catch(function () {});
    });
    el.querySelector('.sino__lista').addEventListener('click', function (e) {
      var b = e.target.closest('.sino__item');
      if (!b) return;
      var item = estado.itens.filter(function (i) { return String(i.id) === b.getAttribute('data-id'); })[0];
      if (!item) return;
      var ir = function () {
        if (!item.link) return;
        var destino = /^https?:/.test(item.link) ? item.link : raiz + item.link;
        fechar();
        location.href = destino;
      };
      if (item.lida) { ir(); return; }
      item.lida = true;
      if (!item.resolvida) estado.naoLidas = Math.max(0, estado.naoLidas - 1);
      desenhar();
      chamar('notifMarcarLidas', { ids: [item.id] }).then(ir, ir);
    });
    el.querySelector('.sino__painel').addEventListener('click', function (e) { e.stopPropagation(); });
    estado.montados.push(el);
  }

  function alternar(el) {
    if (estado.aberto) { fechar(); return; }
    estado.aberto = true;
    estado.montados.forEach(function (m) {
      m.querySelector('.sino__painel').hidden = m !== el;
      m.querySelector('.sino__bt').setAttribute('aria-expanded', m === el ? 'true' : 'false');
    });
    carregarLista();
  }

  function fechar() {
    estado.aberto = false;
    estado.montados.forEach(function (m) {
      m.querySelector('.sino__painel').hidden = true;
      m.querySelector('.sino__bt').setAttribute('aria-expanded', 'false');
    });
  }

  function desenhar() {
    estado.montados.forEach(function (m) {
      var n = m.querySelector('.sino__n');
      n.hidden = !estado.naoLidas;
      n.textContent = estado.naoLidas > 99 ? '99+' : estado.naoLidas;
      m.querySelector('.sino__bt').setAttribute('aria-label', 'Notificações' + (estado.naoLidas ? ' (' + estado.naoLidas + ' não lidas)' : ''));
      var lista = m.querySelector('.sino__lista');
      if (!estado.itens.length) { lista.innerHTML = '<p class="sino__vazio">Nada para você agora.</p>'; return; }
      lista.innerHTML = estado.itens.map(function (i) {
        return '<button type="button" class="sino__item' + (!i.lida && !i.resolvida ? ' nl' : '') + (i.resolvida ? ' res' : '') + '" data-id="' + esc(i.id) + '">' +
          '<span class="sino__ponto ' + esc(i.nivel) + '"></span><span>' +
          '<span class="sino__tit">' + esc(i.titulo) + '</span>' +
          (i.texto ? '<span class="sino__txt">' + esc(i.texto) + '</span>' : '') +
          '<span class="sino__meta">' + esc(i.modulo) + ' · ' + esc(quando(i.quando)) + (i.resolvida ? ' · resolvido' : '') + '</span>' +
          '</span></button>';
      }).join('');
    });
  }

  function carregarLista() {
    chamar('notifListar').then(function (r) {
      estado.itens = (r.itens || []).filter(visivel);
      estado.naoLidas = estado.itens.filter(function (i) { return !i.lida && !i.resolvida; }).length;
      desenhar();
    }).catch(function () {
      estado.montados.forEach(function (m) {
        m.querySelector('.sino__lista').innerHTML = '<p class="sino__vazio">Não consegui carregar agora.</p>';
      });
    });
  }

  function conferir() {
    if (document.hidden) return;
    chamar('notifListar').then(function (r) {
      estado.itens = (r.itens || []).filter(visivel);
      estado.naoLidas = estado.itens.filter(function (i) { return !i.lida && !i.resolvida; }).length;
      desenhar();
    }).catch(function (e) {
      if (e && (e.motivo === 'SESSAO' || e.motivo === 'SEM_SESSAO')) {
        estado.montados.forEach(function (m) { m.hidden = true; });
      }
    });
  }

  function iniciar() {
    var els = document.querySelectorAll('[data-sino]');
    if (!els.length || !token()) return;
    if (!document.getElementById('sino-css')) {
      var st = document.createElement('style');
      st.id = 'sino-css'; st.textContent = CSS;
      document.head.appendChild(st);
    }
    Array.prototype.forEach.call(els, function (el) { el.hidden = false; montar(el); });
    conferir();
    clearInterval(estado.timer);
    estado.timer = setInterval(conferir, INTERVALO);
  }

  document.addEventListener('click', function () { if (estado.aberto) fechar(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && estado.aberto) fechar(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) conferir(); });

  window.SinoPortal = { iniciar: iniciar, atualizar: conferir };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
