/* ============================================================================
   MÓDULOS DO MENU
   Este é o único arquivo que você precisa editar para acrescentar uma opção.

   COMO ADICIONAR UMA OPÇÃO NOVA
   1. Coloque o arquivo .html dentro da pasta  modulos/
      (use modulos/_MODELO.html como ponto de partida, se quiser)
   2. Copie um bloco { ... } abaixo, cole antes do  ];  e ajuste os campos.
   3. Salve. Não precisa mexer no index.html.

   CAMPOS
     cod        3 letras que aparecem no canto do card. Serve como etiqueta curta.
     nome       Título do card.
     desc       Uma linha explicando o que a pessoa faz ali.
     url        Caminho do arquivo. Relativo à pasta do portal:
                  'modulos/nome-do-arquivo.html'
                Também aceita endereço completo (https://...).
     perfis     Quem enxerga o card. Perfis: ADMIN, SUPERVISOR, DIRETORIA, USUARIO.
                O perfil não separa telas, e sim o que se pode ALTERAR dentro
                delas: em Projetos em Andamento, só ADMIN e SUPERVISOR criam
                e editam. Todo mundo enxerga os módulos.
     novaAba    false = abre na mesma aba (padrão daqui; o módulo tem botão de
                        voltar para o portal)
                true  = abre em outra aba
     icone      Ícone do Font Awesome 6 (grátis). Escolha em fontawesome.com/icons
                e copie a classe, ex.: 'fas fa-boxes-stacked'. Se omitir, vem um cubo.
     cor        Cor do card em hexadecimal. Pinta a borda de cima, o ícone e o "Abrir".
                Se omitir, fica azul.
     matriculas (opcional) Só essas matrículas enxergam o card, além da regra de
                perfis. Serve para módulo em teste. Tire a linha para liberar.
   ============================================================================ */

const MODULOS = [

  {
    cod:      'MSG',
    nome:     'Mensagens e Avisos',
    desc:     'Disponibilidade dos técnicos e mensagens no WhatsApp',
    url:      'modulos/mensagens-avisos.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    novaAba:  false,
    icone:    'fas fa-comments',
    cor:      '#1f9d55'
  },

  {
    cod:      'SOL',
    nome:     'Solicitação de Materiais',
    desc:     'Solicitar, separar, enviar e confirmar entrega',
    url:      'modulos/solicitacao-materiais.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    novaAba:  false,
    icone:    'fas fa-boxes-stacked',
    cor:      '#c26a12'
  },

  {
    cod:      'ASS',
    nome:     'Assinaturas de Requisições',
    desc:     'Logística confere e valida as assinaturas enviadas pelos técnicos',
    url:      'modulos/assinaturas-requisicoes.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    novaAba:  false,
    icone:    'fas fa-file-signature',
    cor:      '#7c3aed'
  },

  {
    cod:      'SUP',
    nome:     'Supervisão de Campo',
    desc:     'Status dos RDOs e projetos em andamento',
    url:      'modulos/supervisao-campo.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    novaAba:  false,
    icone:    'fas fa-helmet-safety',
    cor:      '#0e7c7b'
  },

  {
    cod:      'FRT',
    nome:     'Frota',
    desc:     'Gestão de atividades: plano de ação e rotina semanal da frota',
    url:      'modulos/frota.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    novaAba:  false,
    icone:    'fas fa-car-side',
    cor:      '#0b5c7a'
  },

  {
    cod:      'FRQ',
    nome:     'Frequência e Assiduidade',
    desc:     'Ponto Sólides × RDO: faltas, atrasos, horas e onde as batidas foram feitas',
    url:      'modulos/frequencia-assiduidade.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA'],
    // EM TESTE: só o Robson até segunda 14/12/2026; dali em diante libera para os perfis acima
    matriculas: (Date.now() < Date.parse('2026-12-14T00:00:00-03:00')) ? ['166'] : undefined,
    novaAba:  false,
    icone:    'fas fa-user-clock',
    cor:      '#2b7fd0'
  },

  {
    cod:      'MOB',
    nome:     'Mobilização de Equipes',
    desc:     'Do pedido até a equipe no parque: cada setor marca a sua parte',
    url:      'modulos/mobilizacao.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    // EM TESTE: só quem está em MOB_TESTE_MATRICULAS (config/config.js); lista vazia = todos
    matriculas: (typeof MOB_TESTE_MATRICULAS !== 'undefined' && MOB_TESTE_MATRICULAS.length) ? MOB_TESTE_MATRICULAS : undefined,
    novaAba:  false,
    icone:    'fas fa-people-arrows',
    cor:      '#0f8a8a'
  },

  {
    cod:      'CHM',
    nome:     'Chamados TI/DEV',
    desc:     'Peça suporte de TI ou uma melhoria/correção nos sistemas',
    url:      'modulos/chamados.html',
    perfis:   ['ADMIN','SUPERVISOR','DIRETORIA','USUARIO'],
    novaAba:  false,
    icone:    'fas fa-headset',
    cor:      '#4f46e5'
  }

  /* ---------------------------------------------------------------------------
     MODELO — descomente e ajuste para criar a próxima opção.
     Atenção à vírgula: todo bloco precisa de uma vírgula depois do  }  ,
     menos o último da lista.

  ,{
    cod:      'XXX',
    nome:     'Nome do módulo',
    desc:     'O que a pessoa resolve aqui, em uma linha',
    url:      'modulos/arquivo.html',
    perfis:   ['ADMIN','SUPERVISOR'],
    novaAba:  true,
    icone:    'fas fa-list-check',
    cor:      '#0e7c7b'
  }
  --------------------------------------------------------------------------- */

];
