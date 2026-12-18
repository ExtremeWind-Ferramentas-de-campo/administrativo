/* ===========================================================================
   GUARDIÃO DAS PROPRIEDADES — protocolo de segurança do login
   ---------------------------------------------------------------------------
   Por que existe: em 18/12/2026 uma função temporária rodada no editor gravou
   uma chave com setProperties(..., true), o que APAGA todas as outras. Foram
   junto o PEPPER (sem ele nenhuma senha nem sessão confere: o portal caiu
   para todos), as planilhas (ID_*) e as chaves do Dropbox. O PEPPER é
   sorteado e não existe em nenhum outro lugar, então não houve como trazer de
   volta: todas as senhas tiveram de voltar para o CPF.

   Como protege (3 camadas, nenhuma depende da outra):

   1. CÓPIA FORA DO ALCANCE DO ERRO. Cada propriedade de configuração é copiada
      para as Propriedades do DOCUMENTO (a planilha ligada a este script). É
      outro cofre: setProperties(..., true) e deleteAllProperties() nas
      Propriedades do SCRIPT não tocam nele.

   2. CONSERTO NA HORA DO LOGIN. hash_() (Código.gs) pede o PEPPER a
      pepperSeguro_(). Se o PEPPER sumiu, ele volta da cópia no mesmo pedido:
      ninguém vê erro.

   3. VIGIA A CADA 5 MINUTOS. guardiaoVerificar() (gatilho) devolve qualquer
      propriedade de configuração que tenha sumido e atualiza a cópia das que
      mudaram de valor. Se o PEPPER foi TROCADO (não só apagado), devolve o
      original: um PEPPER novo invalidaria todas as senhas.

   Tudo o que o vigia faz fica na aba LOG, ação GUARDIAO.

   Regras para quem mexe neste projeto (estão também no LEIA-ME):
     - NUNCA use setProperties(obj, true) nem deleteAllProperties().
       Para gravar uma chave: setProperty('CHAVE', valor).
     - Para apagar DE PROPÓSITO uma configuração: apague nas propriedades e
       rode guardiaoEsquecer('CHAVE'). Sem isso o vigia a devolve.
     - Trocar o PEPPER de propósito: só com guardiaoTrocarPepper_DESTROI_SENHAS().

   Instalar: rode guardiaoInstalar() uma vez (cria a cópia e o gatilho).
   Conferir: guardiaoStatus() — lista só NOMES, nunca valores.
   Testar:   guardiaoAutoteste() — apaga e devolve uma chave de teste.
   =========================================================================== */

const GUARDIAO = {
  PREFIXO: 'GUARDIAO__',              // nome da cópia nas Propriedades do Documento
  IMPRESSAO_PEPPER: 'GUARDIAO_PEPPER_SHA',
  MINUTOS: 5,
  // Só configuração entra no guardião. Filas, contadores e "última leitura"
  // (que o próprio código cria e apaga o tempo todo) ficam de fora.
  CONFIG: /^(PEPPER$|ID_|ABA_|DROPBOX_|ZAPI_|ZAPSIGN_|ONBOARD_|DIR_|DIRW_|DBX_|URL_|LINK_|RD_API_URL$|MINIMASTER_COL_|ZAP_DOWN_SEGREDO$|ZAP_DOWN_URL_APP$|AVAL_.*_DROPBOX$|.*_PASTA$)/
};

function guardiaoEhConfig_(chave) { return GUARDIAO.CONFIG.test(chave); }

function guardiaoCofre_() {
  const doc = PropertiesService.getDocumentProperties();
  if (!doc) throw new Error('Guardião: este script não está ligado a uma planilha (sem Propriedades do Documento).');
  return doc;
}

function guardiaoSha_(texto) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(texto), Utilities.Charset.UTF_8)
    .map(function (b) { return ((b < 0 ? b + 256 : b).toString(16)).padStart(2, '0'); }).join('');
}

