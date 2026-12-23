/* ============================================================================
   ABA "CHECKLISTS" DA SOLICITAÇÃO DE MATERIAIS (portal v1.30.0 / v1.31.0, 21/12/2026)
   O Almoxarifado vê os checklists de Equipamentos Individuais enviados pelos
   técnicos na Ferramenta de Campo e valida foto por foto.
   - Só aparece para quem o servidor libera (setor Almoxarifado ou ADMIN).
   - Envio entra como NOVO. Válida/Inválida em cada foto; inválida pede
     motivo. Tudo válido = APROVADO; alguma inválida = REPROVADO.
   - REPROVADO: o técnico corrige até quarta 14:00 reenviando só as fotos
     recusadas; volta aqui como CORREÇÃO, com a recusada e a nova lado a lado.
   - Servidor: apps-script/ValidacaoChecklistEI.gs.
   Usa a ponte window.ewMateriais que o solicitacao-materiais.html expõe
   (chamar, escapeHtml, showToast, telaVisivel).
   ============================================================================ */
(function(){
  'use strict';
  var M = null;                 // ponte com o quadro
  var ESTADO = { pode:false, semanas:[], motivos:[], semAtual:'', filtro:'pendentes', carregando:false, erro:'' };
  var ABERTO = null;            // envio aberto: { envio, respostas, fotos, decisao, marcas:{}, modo }
  var FOTOS = {};               // 'sem|mat|arquivo' -> blob URL | 'erro'
  var timer = null;

  var EQUIP = [                 // liga a foto ao equipamento pelo título do arquivo
    ['Cinto de Segurança', /CINTO/],
    ['Trava-quedas', /TRAVA/],
    ['Talabarte de Segurança (Y)', /TALABARTE[- ]Y/],
    ['Talabarte de Posicionamento', /POSICIONAMENTO/],
    ['Kit Resgate', /RESGATE/],
    ['Maca Envelope', /MACA/],
    ['Lanterna para Capacete', /LANTERNA/],
    ['Cadeado LOTO + Plaquinha', /CADEADO|LOTO/]
  ];

  function esc(t){ return M.escapeHtml(t == null ? '' : String(t)); }
  function $(id){ return document.getElementById(id); }
  function fmt(iso){
    var p = new Date(iso);
    if(isNaN(p)) return '';
    var dias = ['dom','seg','ter','qua','qui','sex','sáb'];
    return dias[p.getDay()] + ' ' + ('0'+p.getDate()).slice(-2) + '/' + ('0'+(p.getMonth()+1)).slice(-2)
      + ' ' + ('0'+p.getHours()).slice(-2) + ':' + ('0'+p.getMinutes()).slice(-2);
  }
  function venceu(iso){ return iso && new Date(iso) < new Date(); }

  function todosEnvios(){
    var out = [];
    ESTADO.semanas.forEach(function(s){ s.envios.forEach(function(e){ out.push(e); }); });
    return out;
  }
  function pendente(e){ return e.status === 'nova' || e.status === 'correcao'; }

  /* ---------- carga ---------- */
  function carregar(forcar){
    if(ESTADO.carregando) return Promise.resolve();
    ESTADO.carregando = true; ESTADO.erro = '';
    if(vistaAtiva()) render();
    return M.chamar('checklistsEIListar', { forcar: !!forcar })
      .then(function(res){
        ESTADO.carregando = false;
        if(!res || !res.ok){ ESTADO.erro = 'Não foi possível ler os checklists agora (' + ((res && res.motivo) || 'erro') + ').'; return; }
        ESTADO.pode = !!res.podeValidar;
        ESTADO.semanas = res.semanas || [];
        ESTADO.motivos = res.motivos || [];
        if(!ESTADO.semAtual || !ESTADO.semanas.some(function(s){ return s.sem === ESTADO.semAtual; }))
          ESTADO.semAtual = ESTADO.semanas.length ? ESTADO.semanas[0].sem : '';
      })
      .catch(function(err){
        ESTADO.carregando = false;
        if(err && err.motivo === 'SESSAO') return;
        ESTADO.erro = 'Sem conexão com o servidor. Tente de novo.';
      })
      .then(function(){
        $('vistaChecklists').hidden = !ESTADO.pode;
        if(!ESTADO.pode && vistaAtiva()) trocarVista('solicitacoes');
        atualizarBadge();
        if(vistaAtiva()) render();
      });
  }

  function atualizarBadge(){
    var fila = todosEnvios().filter(pendente);
    var b = $('vistaChecklistsBadge');
    b.textContent = fila.length;
    b.hidden = fila.length === 0;
    b.classList.toggle('atrasada', fila.some(function(e){ return e.status === 'nova' && venceu(e.prazoAvaliacao); }));
  }

  /* ---------- troca de vista (Solicitações / Checklists) ---------- */
  function vistaAtiva(){ return document.body.classList.contains('vista-checklists'); }
  function trocarVista(v){
    document.body.classList.toggle('vista-checklists', v === 'checklists');
    $('vistaSolicitacoes').classList.toggle('ativa', v !== 'checklists');
    $('vistaChecklists').classList.toggle('ativa', v === 'checklists');
    $('vistaSolicitacoes').setAttribute('aria-selected', v !== 'checklists');
    $('vistaChecklists').setAttribute('aria-selected', v === 'checklists');
    if(v === 'checklists'){ render(); carregar(true); }
  }

  /* ---------- lista ---------- */
  var FILTROS = [['pendentes','Para validar'],['REPROVADO','Reprovadas'],['APROVADO','Aprovadas'],['todas','Todas']];
  function passaFiltro(e, f){
    if(f === 'todas') return true;
    if(f === 'pendentes') return pendente(e);
    return e.status === f;
  }

  function render(){
    var el = $('checklistsView');
    if(!el) return;
    var semana = ESTADO.semanas.filter(function(s){ return s.sem === ESTADO.semAtual; })[0];
    var envios = semana ? semana.envios.slice() : [];
    var filtrados = envios.filter(function(e){ return passaFiltro(e, ESTADO.filtro); })
      .sort(function(a, b){
        // correções primeiro (prazo do técnico corre), depois por ordem de chegada
        var pa = a.status === 'correcao' ? 0 : 1, pb = b.status === 'correcao' ? 0 : 1;
        return pa - pb || String(a.recebidoEm).localeCompare(String(b.recebidoEm));
      });

    var h = '<div class="chk-topo">'
      + '<div><h2 class="chk-tit">Checklist de Equipamentos Individuais</h2>'
      + '<div class="chk-sub">Enviados pelos técnicos na Ferramenta de Campo. Avalie até terça 14:00; o técnico corrige as fotos recusadas até quarta 14:00. O resultado vai para a aba Status Consolidado da planilha da semana.</div></div>'
      + '<button class="btn" type="button" id="chkAtualizar"' + (ESTADO.carregando ? ' disabled' : '') + '>' + (ESTADO.carregando ? 'Atualizando…' : 'Atualizar') + '</button></div>';

    h += '<div class="chk-filtros">';
    if(ESTADO.semanas.length){
      h += '<div class="chk-grupo" role="tablist" aria-label="Semana">' + ESTADO.semanas.map(function(s){
        var n = s.envios.filter(pendente).length;
        return '<button type="button" class="chk-chip' + (s.sem === ESTADO.semAtual ? ' ativa' : '') + '" data-sem="' + esc(s.sem) + '">' + esc(s.sem)
          + (n ? ' <b class="chk-n">' + n + '</b>' : '') + '</button>';
      }).join('') + '</div>';
    }
    h += '<div class="chk-grupo" role="tablist" aria-label="Situação">'
      + FILTROS.map(function(f){
          var n = envios.filter(function(e){ return passaFiltro(e, f[0]); }).length;
          return '<button type="button" class="chk-chip' + (ESTADO.filtro === f[0] ? ' ativa' : '') + '" data-filtro="' + f[0] + '">' + f[1] + ' <span class="chk-cont">' + n + '</span></button>';
        }).join('') + '</div></div>';

    if(ESTADO.erro) h += '<div class="chk-msg erro">' + esc(ESTADO.erro) + '</div>';

    if(!ESTADO.semanas.length && !ESTADO.carregando && !ESTADO.erro){
      h += '<div class="chk-vazio">Nenhum checklist enviado ainda. Quando um técnico enviar pelo card Equipamentos Individuais do app, ele aparece aqui como novo.</div>';
    } else if(!filtrados.length && !ESTADO.carregando){
      h += '<div class="chk-vazio">' + (ESTADO.filtro === 'pendentes' ? 'Nada para validar em ' + esc(ESTADO.semAtual) + '.' : 'Nada nesta seleção.') + '</div>';
    } else {
      h += '<div class="chk-lista">' + filtrados.map(cardEnvio).join('') + '</div>';
    }
    el.innerHTML = h;
  }

  function pill(e){
    if(e.status === 'APROVADO') return '<span class="chk-pill ok">Aprovado' + (e.rodada > 1 ? ' na correção' : '') + '</span>';
    if(e.status === 'REPROVADO') return '<span class="chk-pill nok">' + (e.prazoPerdido || venceu(e.prazoCorrecao) ? 'Prazo perdido' : 'Reprovado') + '</span>';
    if(e.status === 'correcao') return '<span class="chk-pill corr">Correção</span>';
    return '<span class="chk-pill nova">Novo</span>';
  }

  function linhaPrazo(e){
    if(e.status === 'nova'){
      var at = venceu(e.prazoAvaliacao);
      return '<div class="chk-prazo' + (at ? ' atrasado' : '') + '">' + (at ? 'Avaliação atrasada: prazo era ' : 'Avaliar até ') + fmt(e.prazoAvaliacao) + '</div>';
    }
    if(e.status === 'correcao') return '<div class="chk-prazo">Fotos recusadas reenviadas em ' + fmt(e.reenvioEm) + ': avaliar de novo</div>';
    if(e.status === 'REPROVADO'){
      if(e.prazoPerdido || venceu(e.prazoCorrecao)) return '<div class="chk-prazo atrasado">Não corrigiu até ' + fmt(e.prazoCorrecao) + ': prazo de correção encerrado</div>';
      return '<div class="chk-prazo">Técnico corrige até ' + fmt(e.prazoCorrecao) + '</div>';
    }
    return '';
  }

  function cardEnvio(e){
    var atrasado = e.status === 'nova' && venceu(e.prazoAvaliacao);
    var nc = e.equipamentoNC && e.equipamentoNC !== '-';
    return '<button type="button" class="chk-card' + (atrasado ? ' atrasado' : '') + '" data-abrir="' + esc(e.sem) + '|' + esc(e.mat) + '">'
      + '<div class="chk-card-l1"><span class="chk-nome">' + esc(e.tecnico) + '</span>' + pill(e) + '</div>'
      + '<div class="chk-card-l2">mat. ' + esc(e.mat) + ' · ' + esc(e.parque) + ' · ' + esc(e.data) + (e.reenvios ? ' · reenvio do checklist' : '') + '</div>'
      + '<div class="chk-card-l3">' + esc(e.qtdFotos) + ' fotos'
      + (nc ? ' · <span class="chk-nc">Não conforme: ' + esc(e.equipamentoNC) + '</span>' : ' · sem não conformidade marcada')
      + (e.ficouOutroParque ? ' · <span class="chk-nc">' + esc(e.ficouOutroParque) + (e.ficouOutroParque > 1 ? ' ficaram' : ' ficou') + ' em outro parque</span>' : '')
      + (e.comigoOutroParque ? ' · ' + esc(e.comigoOutroParque) + ' com o técnico, de outro parque' : '')
      + ((e.foraDoNome || []).length ? ' · <span class="chk-nc">' + e.foraDoNome.length + ' fora do nome</span>' : '') + '</div>'
      + linhaPrazo(e)
      + ((e.status === 'REPROVADO' || e.status === 'correcao') && e.motivo ? '<div class="chk-motivo">' + esc(e.motivo) + '</div>' : '')
      + '</button>';
  }

  /* ---------- modal do envio ---------- */
  function abrir(sem, mat){
    var e = todosEnvios().filter(function(x){ return x.sem === sem && x.mat === mat; })[0];
    if(!e) return;
    ABERTO = { envio: e, respostas: null, fotos: null, decisao: null, marcas: {}, salvando: false, erro: '', modo: e.status === 'nova' ? 'nova' : e.status === 'correcao' ? 'correcao' : 'leitura' };
    $('chkModal').hidden = false;
    document.body.style.overflow = 'hidden';
    renderModal();
    M.chamar('checklistEIDetalhe', { sem: sem, mat: mat })
      .then(function(res){
        if(!ABERTO || ABERTO.envio !== e) return;
        if(!res || !res.ok){ ABERTO.erro = 'Não foi possível abrir este checklist (' + ((res && res.motivo) || 'erro') + ').'; renderModal(); return; }
        ABERTO.envio = res.envio || e;
        ABERTO.modo = ABERTO.envio.status === 'nova' ? 'nova' : ABERTO.envio.status === 'correcao' ? 'correcao' : 'leitura';
        ABERTO.respostas = res.respostas || {};
        ABERTO.fotos = res.fotos || [];
        ABERTO.decisao = res.decisao;
        ABERTO.anterior = {};
        if(res.decisao) (res.decisao.fotos || []).forEach(function(f){ ABERTO.anterior[f.arquivo] = f; });
        // na correção só as fotos reenviadas são marcadas; na leitura mostra o que foi decidido
        if(ABERTO.modo === 'leitura') ABERTO.marcas = JSON.parse(JSON.stringify(ABERTO.anterior));
        // item sem foto já vem aceito (vale a observação); quem avalia pode trocar por "Pedir foto"
        if(ABERTO.modo === 'nova') ABERTO.fotos.forEach(function(f){ if(f.semFoto) ABERTO.marcas[f.arquivo] = { valida: true }; });
        renderModal();
        baixarFotos(ABERTO);
      })
      .catch(function(){ if(ABERTO){ ABERTO.erro = 'Sem conexão com o servidor.'; renderModal(); } });
  }

  function fechar(){
    $('chkModal').hidden = true;
    document.body.style.overflow = '';
    ABERTO = null;
  }

  /* 3 por vez; cada foto vem do Dropbox pelo servidor e vira blob na memória */
  function arquivosParaBaixar(ab){
    var out = [];
    ab.fotos.forEach(function(f){
      if(!f.semFoto || f.atual) out.push(f.atual || f.arquivo);
      if(f.novo) out.push(f.novo);
    });
    return out.filter(function(a){ return !FOTOS[chave(ab, a)]; });
  }
  function baixarFotos(ab){
    var fila = arquivosParaBaixar(ab), ativos = 0;
    function prox(){
      if(ABERTO !== ab) return;
      while(ativos < 3 && fila.length){
        (function(arq){
          ativos++;
          M.chamar('checklistEIFoto', { sem: ab.envio.sem, mat: ab.envio.mat, arquivo: arq })
            .then(function(res){
              if(res && res.ok && res.base64){
                var bin = atob(res.base64), arr = new Uint8Array(bin.length);
                for(var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                FOTOS[chave(ab, arq)] = URL.createObjectURL(new Blob([arr], { type:'image/jpeg' }));
              } else FOTOS[chave(ab, arq)] = 'erro';
            })
            .catch(function(){ FOTOS[chave(ab, arq)] = 'erro'; })
            .then(function(){
              ativos--;
              if(ABERTO !== ab) return;
              var slot = document.querySelector('[data-foto-slot="' + cssEsc(arq) + '"]');
              if(slot) slot.outerHTML = imgFoto(ab, arq, slot.getAttribute('data-rotulo') || '');
              prox();
            });
        })(fila.shift());
      }
    }
    prox();
  }
  function chave(ab, arq){ return ab.envio.sem + '|' + ab.envio.mat + '|' + arq; }
  function cssEsc(t){ return String(t).replace(/["\\]/g, '\\$&'); }
  function imgFoto(ab, arq, rotulo){
    var u = FOTOS[chave(ab, arq)], r = rotulo ? ' data-rotulo="' + esc(rotulo) + '"' : '';
    var etq = rotulo ? '<span class="chk-rot">' + esc(rotulo) + '</span>' : '';
    if(u === 'erro') return '<div class="chk-foto-img erro" data-foto-slot="' + esc(arq) + '"' + r + '>' + etq + 'Não abriu</div>';
    if(!u) return '<div class="chk-foto-img carregando" data-foto-slot="' + esc(arq) + '"' + r + '>' + etq + 'Carregando…</div>';
    return '<div class="chk-foto-wrap" data-foto-slot="' + esc(arq) + '"' + r + '>' + etq + '<img class="chk-foto-img" data-ampliar="' + esc(arq) + '" src="' + u + '" alt=""></div>';
  }

  /* item da resposta a que a foto pertence. Desde a v1.15.0 do app a resposta traz o
     número das fotos; antes disso: pelo ID no título, ou pelo tipo do equipamento. */
  function equipDaFoto(f){
    if(f.item) return f.item;
    var rs = ABERTO.respostas || {}, nomes = nomesItens(), t = String(f.arquivo).toUpperCase(), n = parseInt(t, 10), i;
    for(i = 0; i < nomes.length; i++) if((rs[nomes[i]].fotos || []).indexOf(n) > -1) return nomes[i];
    var tipo = '';
    for(i = 0; i < EQUIP.length && !tipo; i++) if(EQUIP[i][1].test(t)) tipo = EQUIP[i][0];
    var cand = tipo ? nomes.filter(function(k){ return k === tipo || k.indexOf(tipo + ' (') === 0; }) : nomes;
    if(tipo && cand.length === 1) return cand[0];
    var porId = cand.filter(function(k){ var m = /\(ID ([^,)]+)/.exec(k); return m && new RegExp('-ID-' + m[1].toUpperCase().replace(/[^A-Z0-9]+/g, '-') + '\\.JPG$').test(t); });
    return porId.length === 1 ? porId[0] : 'Outras fotos';
  }
  function nomesItens(){
    var rs = ABERTO.respostas || {};
    return Object.keys(rs).filter(function(k){ return rs[k] && typeof rs[k] === 'object'; });
  }

  function blocoRespostas(nome){
    var r = ABERTO.respostas && ABERTO.respostas[nome];
    if(!r) return '';
    if(r.situacao) return '<div class="chk-resp"><span class="chk-nc">' + esc(r.situacao) + '</span></div>';
    var h = '', reg = esc((r.equipamento && r.equipamento.local) || 'outro parque');
    if(r.onde === 'ficou') h += '<div class="chk-obs chk-nc"><b>Ficou no outro parque</b> · registrado em ' + reg + '</div>';
    if(r.onde === 'comigo') h += '<div class="chk-obs"><b>Está com o técnico em ' + esc(ABERTO.envio.parque) + '</b> · registrado em ' + reg + '</div>';
    var campos = r.campos || {};
    var cs = Object.keys(campos).filter(function(k){ return campos[k]; });
    if(cs.length) h += '<div class="chk-campos">' + cs.map(function(k){ return '<span><i>' + esc(k) + ':</i> ' + esc(campos[k]) + '</span>'; }).join('') + '</div>';
    var insp = r.inspecao || {};
    var ks = Object.keys(insp);
    if(ks.length) h += '<ul class="chk-insp">' + ks.map(function(k){
      var v = String(insp[k] || '');
      return '<li><span>' + esc(k) + '</span><b class="' + (/N[ÃA]O CONFORME/i.test(v) ? 'chk-nc' : '') + '">' + esc(v || '—') + '</b></li>';
    }).join('') + '</ul>';
    if(r.observacao) h += '<div class="chk-obs"><i>Observação do técnico:</i> ' + esc(r.observacao) + '</div>';
    if(r.foraDoNome) h += '<div class="chk-obs chk-nc"><i>Não está no nome dele:</i> ' + esc(r.foraDoNome) + '</div>';
    return '<div class="chk-resp">' + h + '</div>';
  }

  /* fotos que esta avaliação decide */
  function aDecidir(){
    if(!ABERTO || !ABERTO.fotos) return [];
    if(ABERTO.modo === 'nova') return ABERTO.fotos;
    if(ABERTO.modo === 'correcao') return ABERTO.fotos.filter(function(f){ return f.novo; });
    return [];
  }

  function renderModal(){
    if(!ABERTO) return;
    var e = ABERTO.envio, dec = ABERTO.decisao;
    $('chkModalTit').textContent = e.tecnico;
    $('chkModalSub').textContent = 'mat. ' + e.mat + ' · ' + e.parque + ' · ' + e.sem + ' · enviado ' + e.data;
    var corpo = $('chkModalCorpo'), h = '';

    if(ABERTO.erro) h += '<div class="chk-msg erro">' + esc(ABERTO.erro) + '</div>';
    if(ABERTO.modo === 'correcao'){
      h += '<div class="chk-msg corr"><b>Correção do técnico</b> — reenviou ' + aDecidir().length + ' foto(s) recusada(s) em ' + esc(fmt(e.reenvioEm))
        + '. Avalie só essas: à esquerda a recusada, à direita a nova. As outras continuam válidas.</div>';
    } else if(dec){
      var perdeu = dec.status === 'REPROVADO' && (dec.prazoPerdido || venceu(dec.prazoCorrecao));
      h += '<div class="chk-msg ' + (dec.status === 'APROVADO' ? 'ok' : 'nok') + '"><b>' + (dec.status === 'APROVADO' ? 'Aprovado' : perdeu ? 'Reprovado · prazo de correção encerrado' : 'Reprovado') + '</b>'
        + (dec.rodada > 1 ? ' na ' + dec.rodada + 'ª avaliação' : '') + ' por ' + esc(dec.por && dec.por.nome) + ' em ' + esc(new Date(dec.em).toLocaleString('pt-BR'))
        + (dec.status === 'REPROVADO' ? '<br>' + esc(dec.motivo) + (perdeu ? '' : '<br>O técnico corrige até ' + esc(fmt(dec.prazoCorrecao)) + '.') : '') + '</div>';
    }

    if(!ABERTO.fotos){
      h += ABERTO.erro ? '' : '<div class="chk-vazio">Abrindo o checklist…</div>';
      corpo.innerHTML = h; $('chkModalPe').innerHTML = ''; return;
    }

    var obsGeral = ABERTO.respostas && ABERTO.respostas['Observações gerais'];
    if(obsGeral) h += '<div class="chk-obs"><i>Observações gerais:</i> ' + esc(obsGeral) + '</div>';

    var grupos = {}, ordem = nomesItens().concat(['Outras fotos']);
    ordem.forEach(function(nome){ grupos[nome] = []; });
    ABERTO.fotos.forEach(function(f){ grupos[equipDaFoto(f)].push(f); });
    var soCorr = ABERTO.modo === 'correcao';
    ordem.forEach(function(nome){
      var fs = grupos[nome];
      var temResp = ABERTO.respostas && ABERTO.respostas[nome];
      if(soCorr && !fs.some(function(f){ return f.novo; })) return;      // na correção, só os equipamentos com foto reenviada
      if(!fs.length && !temResp) return;
      var marcadoNC = String(e.equipamentoNC || '').indexOf(nome) > -1;
      h += '<section class="chk-eq"><h3>' + esc(nome) + (marcadoNC ? ' <span class="chk-pill nok">não conforme</span>' : '') + '</h3>' + blocoRespostas(nome);
      h += '<div class="chk-fotos">' + fs.filter(function(f){ return !soCorr || f.novo; }).map(blocoFoto).join('') + '</div></section>';
    });
    corpo.innerHTML = h;

    // rodapé
    var lista = aDecidir(), val = 0, inv = 0, falta = 0, semMotivo = 0;
    lista.forEach(function(f){
      var m = ABERTO.marcas[f.arquivo];
      if(!m || (m.valida !== true && m.valida !== false)) falta++;
      else if(m.valida) val++;
      else { inv++; if(!m.motivo) semMotivo++; }
    });
    var pe = '';
    if(lista.length){
      var pronto = falta === 0 && semMotivo === 0;
      pe = '<div class="chk-resumo">' + val + ' válida' + (val === 1 ? '' : 's') + ' · ' + inv + ' inválida' + (inv === 1 ? '' : 's')
        + (falta ? ' · <b>faltam ' + falta + '</b>' : '') + (semMotivo ? ' · <b>' + semMotivo + ' sem motivo</b>' : '')
        + (pronto ? ' → vai como <b class="' + (inv ? 'chk-nc' : 'chk-okt') + '">' + (inv ? 'REPROVADO' : 'APROVADO') + '</b>' : '') + '</div>'
        + '<button type="button" class="btn ' + (inv ? 'btn-danger' : 'btn-primary') + '" id="chkConcluir"' + (pronto && !ABERTO.salvando ? '' : ' disabled') + '>'
        + (ABERTO.salvando ? 'Gravando…' : 'Concluir avaliação') + '</button>';
    } else {
      pe = '<button type="button" class="btn" id="chkFechar2">Fechar</button>';
    }
    $('chkModalPe').innerHTML = pe;
  }

  var SEM_FOTO = '<div class="chk-foto-img erro">Sem foto</div>';
  function blocoFoto(f){
    var decidir = aDecidir().indexOf(f) > -1;
    var m = ABERTO.marcas[f.arquivo] || {};
    var ant = (ABERTO.anterior || {})[f.arquivo];
    var h = '<div class="chk-foto' + (m.valida === true ? ' ok' : m.valida === false ? ' nok' : '') + (f.novo && ABERTO.modo === 'correcao' ? ' dupla' : '') + '">';
    var vazia = f.semFoto && !f.atual;
    if(ABERTO.modo === 'correcao' && f.novo){
      h += '<div class="chk-par">' + (vazia ? SEM_FOTO : imgFoto(ABERTO, f.atual || f.arquivo, 'Recusada')) + imgFoto(ABERTO, f.novo, 'Nova') + '</div>'
        + (ant && ant.valida === false ? '<div class="chk-foto-ant">' + (vazia ? 'Foto pedida: ' : 'Recusada por: ') + esc(ant.motivo) + (ant.obs ? ' (' + esc(ant.obs) + ')' : '') + '</div>' : '');
    } else {
      h += vazia ? SEM_FOTO : imgFoto(ABERTO, f.atual || f.arquivo, f.atual && f.atual !== f.arquivo ? 'Corrigida' : '');
    }
    h += '<div class="chk-foto-tit">' + esc(f.titulo) + '</div>';
    if(!decidir){
      h += '<div class="chk-foto-dec">' + (m.valida === true ? (vazia ? '✓ Aceito sem foto' : '✓ Válida') : m.valida === false ? (vazia ? 'Foto pedida: ' : '✗ Inválida: ') + esc(m.motivo) + (m.obs ? ' (' + esc(m.obs) + ')' : '') : '—') + '</div>';
    } else {
      h += '<div class="chk-foto-bts">'
        + '<button type="button" class="chk-bt ok' + (m.valida === true ? ' marcado' : '') + '" data-marcar="ok" data-arq="' + esc(f.arquivo) + '">' + (vazia && !f.novo ? '✓ Aceitar sem foto' : '✓ Válida') + '</button>'
        + '<button type="button" class="chk-bt nok' + (m.valida === false ? ' marcado' : '') + '" data-marcar="nok" data-arq="' + esc(f.arquivo) + '">' + (vazia && !f.novo ? 'Pedir foto' : '✗ Inválida') + '</button></div>';
      if(m.valida === false){
        h += '<select class="chk-sel" data-motivo="' + esc(f.arquivo) + '"><option value="">Motivo…</option>'
          + ESTADO.motivos.map(function(t){ return '<option' + (m.motivo === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>'
          + '<input class="chk-in" data-obs="' + esc(f.arquivo) + '" maxlength="300" placeholder="Detalhe para o técnico (opcional)" value="' + esc(m.obs || '') + '">';
      }
    }
    return h + '</div>';
  }

  function concluir(){
    if(!ABERTO || ABERTO.salvando) return;
    var ab = ABERTO;
    var fotos = aDecidir().map(function(f){
      var m = ab.marcas[f.arquivo] || {};
      return { arquivo: f.arquivo, valida: m.valida, motivo: m.motivo || '', obs: m.obs || '' };
    });
    ab.salvando = true; ab.erro = ''; renderModal();
    M.chamar('checklistEIDecidir', { sem: ab.envio.sem, mat: ab.envio.mat, recebidoEm: ab.envio.recebidoEm,
                                     rodada: ab.modo === 'correcao' ? ab.envio.rodada : 0, fotos: fotos })
      .then(function(res){
        ab.salvando = false;
        if(!res || !res.ok){
          var m = res && res.motivo;
          ab.erro = m === 'REENVIADO' ? 'O técnico reenviou este checklist enquanto você avaliava. Feche e abra de novo para ver o envio novo.'
            : m === 'JA_DECIDIDO' ? 'Outra pessoa do Almoxarifado já avaliou. Feche e atualize.'
            : m === 'SEM_PERMISSAO' ? 'Seu cadastro não está liberado para validar checklists.'
            : 'Não foi possível gravar (' + (m || 'erro') + '). Nada foi perdido: tente de novo.';
          if(ABERTO === ab) renderModal();
          return;
        }
        M.showToast(res.status === 'APROVADO' ? 'Checklist aprovado.'
          : res.prazoPerdido ? 'Reprovado. O prazo de correção já passou.'
          : 'Reprovado. Técnico e líder foram avisados; correção até ' + fmt(res.prazoCorrecao) + '.');
        if(!res.planilhaOk) M.showToast('A avaliação foi gravada, mas a planilha da semana não foi refeita agora. Ela é refeita no próximo envio ou avaliação.', 'error');
        fechar();
        carregar(true);
      })
      .catch(function(){
        ab.salvando = false;
        ab.erro = 'Sem conexão com o servidor. Nada foi perdido: tente de novo.';
        if(ABERTO === ab) renderModal();
      });
  }

  /* ---------- ampliar foto ---------- */
  function ampliar(arq){
    var u = ABERTO && FOTOS[chave(ABERTO, arq)];
    if(!u || u === 'erro') return;
    var f = ABERTO.fotos.filter(function(x){ return x.arquivo === arq || x.atual === arq || x.novo === arq; })[0];
    $('chkZoomImg').src = u;
    $('chkZoomTit').textContent = f ? f.titulo + (f.novo === arq ? ' · nova' : '') : '';
    $('chkZoom').hidden = false;
  }

  /* ---------- eventos ---------- */
  function ligar(){
    $('vistaSolicitacoes').addEventListener('click', function(){ trocarVista('solicitacoes'); });
    $('vistaChecklists').addEventListener('click', function(){ trocarVista('checklists'); });

    $('checklistsView').addEventListener('click', function(ev){
      var t = ev.target.closest('button');
      if(!t) return;
      if(t.id === 'chkAtualizar') return carregar(true);
      if(t.dataset.sem){ ESTADO.semAtual = t.dataset.sem; return render(); }
      if(t.dataset.filtro){ ESTADO.filtro = t.dataset.filtro; return render(); }
      if(t.dataset.abrir){ var p = t.dataset.abrir.split('|'); return abrir(p[0], p[1]); }
    });

    $('chkModal').addEventListener('click', function(ev){
      if(ev.target.id === 'chkModal') return fechar();
      var amp = ev.target.closest('[data-ampliar]');
      if(amp) return ampliar(amp.dataset.ampliar);
      var t = ev.target.closest('button');
      if(!t || !ABERTO) return;
      if(t.id === 'chkFechar' || t.id === 'chkFechar2') return fechar();
      if(t.id === 'chkConcluir') return concluir();
      if(t.dataset.marcar){
        var m = ABERTO.marcas[t.dataset.arq] || (ABERTO.marcas[t.dataset.arq] = {});
        m.valida = t.dataset.marcar === 'ok';
        if(!m.valida && !m.motivo && ABERTO.fotos.some(function(f){ return f.arquivo === t.dataset.arq && f.semFoto && !f.atual && !f.novo; })) m.motivo = 'Precisa de foto deste item';
        if(m.valida){ m.motivo = ''; m.obs = ''; }
        renderModal();
      }
    });
    $('chkModal').addEventListener('change', function(ev){
      var s = ev.target;
      if(s.dataset.motivo && ABERTO){ (ABERTO.marcas[s.dataset.motivo] || (ABERTO.marcas[s.dataset.motivo] = {})).motivo = s.value; renderModal(); }
    });
    $('chkModal').addEventListener('input', function(ev){
      var s = ev.target;
      if(s.dataset.obs && ABERTO){ (ABERTO.marcas[s.dataset.obs] || (ABERTO.marcas[s.dataset.obs] = {})).obs = s.value; }
    });
    $('chkZoom').addEventListener('click', function(){ $('chkZoom').hidden = true; $('chkZoomImg').src = ''; });
    document.addEventListener('keydown', function(ev){
      if(ev.key !== 'Escape') return;
      if(!$('chkZoom').hidden){ $('chkZoom').hidden = true; return; }
      if(!$('chkModal').hidden) fechar();
    });
  }

  /* Chamado pelo quadro depois da primeira carga (sessão já válida). */
  window.ewChecklists = {
    iniciar: function(ponte){
      M = ponte;
      ligar();
      carregar(false);
      // contador: a cada 5 min, só com a tela à vista
      timer = setInterval(function(){ if(M.telaVisivel() && !ABERTO) carregar(false); }, 300000);
    }
  };
})();
