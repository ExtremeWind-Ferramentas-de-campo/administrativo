/* ============================================================================
   FREQUÊNCIA E ASSIDUIDADE — EXPORTAR PDF
   Mesmo padrão dos relatórios do bot Ponto x RDO (Diário / Semanal / Mensal):
   faixa azul-marinho com o logo, indicadores, resumo por parque, uma página
   por parque e a página de referência das subestações.
     1 dia            -> Diário   (técnicos por parque + conferência com o carro)
     2 a 7 dias       -> Semanal  (grade técnico x dia)
     mais de 7 dias   -> Mensal   (totais por técnico + faixa dia a dia)
   Respeita os filtros da tela. Usa jsPDF + AutoTable (cdnjs), carregados só no clique.
   ============================================================================ */
var FreqPDF = (function(){
  var LIBS = ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
              'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'];
  var AZUL = '#0B2545', AZUL2 = '#13315C', CINZA = '#F2F4F7', LINHA = '#D0D5DD', TXT2 = '#475467', NEUTRO = '#F9FAFB';
  var COR = { ok:['#12B76A','#ECFDF3'], aten:['#F79009','#FFFAEB'], div:['#F04438','#FEF3F2'] };
  var ROT = { ok:'OK', aten:'ATENÇÃO', div:'DIVERGENTE' };
  var COR_OC = { div:'#B42318', aten:'#B54708', info:'#175CD3', leve:'#CA8504' };
  var DIAS = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  var DIAS_LONGO = ['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
  var MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  var TOL = 30, ALEM = 60, NUCLEO = 5, RAIO = 10;
  var M = 10, W = 297, H = 210, LARG = 277;

  /* ---------- utilidades ---------- */
  function carregar(src){
    return new Promise(function(ok, falha){
      if(document.querySelector('script[data-pdf="' + src + '"]')) return ok();
      var s = document.createElement('script'); s.src = src; s.dataset.pdf = src;
      s.onload = function(){ ok(); }; s.onerror = function(){ falha(new Error('lib')); };
      document.head.appendChild(s);
    });
  }
  function logo(){
    return fetch('../logo-ew.png').then(function(r){ return r.blob(); }).then(function(b){
      return new Promise(function(ok){ var f = new FileReader(); f.onload = function(){ ok(f.result); }; f.readAsDataURL(b); });
    }).catch(function(){ return null; });
  }
  /* as fontes padrão do PDF não têm alguns símbolos */
  function tx(s){ return String(s == null ? '' : s).replace(/→/g, '->').replace(/−/g, '-').replace(/▲/g, '').replace(/[✓✕]/g, ''); }
  function dt(iso){ return new Date(iso + 'T12:00:00'); }
  function dbr(iso){ return iso.slice(8,10) + '/' + iso.slice(5,7) + '/' + iso.slice(0,4); }
  function ddmm(iso){ return iso.slice(8,10) + '/' + iso.slice(5,7); }
  function addDias(iso, n){ var d = dt(iso); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  function fh(m){ if(m == null) return '—'; var s = m < 0 ? '-' : ''; m = Math.abs(Math.round(m)); return s + Math.floor(m/60) + 'h' + String(m%60).padStart(2,'0'); }
  function fkm(d){ if(d == null) return 'sem GPS'; return d < 1000 ? Math.round(d) + ' m' : (d/1000).toFixed(1).replace('.', ',') + ' km'; }
  function fnota(n){ return n == null ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1).replace('.', ','); }
  function corNota(n){ if(n == null) return '#98A2B3'; return n >= 5 ? '#12B76A' : n >= 0 ? '#66C61C' : n > -5 ? '#F79009' : '#F04438'; }
  function media(v){ v = v.filter(function(x){ return x != null; }); return v.length ? v.reduce(function(a,b){ return a+b; }, 0) / v.length : null; }
  function curto(n){ var p = String(n).split(/\s+/); return p.slice(0,2).concat(p.length > 2 ? [p[p.length-1]] : []).join(' '); }
  function det(l){ return l.det || {}; }
  function nFora(l){ var d = det(l); return d.nf != null ? d.nf : (l.t || 0) + (l.h || 0); }
  function temOc(l, pre){ return (det(l).ocs || String(l.oc || '').split(' | ').map(function(t){ return [t]; }))
                                   .some(function(o){ return String(o[0]).indexOf(pre) === 0; }); }
  function ocs(l){ var d = det(l); return d.ocs || (l.oc ? l.oc.split(' | ').map(function(t){ return [t, 'aten']; }) : []); }
  function ordenarParques(L){
    var cli = {}; L.forEach(function(l){ cli[l.pq] = l.cli; });
    return Object.keys(cli).sort(function(a, b){ return cli[a].localeCompare(cli[b]) || a.localeCompare(b); }).map(function(p){ return { pq: p, cli: cli[p] }; });
  }

  /* ---------- página ---------- */
  function Doc(titulo, subtitulo, imgLogo){
    var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setProperties({ title: 'Conferência Ponto x RDO — ' + titulo });
    var o = { doc: doc, y: 19 };
    o.cabecalho = function(){
      doc.setFillColor(AZUL); doc.rect(0, 0, W, 14, 'F');
      doc.setFillColor('#FFFFFF'); doc.roundedRect(9, 1.5, 12, 11, 1.5, 1.5, 'F');
      if(imgLogo) try{
        var ip = doc.getImageProperties(imgLogo), lw = 10, lh = 10 * ip.height / ip.width;
        if(lh > 10){ lh = 10; lw = 10 * ip.width / ip.height; }
        doc.addImage(imgLogo, 'PNG', 15 - lw / 2, 7 - lh / 2, lw, lh);
      }catch(e){}
      doc.setTextColor('#FFFFFF'); doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
      doc.text('EXTREME WIND  ·  Conferência Ponto x RDO — ' + titulo, 23, 7.5);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text(tx(subtitulo), 23, 11.5);
      doc.text('Uso interno', W - M, 9, { align: 'right' });
    };
    o.novaPagina = function(){ doc.addPage(); o.cabecalho(); o.y = 19; };
    o.rodapes = function(){
      var n = doc.getNumberOfPages();
      for(var i = 1; i <= n; i++){
        doc.setPage(i); doc.setTextColor(TXT2); doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5);
        doc.text('Fontes: Sólides Ponto, RDO (Ferramenta de Campo) e rastreador Kratos. Tolerância ' + TOL + ' min; "além do RDO" acima de ' + ALEM +
                 ' min; parque até ' + NUCLEO + ' km da subestação, aceitável até ' + RAIO + ' km; hospedagem nunca é positiva. Nota: +10 (no parque) a -10 (longe).', M, H - 6);
        doc.text('Página ' + i, W - M, H - 6, { align: 'right' });
      }
    };
    o.h1 = function(t, extra){
      doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(AZUL);
      doc.text(tx(t), M, o.y + 5);
      if(extra){ var w = doc.getTextWidth(tx(t)); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(TXT2); doc.text(tx(extra), M + w + 2, o.y + 5); }
      o.y += 8;
    };
    o.h2 = function(t){ doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(AZUL); doc.text(tx(t), M, o.y + 4.5); o.y += 7; };
    /* parágrafo com trechos em negrito: [[texto, negrito?, cor?], ...] */
    o.par = function(partes, tam, cor){
      tam = tam || 9; doc.setFontSize(tam);
      var x = M, lh = tam * 0.42, y = o.y + lh;
      partes.forEach(function(p){
        doc.setFont('helvetica', p[1] ? 'bold' : 'normal'); doc.setTextColor(p[2] || cor || TXT2);
        tx(p[0]).split(/(\s+)/).forEach(function(pal){
          if(!pal) return;
          var w = doc.getTextWidth(pal);
          if(x + w > M + LARG && /\S/.test(pal)){ x = M; y += lh; }
          if(x === M && !/\S/.test(pal)) return;
          doc.text(pal, x, y); x += w;
        });
      });
      o.y = y + lh * 0.6;
    };
    o.espaco = function(mm){ o.y += mm; };
    o.kpis = function(itens){
      var w = LARG / itens.length;
      doc.setFillColor(CINZA); doc.rect(M, o.y, LARG, 15, 'F');
      itens.forEach(function(it, i){
        var cx = M + w * i + w / 2;
        if(i) { doc.setDrawColor('#FFFFFF'); doc.setLineWidth(0.7); doc.line(M + w * i, o.y, M + w * i, o.y + 15); }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(it[2]); doc.text(tx(String(it[0])), cx, o.y + 7, { align: 'center' });
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(TXT2); doc.text(tx(it[1]), cx, o.y + 12, { align: 'center' });
      });
      o.y += 19;
    };
    /* tabela no padrão: cabeçalho azul, linhas zebradas, grade fina */
    o.tabela = function(cab, corpo, larguras, extra){
      extra = extra || {};
      var colStyles = {};
      larguras.forEach(function(w, i){ colStyles[i] = Object.assign({ cellWidth: w }, (extra.col || {})[i] || {}); });
      doc.autoTable({
        startY: o.y, head: [cab.map(tx)], body: corpo, theme: 'grid', margin: { left: M, right: M, top: 19, bottom: 12 },
        styles: { font: 'helvetica', fontSize: extra.fs || 7, cellPadding: extra.pad != null ? extra.pad : 1.1, lineColor: LINHA, lineWidth: 0.1,
                  textColor: '#101828', valign: 'middle', overflow: 'linebreak', minCellHeight: extra.minH || 0 },
        headStyles: { fillColor: AZUL, textColor: '#FFFFFF', fontStyle: 'bold', halign: extra.headAlign || 'left' },
        alternateRowStyles: { fillColor: NEUTRO }, columnStyles: colStyles, rowPageBreak: 'avoid',
        didParseCell: function(d){
          var r = d.cell.raw;
          if(r && typeof r === 'object' && !Array.isArray(r)){
            if(r.bg) d.cell.styles.fillColor = r.bg;
            if(r.cor) d.cell.styles.textColor = r.cor;
            if(r.negrito) d.cell.styles.fontStyle = 'bold';
            if(r.centro) d.cell.styles.halign = 'center';
            if(r.fs) d.cell.styles.fontSize = r.fs;
          }
          if(d.section === 'body' && extra.centroDe != null && d.column.index >= extra.centroDe) d.cell.styles.halign = 'center';
          if(d.section === 'head' && extra.centroDe != null && d.column.index >= extra.centroDe) d.cell.styles.halign = 'center';
        },
        willDrawCell: function(d){
          var r = d.cell.raw;
          if(r && typeof r === 'object' && (r.rico || r.chip)) d.cell.text = [];
        },
        didDrawCell: function(d){
          var r = d.cell.raw; if(!r || typeof r !== 'object') return;
          var c = d.cell, pad = 1.1;
          if(r.chip){
            var cc = COR[r.chip]; doc.setFillColor(cc[1]); doc.setDrawColor(cc[0]); doc.setLineWidth(0.25);
            var cw = Math.min(c.width - 3, 22), cx = c.x + (c.width - cw) / 2, cy = c.y + c.height / 2 - 2.4;
            doc.roundedRect(cx, cy, cw, 4.8, 0.8, 0.8, 'FD');
            doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(cc[0]);
            doc.text(ROT[r.chip], cx + cw / 2, cy + 3.3, { align: 'center' });
          }
          if(r.rico){
            var fs = r.fs || 7, lh = fs * 0.3528 * 1.15, linhas = [];
            r.rico.forEach(function(p){
              doc.setFontSize(p[2] || fs); doc.setFont('helvetica', p[3] ? 'bold' : 'normal');
              doc.splitTextToSize(tx(p[0]), c.width - 2 * pad).forEach(function(t){ linhas.push([t, p[1], p[2] || fs, p[3]]); });
            });
            var alt = linhas.reduce(function(a, l){ return a + l[2] * 0.3528 * 1.15; }, 0);
            var y = c.y + (c.height - alt) / 2;
            linhas.forEach(function(l){
              var lhl = l[2] * 0.3528 * 1.15; y += lhl;
              doc.setFontSize(l[2]); doc.setFont('helvetica', l[3] ? 'bold' : 'normal'); doc.setTextColor(l[1] || '#101828');
              if(r.centro) doc.text(l[0], c.x + c.width / 2, y - lhl * 0.25, { align: 'center' });
              else doc.text(l[0], c.x + pad, y - lhl * 0.25);
            });
          }
        }
      });
      o.y = doc.lastAutoTable.finalY + 3;
    };
    o.nota = function(t){ o.par([[t]], 6.8, TXT2); };
    o.cabecalho();
    return o;
  }
  /* célula rica: texto para o cálculo da altura + trechos coloridos para o desenho */
  function rico(partes, opc){
    opc = opc || {};
    return Object.assign({ content: partes.map(function(p){ return tx(p[0]); }).join('\n'), rico: partes }, opc);
  }
  function notaCel(n){ return { content: fnota(n), cor: corNota(n), negrito: true, centro: true }; }
  function ocCel(lista){
    if(!lista.length) return rico([['Sem ocorrências', '#12B76A']]);
    return rico(lista.map(function(o){ return ['• ' + o[0], COR_OC[o[1]] || COR_OC.aten]; }));
  }

  /* ---------- referência dos parques ---------- */
  function paginaReferencia(o, L){
    o.novaPagina();
    o.h1('Referência de localização dos parques');
    o.par([['Distância = da marcação até a SUBESTAÇÃO do parque eólico. Até ' + NUCLEO + ' km = parque; de ' + NUCLEO + ' a ' + RAIO +
            ' km = área ACEITÁVEL (nota positiva e entra na média, mas com indicador); acima disso = fora. O intervalo 12:00–13:00 pré-assinalado pelo Sólides (sem GPS) não entra na análise de local. ' +
            'Batida a até 500 m da hospedagem (onde o carro da equipe ficou desligado entre 20h e 5h) é marcada como HOSPEDAGEM e nunca tem nota positiva. ' +
            'A nota do técnico é a média das marcações com local; marcação sem GPS usa a posição do carro da equipe no horário mais próximo.']], 8.5);
    o.espaco(1);
    var corpo = [];
    ordenarParques(L).forEach(function(p){
      var ls = L.filter(function(l){ return l.pq === p.pq && l.det; });
      var ult = ls.slice().sort(function(a, b){ return a.d < b.d ? 1 : -1; })[0];
      var d = ult ? ult.det : {};
      var placas = {}; ls.forEach(function(l){ if(l.det.placa) placas[l.det.placa] = 1; });
      var hl = ls.filter(function(l){ return l.det.hosp; }).sort(function(a, b){ return a.d < b.d ? 1 : -1; })[0];
      var amarelo = !Object.keys(placas).length || d.subest;
      var bg = amarelo ? '#FFFAEB' : null;
      corpo.push([{ content: p.pq, negrito: true, bg: bg }, { content: d.sub || '—', bg: bg }, { content: (d.subll || '—').replace(',', ', '), bg: bg, cor: '#175CD3' },
        hl ? rico([[hl.det.hosp], [hl.det.hll.replace(',', ', ') + (hl.det.hsub != null ? ' · ' + fkm(hl.det.hsub) + ' da subestação' : ''), '#175CD3']], { bg: bg }) : { content: '—', bg: bg },
        { content: Object.keys(placas).join(', ') || 'projeto futuro (sem carro na RD)', bg: bg }]);
    });
    o.tabela(['Parque (RDO)', 'Referência (subestação)', 'Coordenada', 'Hospedagem (pernoite do carro)', 'Carro (Frota)'], corpo, [36, 70, 38, 108, 25]);
    o.nota('Cada subestação foi conferida com o ponto onde a própria equipe mais bate no horário de trabalho. Linhas em amarelo: referência estimada pelas batidas (sem subestação) ou projeto sem carro na Reunião Diária.');
  }

  /* ---------- DIÁRIO ---------- */
  function diario(o, L, dia){
    var parques = ordenarParques(L);
    var cont = { ok:0, aten:0, div:0 }; L.forEach(function(l){ cont[l.sev]++; });
    var notas = L.map(function(l){ return l.nota; });
    o.h1('Conferência diária — ' + DIAS_LONGO[dt(dia).getDay()] + ', ' + dbr(dia));
    o.par([['Equipe de cada parque = técnicos listados no RDO do dia. Para cada um, as batidas do Sólides Ponto são comparadas com o horário do RDO.']]);
    o.espaco(2);
    o.kpis([[parques.length, 'parques com RDO', AZUL], [L.length, 'técnicos no RDO', AZUL], [cont.ok, 'OK', '#12B76A'],
            [cont.aten, 'atenção', '#F79009'], [cont.div, 'divergentes', '#F04438'],
            [fnota(media(notas)), 'nota média de localização', AZUL2], [L.reduce(function(a, l){ return a + nFora(l); }, 0), 'marcações fora do parque', '#F79009']]);
    o.h2('Resumo por parque');
    var corpo = parques.map(function(p){
      var lr = L.filter(function(l){ return l.pq === p.pq; }), cc = { ok:0, aten:0, div:0 };
      lr.forEach(function(l){ cc[l.sev]++; });
      var top = {};
      lr.forEach(function(l){ ocs(l).forEach(function(oc){
        if(oc[1] === 'info' || oc[1] === 'leve') return;
        var t = oc[0], k = t.indexOf('Em 2') === 0 ? t.split(' (')[0] : t.indexOf('Entrada') === 0 ? 'Entrada após início' :
          t.indexOf('Saída') === 0 ? 'Saída antes do fim' : t.indexOf('Ponto') === 0 ? 'Ponto além do RDO' :
          t.indexOf('fora do parque') > -1 ? 'Fora do parque' : t;
        top[k] = (top[k] || 0) + 1; }); });
      var topTxt = Object.keys(top).sort(function(a, b){ return top[b] - top[a]; }).slice(0, 3).map(function(k){ return k + ' (' + top[k] + ')'; }).join(', ') || '—';
      var cel = function(k){ return cc[k] ? { content: String(cc[k]), cor: COR[k][0], negrito: true } : ''; };
      return [p.cli, { content: p.pq, negrito: true }, lr[0].ri + '–' + lr[0].rf, String(lr.length), cel('ok'), cel('aten'), cel('div'),
              notaCel(media(lr.map(function(l){ return l.nota; }))),
              String(lr.reduce(function(a, l){ return a + nFora(l); }, 0) || ''), String(lr.reduce(function(a, l){ return a + (det(l).ns || 0); }, 0) || ''),
              tx(topTxt)];
    });
    o.tabela(['Cliente', 'Parque', 'Horário RDO', 'Equipe', 'OK', 'Atenção', 'Divergente', 'Nota\nlocal', 'Fora do\nparque', 'Sem\nlocal.', 'Principais ocorrências'],
             corpo, [22, 38, 21, 13, 10, 14, 17, 14, 15, 12, 101], { col: { 2:{halign:'center'}, 3:{halign:'center'}, 4:{halign:'center'}, 5:{halign:'center'}, 6:{halign:'center'}, 7:{halign:'center'}, 8:{halign:'center'}, 9:{halign:'center'} } });

    parques.forEach(function(p){
      var lr = L.filter(function(l){ return l.pq === p.pq; }).sort(function(a, b){ return a.nome.localeCompare(b.nome); });
      var d0 = det(lr[0]);
      o.novaPagina();
      o.h1(p.pq, '· ' + p.cli + ' · ' + dbr(dia));
      o.par([['RDO: expediente '], [lr[0].ri + ' às ' + lr[0].rf, true], [' · ' + lr.length + ' técnico(s) na equipe' + (d0.arq ? ' · arquivo ' + d0.arq : '')]]);
      if(d0.placa) o.par([['Carro da equipe: '], [d0.placa, true], [' (Reunião Diária)' + (d0.placak ? ' · no Kratos como ' + d0.placak + ' (placa divergente, confirmar)' : '')],
                          d0.rastr ? [' · rastreador Kratos: posições do dia carregadas'] : [' · rastreador Kratos: sem posições deste carro no dia', false, '#B54708']]);
      else o.par([['Carro da equipe: '], ['sem veículo na Reunião Diária -> projeto futuro (sem conferência pelo carro)', false, '#B54708']]);
      if(d0.sub) o.par([['Referência: '], [d0.sub, true], [d0.subest ? ' (estimada pelas batidas)' : '']]);
      if(d0.hosp) o.par([['Hospedagem (onde o carro pernoitou' + (d0.hdia && d0.hdia !== dia ? ' em ' + dbr(d0.hdia) : '') + '): '], [d0.hosp, true],
                         [d0.hsub != null ? ' · ' + fkm(d0.hsub) + ' da subestação' : '']]);
      else if(d0.placa) o.par([['Hospedagem: '], ['sem pernoite do carro no rastreador', false, '#98A2B3']]);
      o.espaco(2);
      var hd = function(hhmm, dist, fonte, cl){
        if(!hhmm) return rico([['--:--']], { centro: true });
        var cor = dist == null ? '#98A2B3' : (dist > RAIO * 1000 || cl === 'Hospedagem') ? '#B42318' : '#475467';
        var t = !fonte ? 'sem local.' : fkm(dist) + (fonte === 'c' ? ' (carro)' : '');
        var tag = { 'Hospedagem': 'HOSPED.', 'Trajeto/outro': 'trajeto', 'Parque': 'parque', 'Aceitável': 'aceitável' }[cl] || '';
        return rico([[hhmm], [t, cor, 6], [tag, cl === 'Aceitável' ? '#CA8504' : cor, 6, cl === 'Hospedagem']], { centro: true });
      };
      var corpo = lr.map(function(l){
        var d = det(l), dif = l.hp == null ? null : l.hp - l.hr;
        return [{ content: curto(l.nome), negrito: true }, { content: String(l.mat), centro: true },
                hd(l.ent, d.de, d.fe, d.ce), hd(l.sai, d.ds, d.fs, d.cs),
                { content: fh(l.hp), centro: true }, { content: fh(l.hr), centro: true }, { content: fh(dif), centro: true }, notaCel(l.nota),
                tx(d.loc || '—'), ocCel(ocs(l)), { content: ROT[l.sev], chip: l.sev }];
      });
      o.tabela(['Técnico', 'Mat.', 'Entrada\n(dist. subest.)', 'Saída\n(dist. subest.)', 'Horas\nponto', 'Horas\nRDO', 'Dif.', 'Nota\nlocal', 'Local da batida', 'Ocorrências', 'Situação'],
               corpo, [40, 10, 17, 17, 13, 13, 13, 13, 44, 70, 27], { minH: 9 });
      var conf = [];
      lr.forEach(function(l){ (det(l).conf || []).forEach(function(c){ conf.push([l, c]); }); });
      if(conf.length && d0.rastr){
        o.espaco(2);
        if(o.y > H - 45) o.novaPagina();
        o.h2('Conferência ponto × carro da equipe (rastreador Kratos)');
        o.par([['Cada marcação comparada com a posição do carro no mesmo horário: carro parado = posição exata; carro andando = registro mais próximo até 10 min. Alerta quando a batida com GPS fica a mais de 2 km do carro.']]);
        o.espaco(1);
        var CORW = { 'Hospedagem':'#B42318', 'Trajeto/outro':'#B54708', 'Parque':'#067647', 'Aceitável':'#CA8504' };
        var CORR = { n:'#98A2B3', i:'#175CD3', a:'#B54708', d:'#B42318', o:'#067647' };
        var corpo2 = conf.sort(function(a, b){ return a[0].nome.localeCompare(b[0].nome) || (a[1][0] < b[1][0] ? -1 : 1); }).map(function(x){
          var c = x[1];
          return [curto(x[0].nome), { content: c[0], centro: true }, { content: { g:'GPS do celular', c:'sem GPS -> carro' }[c[1]] || 'sem localização', centro: true },
                  { content: c[2] != null ? fkm(c[2]) : '—', centro: true }, { content: c[3] != null ? fkm(c[3]) : '—', centro: true },
                  { content: c[4] || '—', cor: CORW[c[4]] || '#98A2B3', negrito: true, centro: true }, { content: tx(c[5] || '—'), centro: true },
                  { content: c[6] != null ? fkm(c[6]) : '—', centro: true }, { content: tx(c[7]), cor: CORR[c[8]], negrito: true }];
        });
        o.tabela(['Técnico', 'Marcação', 'Localização da batida', 'Dist.\nsubestação', 'Dist.\nhospedagem', 'Onde', 'Carro (hora / ignição)', 'Batida ×\ncarro', 'Resultado'],
                 corpo2, [40, 16, 30, 19, 19, 23, 34, 18, 78]);
      }
      o.nota('Horas ponto = soma dos intervalos entrada/saída (sem o almoço). Horas RDO = início ao fim do expediente do RDO, menos 60 min de almoço quando passa de 6h. Diferença só aparece com batida completa.');
    });
    paginaReferencia(o, L);
  }

  /* ---------- SEMANAL / MENSAL ---------- */
  function periodo(o, L, ini, fim, tipo, rotulo){
    var datas = []; for(var d = ini; d <= fim; d = addDias(d, 1)) datas.push(d);
    var parques = ordenarParques(L);
    var cont = { ok:0, aten:0, div:0 }; L.forEach(function(l){ cont[l.sev]++; });
    var mats = {}; L.forEach(function(l){ mats[l.mat] = l.nome; });
    o.h1('Conferência ' + tipo + ' — ' + rotulo);
    o.par([['Cada célula é um técnico num dia em que ele estava no RDO daquele parque.']]);
    o.espaco(2);
    o.kpis([[parques.length, 'parques', AZUL], [Object.keys(mats).length, 'técnicos', AZUL], [L.length, 'técnico-dias no RDO', AZUL],
            [cont.ok, 'OK', '#12B76A'], [cont.aten, 'atenção', '#F79009'], [cont.div, 'divergentes', '#F04438'],
            [fnota(media(L.map(function(l){ return l.nota; }))), 'nota média de localização', AZUL2]]);
    o.h2('Resumo por parque');
    var horas = function(xs){ var c = xs.filter(function(l){ return l.hp != null; }); var hr = 0, hp = 0; c.forEach(function(l){ hr += l.hr; hp += l.hp; }); return [hr, hp]; };
    var corpo = parques.map(function(p){
      var xs = L.filter(function(l){ return l.pq === p.pq; }), cc = { ok:0, aten:0, div:0 }; xs.forEach(function(l){ cc[l.sev]++; });
      var dias = {}, tecs = {}; xs.forEach(function(l){ dias[l.d] = 1; tecs[l.mat] = 1; });
      var h = horas(xs);
      return [p.cli, { content: p.pq, negrito: true }, String(Object.keys(dias).length), String(Object.keys(tecs).length), String(xs.length),
              String(cc.ok), String(cc.aten), String(cc.div), xs.length ? Math.round(100 * cc.ok / xs.length) + '%' : '—',
              notaCel(media(xs.map(function(l){ return l.nota; }))), String(xs.reduce(function(a, l){ return a + nFora(l); }, 0) || ''),
              fh(h[0]), fh(h[1]), fh(h[1] - h[0])];
    });
    o.tabela(['Cliente', 'Parque', 'Dias com RDO', 'Técnicos', 'Técnico-dias', 'OK', 'Atenção', 'Divergente', '% OK', 'Nota\nlocal', 'Fora do\nparque', 'Horas RDO', 'Horas ponto', 'Diferença'],
             corpo, [22, 38, 18, 15, 18, 12, 15, 17, 13, 14, 15, 26, 26, 28], { centroDe: 2 });

    parques.forEach(function(p){
      var xsP = L.filter(function(l){ return l.pq === p.pq; });
      var ms = {}; xsP.forEach(function(l){ ms[l.mat] = l.nome; });
      var lista = Object.keys(ms).sort(function(a, b){ return ms[a].localeCompare(ms[b]); });
      o.novaPagina();
      o.h1(p.pq, '· ' + p.cli + ' · ' + rotulo);
      o.espaco(1);
      var cel = function(m, d){ return xsP.filter(function(l){ return l.mat === m && l.d === d; })[0]; };
      var outro = function(m, d){ var x = L.filter(function(l){ return l.mat === m && l.d === d && l.pq !== p.pq; })[0]; return x ? x.pq : null; };
      if(tipo === 'semanal'){
        var cab = ['Técnico', 'Mat.'].concat(datas.map(function(d){ return DIAS[dt(d).getDay()] + '\n' + ddmm(d); }))
                  .concat(['Dias\nRDO', 'Sem\nponto', 'Fora\nparque', 'Nota\nlocal', 'Horas\nRDO', 'Horas\nponto', 'Dif.']);
        var corpo = lista.map(function(m){
          var xs = [], lin = [{ content: curto(ms[m]), negrito: true }, { content: m, centro: true }];
          datas.forEach(function(d){
            var x = cel(m, d);
            if(x){
              xs.push(x);
              lin.push(x.falta ? { content: 'sem ponto', bg: COR[x.sev][1], cor: COR[x.sev][0], centro: true }
                : rico([[(x.ent || '--:--') + '–' + (x.sai || '--:--'), COR[x.sev][0]], ['nota ' + fnota(x.nota), corNota(x.nota), 6]], { bg: COR[x.sev][1], centro: true }));
            } else lin.push({ content: outro(m, d) || '—', cor: '#98A2B3', centro: true, fs: 6 });
          });
          var h = horas(xs);
          return lin.concat([String(xs.length), String(xs.filter(function(l){ return l.falta; }).length || ''),
                             String(xs.reduce(function(a, l){ return a + nFora(l); }, 0) || ''), notaCel(media(xs.map(function(l){ return l.nota; }))),
                             fh(h[0]), fh(h[1]), fh(h[1] - h[0])]);
        });
        var wd = Math.min(20, (LARG - 48 - 88) / datas.length);
        o.tabela(cab, corpo, [38, 10].concat(datas.map(function(){ return wd; })).concat([11, 11, 11, 12, 15, 15, 13]), { centroDe: 1, minH: 8 });
        o.nota('Célula colorida = dia no RDO deste parque (verde OK, amarelo atenção, vermelho divergente). Texto cinza = estava no RDO de outro parque. Horas comparadas só nos dias com batida completa.');
      } else {
        var corpo = lista.map(function(m){
          var xs = datas.map(function(d){ return cel(m, d); }).filter(Boolean);
          var n = function(pre){ return String(xs.filter(function(l){ return temOc(l, pre); }).length || ''); };
          var h = horas(xs), ok = xs.filter(function(l){ return l.sev === 'ok'; }).length;
          return [{ content: curto(ms[m]), negrito: true }, m, String(xs.length), n('Sem batida'), n('Batida sem'), n('Entrada'), n('Saída'), n('Ponto'), n('Batida ajustada'),
                  String(xs.reduce(function(a, l){ return a + nFora(l); }, 0) || ''), String(xs.reduce(function(a, l){ return a + (det(l).nc || 0); }, 0) || ''),
                  String(xs.reduce(function(a, l){ return a + (det(l).ns || 0); }, 0) || ''), notaCel(media(xs.map(function(l){ return l.nota; }))),
                  fh(h[0]), fh(h[1]), fh(h[1] - h[0]), Math.round(100 * ok / xs.length) + '%'];
        });
        o.tabela(['Técnico', 'Mat.', 'Dias\nRDO', 'Sem\nponto', 'Sem\nsaída', 'Entrada\ntarde', 'Saída\ncedo', 'Além do\nRDO', 'Ajuste\nmanual', 'Fora do\nparque', 'Pelo\ncarro', 'Sem\nlocal.', 'Nota\nlocal', 'Horas\nRDO', 'Horas\nponto', 'Dif.', '% OK'],
                 corpo, [44, 10, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 20, 20, 16, 13], { centroDe: 1 });
        /* faixa do mês */
        if(o.y + 8 + lista.length * 4.4 > H - 14) o.novaPagina();
        o.doc.setFont('helvetica', 'bold'); o.doc.setFontSize(8); o.doc.setTextColor('#101828'); o.doc.text('Dia a dia no período', M, o.y + 4); o.y += 6;
        var faixa = lista.map(function(m){
          return [curto(ms[m]), m].concat(datas.map(function(d){
            var x = cel(m, d); if(x) return { content: '', bg: COR[x.sev][0] };
            return { content: '', bg: outro(m, d) ? LINHA : '#FFFFFF' };
          }));
        });
        var w = (LARG - 64) / datas.length;
        o.tabela(['', ''].concat(datas.map(function(d){ return String(Number(d.slice(8))); })), faixa,
                 [52, 12].concat(datas.map(function(){ return w; })), { fs: 6, pad: 0.4, centroDe: 1 });
        o.nota('Verde OK · amarelo atenção · vermelho divergente · cinza = em RDO de outro parque · branco = fora do RDO. Horas comparadas só nos dias com batida completa.');
      }
    });
    paginaReferencia(o, L);
  }

  /* ---------- entrada ---------- */
  function gerar(L, ini, fim){
    if(!L.length) return Promise.reject(new Error('vazio'));
    return LIBS.reduce(function(p, src){ return p.then(function(){ return carregar(src); }); }, Promise.resolve())
      .then(function(){ return logo(); })
      .then(function(img){
        var nd = Math.round((dt(fim) - dt(ini)) / 86400000) + 1, o, nome;
        if(nd === 1){
          o = Doc('Diário', 'Dia ' + dbr(ini), img); diario(o, L, ini); nome = 'DIARIO_' + ini;
        } else {
          var tipo = nd <= 7 ? 'semanal' : 'mensal';
          var mesInteiro = ini.slice(8) === '01' && addDias(fim, 1).slice(8) === '01' && ini.slice(0, 7) === fim.slice(0, 7);
          var rotulo = mesInteiro ? MESES[Number(ini.slice(5, 7)) - 1] + ' de ' + ini.slice(0, 4)
                     : (tipo === 'semanal' ? 'semana de ' : '') + ddmm(ini) + ' a ' + dbr(fim);
          o = Doc(tipo.charAt(0).toUpperCase() + tipo.slice(1), rotulo, img); periodo(o, L, ini, fim, tipo, rotulo);
          nome = tipo.toUpperCase() + '_' + ini + '_a_' + fim;
        }
        o.rodapes();
        o.doc.save('Conferencia_Ponto_RDO_' + nome + '.pdf');
      });
  }
  return { gerar: gerar };
})();