function guardiaoLog_(resultado, detalhe) {
  if (typeof registrar_ === 'function') registrar_('', 'GUARDIAO', resultado, detalhe);
  Logger.log('GUARDIÃO ' + resultado + ': ' + detalhe);
}

/** Lê uma propriedade protegida; se sumiu, devolve da cópia e já regrava. */
function lerProtegida_(chave) {
  const props = PropertiesService.getScriptProperties();
  const v = props.getProperty(chave);
  if (v) return v;
  const copia = guardiaoCofre_().getProperty(GUARDIAO.PREFIXO + chave);
  if (!copia) return null;
  props.setProperty(chave, copia);
  guardiaoLog_('RESTAURADO', chave + ' tinha sumido e voltou da cópia (na hora do uso)');
  return copia;
}

/** Usado por hash_(): o login nunca cai por falta do PEPPER se houver cópia. */
function pepperSeguro_() {
  const p = lerProtegida_('PEPPER');
  if (!p) throw new Error('PEPPER não configurado e sem cópia no guardião. Rode definirPepper().');
  return p;
}

/** definirPepper() consulta isto: com cópia guardada, não cria um novo. */
function guardiaoTemCopiaPepper_() {
  return !!guardiaoCofre_().getProperty(GUARDIAO.PREFIXO + 'PEPPER');
}

/** Gatilho a cada 5 min. Devolve o que sumiu e atualiza a cópia do que mudou. */
function guardiaoVerificar() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const cofre = guardiaoCofre_();
    const atuais = props.getProperties();
    const copias = cofre.getProperties();
    const devolver = {}, atualizar = {};

    // 1) o que tem cópia e sumiu volta
    Object.keys(copias).forEach(function (k) {
      if (k.indexOf(GUARDIAO.PREFIXO) !== 0) return;
      const chave = k.slice(GUARDIAO.PREFIXO.length);
      if (!atuais[chave]) devolver[chave] = copias[k];
    });

    // 2) PEPPER trocado: o original manda (trocar destrói todas as senhas)
    const pepperCopia = copias[GUARDIAO.PREFIXO + 'PEPPER'];
    if (pepperCopia && atuais.PEPPER && atuais.PEPPER !== pepperCopia) {
      devolver.PEPPER = pepperCopia;
      guardiaoLog_('ALERTA', 'PEPPER foi trocado; voltei o original. Troca de propósito só com guardiaoTrocarPepper_DESTROI_SENHAS().');
    }

    // 3) configuração nova ou com valor novo entra na cópia (PEPPER só se ainda não tem)
    Object.keys(atuais).forEach(function (chave) {
      if (!guardiaoEhConfig_(chave) || !atuais[chave]) return;
      if (chave === 'PEPPER' && pepperCopia) return;
      if (copias[GUARDIAO.PREFIXO + chave] !== atuais[chave]) atualizar[GUARDIAO.PREFIXO + chave] = atuais[chave];
    });

    const nDev = Object.keys(devolver).length;
    if (nDev) {
      props.setProperties(devolver);           // sem "true": não apaga nada
      guardiaoLog_(nDev >= 3 ? 'ALERTA' : 'RESTAURADO',
        nDev + ' propriedade(s) tinham sumido e voltaram: ' + Object.keys(devolver).join(', '));
    }
    if (devolver.PEPPER || atualizar[GUARDIAO.PREFIXO + 'PEPPER']) {
      atualizar[GUARDIAO.IMPRESSAO_PEPPER] = guardiaoSha_(devolver.PEPPER || atuais.PEPPER);
    }
    if (Object.keys(atualizar).length) cofre.setProperties(atualizar);
  } finally {
    trava.releaseLock();
  }
}

/** Rode uma vez: faz a primeira cópia e cria o gatilho de 5 minutos. */
function guardiaoInstalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'guardiaoVerificar') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('guardiaoVerificar').timeBased().everyMinutes(GUARDIAO.MINUTOS).create();
  guardiaoVerificar();
  guardiaoStatus();
}

