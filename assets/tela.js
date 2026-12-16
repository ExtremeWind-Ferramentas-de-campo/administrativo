/* ============================================================================
   TELA À VISTA
   Os timers que buscam dados no Apps Script só rodam com a tela à vista.

   document.hidden não basta: dentro do Painel Geral o portal é um iframe que
   fica escondido (display:none) quando a pessoa troca de aba no Painel, e ali
   document.hidden continua false e o tamanho da janela não muda. Quem percebe
   é o IntersectionObserver: com o iframe escondido, a página deixa de cruzar a
   tela (conferido no Chrome em 16/12/2026). Até ele responder, ou em navegador
   sem ele, conta como visível: na dúvida, atualiza como antes.

   Carregue antes dos scripts que usam telaVisivel() ou aoVoltarATela(),
   inclusive antes de assets/notificacoes.js.
   ============================================================================ */

var telaNoVisor = true;
var ouvintesDaTela = [];

function telaVisivel(){
  return !document.hidden && telaNoVisor;
}

/* Chama fn quando a tela volta a ficar à vista: a aba do navegador ou a aba do Painel. */
function aoVoltarATela(fn){
  ouvintesDaTela.push(fn);
}

(function vigiarTela(){
  var estava = telaVisivel();
  function conferir(){
    var agora = telaVisivel();
    if(agora && !estava) ouvintesDaTela.forEach(function(fn){ fn(); });
    estava = agora;
  }
  document.addEventListener('visibilitychange', conferir);
  if(window.parent !== window && 'IntersectionObserver' in window){
    new IntersectionObserver(function(registros){
      telaNoVisor = registros[registros.length - 1].isIntersecting;
      conferir();
    }).observe(document.documentElement);
  }
})();
