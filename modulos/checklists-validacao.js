/* ============================================================================
   ABA "CHECKLISTS" DA SOLICITAÇÃO DE MATERIAIS (portal v1.30.0, 21/12/2026)
   O Almoxarifado vê os checklists de Equipamentos Individuais enviados pelos
   técnicos na Ferramenta de Campo e valida foto por foto.
   - Só aparece para quem o servidor libera (setor Almoxarifado ou ADMIN).
   - Cada envio entra como NOVO. Válida/Inválida em cada foto; inválida pede
     motivo. Tudo válido = APROVADO; alguma inválida = REPROVADO.
   - O resultado vai para a aba Status Consolidado da planilha da semana
     (servidor: apps-script/ValidacaoChecklistEI.gs).
   Usa a ponte window.ewMateriais que o solicitacao-materiais.html expõe
   (chamar, escapeHtml, showToast, telaVisivel).
   ============================================================================ */
(function(){
  'use strict';
  var M = null;                 // ponte com o quadro
  var ESTADO = { pode:false, semanas:[], motivos:[], semAtual:'', filtro:'nova', carregando:false, erro:'' };
  var ABERTO = null;            // envio aberto no modal: { envio, respostas, fotos, decisao, marcas:{} }
  var FOTOS = {};               // 'sem|mat|arquivo' -> blob URL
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

  /* ---------- prazo: terça 14:00 seguinte ao envio ---------- */
  function prazoDe(iso){
    var d = new Date(iso);
    if(isNaN(d)) return null;
    var p = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 14, 0, 0);
    var dias = (2 - p.getDay() + 7) % 7;          // 2 = terça
    p.setDate(p.getDate() + dias);
    if(p <= d) p.setDate(p.getDate() + 7);
    return p;
  }
  function fmtPrazo(p){
    var dias = ['dom','seg','ter','qua','qui','sex','sáb'];
    return dias[p.getDay()] + ' ' + ('0'+p.getDate()).slice(-2) + '/' + ('0'+(p.getMonth()+1)).slice(-2) + ' 14:00';
  }

  function todosEnvios(){
    var out = [];
    ESTADO.semanas.forEach(function(s){ s.envios.forEach(function(e){ out.push(e); }); });
    return out;
  }
  function novas(){ return todosEnvios().filter(function(e){ return e.status === 'nova'; }); }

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
    var n = novas().length;
    var b = $('vistaChecklistsBadge');
    b.textContent = n;
    b.hidden = n === 0;
    var atrasada = novas().some(function(e){ var p = prazoDe(e.recebidoEm); return p && p < new Date(); });
    b.classList.toggle('atrasada', atrasada);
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
  function render(){
    var el = $('checklistsView');
    if(!el) return;
    var semana = ESTADO.semanas.filter(function(s){ return s.sem === ESTADO.semAtual; })[0];
    var envios = semana ? semana.envios.slice() : [];
    var cont = { nova:0, APROVADO:0, REPROVADO:0 };
    envios.forEach(function(e){ cont[e.status] = (cont[e.status] || 0) + 1; });
    var filtrados = envios.filter(function(e){ return ESTADO.filtro === 'todas' || e.status === ESTADO.filtro; })
      .sort(function(a, b){ return String(a.recebidoEm).localeCompare(String(b.recebidoEm)); });

    var h = '<div class="chk-topo">'
      + '<div><h2 class="chk-tit">Checklist de Equipamentos Individuais</h2>'
      + '<div class="chk-sub">Enviados pelos técnicos na Ferramenta de Campo. Confira cada foto; o resultado vai para a aba Status Consolidado da planilha da semana.</div></div>'
      + '<button class="btn" type="button" id="chkAtualizar"' + (ESTADO.carregando ? ' disabled' : '') + '>' + (ESTADO.carregando ? 'Atualizando…' : 'Atualizar') + '</button></div>';

    h += '<div class="chk-filtros">';
    if(ESTADO.semanas.length){
      h += '<div class="chk-grupo" role="tablist" aria-label="Semana">' + ESTADO.semanas.map(function(s){
        var n = s.envios.filter(function(e){ return e.status === 'nova'; }).length;
        return '<button type="button" class="chk-chip' + (s.sem === ESTADO.semAtual ? ' ativa' : '') + '" data-sem="' + esc(s.sem) + '">' + esc(s.sem)
          + (n ? ' <b class="chk-n">' + n + '</b>' : '') + '</button>';
      }).join('') + '</div>';
    }
    h += '<div class="chk-grupo" role="tablist" aria-label="Situação">'
      + [['nova','Novas'],['REPROVADO','Reprovadas'],['APROVADO','Aprovadas'],['todas','Todas']].map(function(f){
          var n = f[0] === 'todas' ? envios.length : (cont[f[0]] || 0);
          return '<button type="button" class="chk-chip' + (ESTADO.filtro === f[0] ? ' ativa' : '') + '" data-filtro="' + f[0] + '">' + f[1] + ' <span class="chk-cont">' + n + '</span></button>';
        }).join('') + '</div></div>';

    if(ESTADO.erro) h += '<div class="chk-msg erro">' + esc(ESTADO.erro) + '</div>';

    if(!ESTADO.semanas.length && !ESTADO.carregando && !ESTADO.erro){
      h += '<div class="chk-vazio">Nenhum checklist enviado ainda. Quando um técnico enviar pelo card Equipamentos Individuais do app, ele aparece aqui como novo.</div>';
    } else if(!filtrados.length && !ESTADO.carregando){
      h += '<div class="chk-vazio">' + (ESTADO.filtro === 'nova' ? 'Nenhum checklist novo para validar em ' + esc(ESTADO.semAtual) + '.' : 'Nada nesta seleção.') + '</div>';
    } else {
      h += '<div class="chk-lista">' + filtrados.map(cardEnvio).join('') + '</div>';
    }
    el.innerHTML = h;
  }

  function pill(st){
    if(st === 'APROVADO') return '<span class="chk-pill ok">Aprovado</span>';
    if(st === 'REPROVADO') return '<span class="chk-pill nok">Reprovado</span>';
    return '<span class="chk-pill nova">Novo</span>';
  }

  function cardEnvio(e){
    var p = prazoDe(e.recebidoEm), atrasado = e.status === 'nova' && p && p < new Date();
    var nc = e.equipamentoNC && e.equipamentoNC !== '-';
    return '<button type="button" class="chk-card' + (atrasado ? ' atrasado' : '') + '" data-abrir="' + esc(e.sem) + '|' + esc(e.mat) + '">'
      + '<div class="chk-card-l1"><span class="chk-nome">' + esc(e.tecnico) + '</span>' + pill(e.status) + '</div>'
      + '<div class="chk-card-l2">mat. ' + esc(e.mat) + ' · ' + esc(e.parque) + ' · ' + esc(e.data) + (e.reenvios ? ' · reenvio' : '') + '</div>'
      + '<div class="chk-card-l3">' + esc(e.qtdFotos) + ' fotos'
      + (nc ? ' · <span class="chk-nc">Não conforme: ' + esc(e.equipamentoNC) + '</span>' : ' · sem não conformidade marcada')
      + ((e.foraDoNome || []).length ? ' · <span class="chk-nc">' + e.foraDoNome.length + ' fora do nome</span>' : '') + '</div>'
      + (e.status === 'nova' && p ? '<div class="chk-prazo' + (atrasado ? ' atrasado' : '') + '">' + (atrasado ? 'Avaliação atrasada: prazo era ' : 'Avaliar até ') + fmtPrazo(p) + '</div>' : '')
      + (e.status === 'REPROVADO' && e.motivo ? '<div class="chk-motivo">' + esc(e.motivo) + '</div>' : '')
      + '</button>';
  }

  /* ---------- modal do envio ---------- */
  function abrir(sem, mat){
    var e = todosEnvios().filter(function(x){ return x.sem === sem && x.mat === mat; })[0];
    if(!e) return;
    ABERTO = { envio: e, respostas: null, fotos: null, decisao: null, marcas: {}, salvando: false, erro: '' };
    $('chkModal').hidden = false;
    document.body.style.overflow = 'hidden';
    renderModal();
    M.chamar('checklistEIDetalhe', { sem: sem, mat: mat })
      .then(function(res){
        if(!ABERTO || ABERTO.envio !== e) return;
        if(!res || !res.ok){ ABERTO.erro = 'Não foi possível abrir este checklist (' + ((res && res.motivo) || 'erro') + ').'; renderModal(); return; }
        ABERTO.envio = res.envio || e;
        ABERTO.respostas = res.respostas || {};
        ABERTO.fotos = res.fotos || [];
        ABERTO.decisao = res.decisao;
        if(res.decisao) (res.decisao.fotos || []).forEach(function(f){ ABERTO.marcas[f.arquivo] = { valida: f.valida, motivo: f.motivo, obs: f.obs }; });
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

  /* 3 fotos por vez; cada uma vem do Dropbox pelo servidor e vira blob na memória */
  function baixarFotos(ab){
    var fila = ab.fotos.filter(function(f){ return !FOTOS[chave(ab, f)]; });
    var ativos = 0;
    function prox(){
      if(ABERTO !== ab) return;
      while(ativos < 3 && fila.length){
        (function(f){
          ativos++;
          M.chamar('checklistEIFoto', { sem: ab.envio.sem, mat: ab.envio.mat, arquivo: f.arquivo })
            .then(function(res){
              if(res && res.ok && res.base64){
                var bin = atob(res.base64), arr = new Uint8Array(bin.length);
                for(var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                FOTOS[chave(ab, f)] = URL.createObjectURL(new Blob([arr], { type:'image/jpeg' }));
              } else FOTOS[chave(ab, f)] = 'erro';
            })
            .catch(function(){ FOTOS[chave(ab, f)] = 'erro'; })
            .then(function(){
              ativos--;
              if(ABERTO !== ab) return;
              var img = document.querySelector('[data-foto-slot="' + cssEsc(f.arquivo) + '"]');
              if(img) img.outerHTML = imgFoto(ab, f);
              prox();
            });
        })(fila.shift());
      }
    }
    prox();
  }
  function chave(ab, f){ return ab.envio.sem + '|' + ab.envio.mat + '|' + f.arquivo; }
  function cssEsc(t){ return String(t).replace(/["\\]/g, '\\$&'); }
  function imgFoto(ab, f){
    var u = FOTOS[chave(ab, f)];
    if(u === 'erro') return '<div class="chk-foto-img erro" data-foto-slot="' + esc(f.arquivo) + '">Não abriu</div>';
    if(!u) return '<div class="chk-foto-img carregando" data-foto-slot="' + esc(f.arquivo) + '">Carregando…</div>';
    return '<img class="chk-foto-img" data-foto-slot="' + esc(f.arquivo) + '" data-ampliar="' + esc(f.arquivo) + '" src="' + u + '" alt="' + esc(f.titulo) + '">';
  }

  function equipDaFoto(f){
    var t = String(f.arquivo).toUpperCase();
    for(var i = 0; i < EQUIP.length; i++) if(EQUIP[i][1].test(t)) return EQUIP[i][0];
    return 'Outras fotos';
  }

  function blocoRespostas(nome){
    var r = ABERTO.respostas && ABERTO.respostas[nome];
    if(!r) return '';
    if(r.situacao) return '<div class="chk-resp"><span class="chk-nc">' + esc(r.situacao) + '</span></div>';
    var h = '';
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

  function renderModal(){
    if(!ABERTO) return;
    var e = ABERTO.envio, dec = ABERTO.decisao, so = !!dec || e.status !== 'nova';
    $('chkModalTit').textContent = e.tecnico;
    $('chkModalSub').textContent = 'mat. ' + e.mat + ' · ' + e.parque + ' · ' + e.sem + ' · enviado ' + e.data;
    var corpo = $('chkModalCorpo'), h = '';

    if(ABERTO.erro) h += '<div class="chk-msg erro">' + esc(ABERTO.erro) + '</div>';
    if(dec) h += '<div class="chk-msg ' + (dec.status === 'APROVADO' ? 'ok' : 'nok') + '"><b>' + (dec.status === 'APROVADO' ? 'Aprovado' : 'Reprovado') + '</b> por '
      + esc(dec.por && dec.por.nome) + ' em ' + esc(new Date(dec.em).toLocaleString('pt-BR')) + (dec.status === 'REPROVADO' ? '<br>' + esc(dec.motivo) : '') + '</div>';

    if(!ABERTO.fotos){
      h += ABERTO.erro ? '' : '<div class="chk-vazio">Abrindo o checklist…</div>';
      corpo.innerHTML = h; $('chkModalPe').innerHTML = ''; return;
    }

    var obsGeral = ABERTO.respostas && ABERTO.respostas['Observações gerais'];
    if(obsGeral) h += '<div class="chk-obs"><i>Observações gerais:</i> ' + esc(obsGeral) + '</div>';

    // agrupa por equipamento, na ordem do checklist
    var grupos = {}, ordem = [];
    EQUIP.forEach(function(q){ grupos[q[0]] = []; ordem.push(q[0]); });
    grupos['Outras fotos'] = []; ordem.push('Outras fotos');
    ABERTO.fotos.forEach(function(f){ grupos[equipDaFoto(f)].push(f); });
    ordem.forEach(function(nome){
      var fs = grupos[nome];
      var temResp = ABERTO.respostas && ABERTO.respostas[nome];
      if(!fs.length && !temResp) return;
      var marcadoNC = String(e.equipamentoNC || '').indexOf(nome) > -1;   // o app já lista os equipamentos não conformes
      h += '<section class="chk-eq"><h3>' + esc(nome) + (marcadoNC ? ' <span class="chk-pill nok">não conforme</span>' : '') + '</h3>' + blocoRespostas(nome);
      h += '<div class="chk-fotos">' + fs.map(function(f){ return blocoFoto(f, so); }).join('') + '</div></section>';
    });
    corpo.innerHTML = h;

    // rodapé
    var total = ABERTO.fotos.length, val = 0, inv = 0, falta = 0, semMotivo = 0;
    ABERTO.fotos.forEach(function(f){
      var m = ABERTO.marcas[f.arquivo];
      if(!m || (m.valida !== true && m.valida !== false)) falta++;
      else if(m.valida) val++;
      else { inv++; if(!m.motivo) semMotivo++; }
    });
    var pe = '';
    if(!so){
      var pronto = falta === 0 && semMotivo === 0 && total > 0;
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

  function blocoFoto(f, so){
    var m = ABERTO.marcas[f.arquivo] || {};
    var h = '<div class="chk-foto' + (m.valida === true ? ' ok' : m.valida === false ? ' nok' : '') + '">'
      + imgFoto(ABERTO, f)
      + '<div class="chk-foto-tit">' + esc(f.titulo) + '</div>';
    if(so){
      h += '<div class="chk-foto-dec">' + (m.valida === true ? '✓ Válida' : m.valida === false ? '✗ Inválida: ' + esc(m.motivo) + (m.obs ? ' (' + esc(m.obs) + ')' : '') : '—') + '</div>';
    } else {
      h += '<div class="chk-foto-bts">'
        + '<button type="button" class="chk-bt ok' + (m.valida === true ? ' marcado' : '') + '" data-marcar="ok" data-arq="' + esc(f.arquivo) + '">✓ Válida</button>'
        + '<button type="button" class="chk-bt nok' + (m.valida === false ? ' marcado' : '') + '" data-marcar="nok" data-arq="' + esc(f.arquivo) + '">✗ Inválida</button></div>';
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
    var fotos = ab.fotos.map(function(f){
      var m = ab.marcas[f.arquivo] || {};
      return { arquivo: f.arquivo, valida: m.valida, motivo: m.motivo || '', obs: m.obs || '' };
    });
    ab.salvando = true; ab.erro = ''; renderModal();
    M.chamar('checklistEIDecidir', { sem: ab.envio.sem, mat: ab.envio.mat, recebidoEm: ab.envio.recebidoEm, fotos: fotos })
      .then(function(res){
        ab.salvando = false;
        if(!res || !res.ok){
          var m = res && res.motivo;
          ab.erro = m === 'REENVIADO' ? 'O técnico reenviou este checklist enquanto você avaliava. Feche e abra de novo para ver o envio novo.'
            : m === 'JA_DECIDIDO' ? 'Outra pessoa do Almoxarifado já avaliou este envio. Feche e atualize.'
            : m === 'SEM_PERMISSAO' ? 'Seu cadastro não está liberado para validar checklists.'
            : 'Não foi possível gravar (' + (m || 'erro') + '). Nada foi perdido: tente de novo.';
          if(ABERTO === ab) renderModal();
          return;
        }
        M.showToast(res.status === 'APROVADO' ? 'Checklist aprovado.' : 'Checklist reprovado. O motivo foi para o Status Consolidado.');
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
    var f = ABERTO && ABERTO.fotos.filter(function(x){ return x.arquivo === arq; })[0];
    var u = f && FOTOS[chave(ABERTO, f)];
    if(!u || u === 'erro') return;
    $('chkZoomImg').src = u;
    $('chkZoomTit').textContent = f.titulo;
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
      // contador de novas: a cada 5 min, só com a tela à vista
      timer = setInterval(function(){ if(M.telaVisivel() && !ABERTO) carregar(false); }, 300000);
    }
  };
})();