/** Mostra só NOMES (nunca valores): o que está protegido e o que falta. */
function guardiaoStatus() {
  const atuais = PropertiesService.getScriptProperties().getProperties();
  const copias = guardiaoCofre_().getProperties();
  const protegidas = Object.keys(copias).filter(function (k) { return k.indexOf(GUARDIAO.PREFIXO) === 0; })
    .map(function (k) { return k.slice(GUARDIAO.PREFIXO.length); }).sort();
  const faltando = protegidas.filter(function (k) { return !atuais[k]; });
  const semCopia = Object.keys(atuais).filter(function (k) { return guardiaoEhConfig_(k) && protegidas.indexOf(k) < 0; });
  const gatilho = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'guardiaoVerificar'; });
  const pepperOk = !!(atuais.PEPPER && copias[GUARDIAO.IMPRESSAO_PEPPER] === guardiaoSha_(atuais.PEPPER));
  const r = { protegidas: protegidas.length, faltando: faltando, semCopia: semCopia, gatilho: gatilho, pepperConfere: pepperOk };
  Logger.log('Protegidas (' + protegidas.length + '): ' + protegidas.join(', '));
  Logger.log('Faltando agora: ' + (faltando.join(', ') || 'nenhuma') +
             ' | sem cópia: ' + (semCopia.join(', ') || 'nenhuma') +
             ' | gatilho de ' + GUARDIAO.MINUTOS + ' min: ' + (gatilho ? 'SIM' : 'NÃO') +
             ' | PEPPER confere com a cópia: ' + (pepperOk ? 'SIM' : 'NÃO'));
  return r;
}

/** Apagou uma configuração DE PROPÓSITO? Rode isto, senão o vigia a devolve. */
function guardiaoEsquecer(chave) {
  if (!chave) throw new Error('Informe a chave: guardiaoEsquecer("NOME")');
  if (chave === 'PEPPER') throw new Error('O PEPPER não se esquece. Use guardiaoTrocarPepper_DESTROI_SENHAS().');
  guardiaoCofre_().deleteProperty(GUARDIAO.PREFIXO + chave);
  guardiaoLog_('OK', 'cópia de ' + chave + ' apagada a pedido');
}

/** Troca DE PROPÓSITO o PEPPER. Todas as senhas e sessões deixam de valer. */
function guardiaoTrocarPepper_DESTROI_SENHAS() {
  const novo = gerarAleatorio_(32);
  PropertiesService.getScriptProperties().setProperty('PEPPER', novo);
  const c = {};
  c[GUARDIAO.PREFIXO + 'PEPPER'] = novo;
  c[GUARDIAO.IMPRESSAO_PEPPER] = guardiaoSha_(novo);
  guardiaoCofre_().setProperties(c);
  guardiaoLog_('ALERTA', 'PEPPER trocado de propósito: todas as senhas precisam ser refeitas');
}

/** Prova que funciona sem arriscar nada de verdade: usa a chave ID_TESTE_GUARDIAO. */
function guardiaoAutoteste() {
  const props = PropertiesService.getScriptProperties(), cofre = guardiaoCofre_();
  const k = 'ID_TESTE_GUARDIAO', v = 'teste-' + Date.now();
  const ok = [];
  try {
    props.setProperty(k, v);
    guardiaoVerificar();
    ok.push(['cópia criada', cofre.getProperty(GUARDIAO.PREFIXO + k) === v]);

    props.deleteProperty(k);                                   // simula o apagão
    ok.push(['leitura na hora devolve', lerProtegida_(k) === v && props.getProperty(k) === v]);

    props.deleteProperty(k);
    guardiaoVerificar();
    ok.push(['vigia devolve', props.getProperty(k) === v]);
  } finally {
    props.deleteProperty(k);
    cofre.deleteProperty(GUARDIAO.PREFIXO + k);
  }
  const passou = ok.every(function (x) { return x[1]; });
  Logger.log(ok.map(function (x) { return (x[1] ? 'OK   ' : 'FALHOU ') + x[0]; }).join('\n'));
  Logger.log(passou ? 'AUTOTESTE PASSOU' : 'AUTOTESTE FALHOU');
  return passou;
}
