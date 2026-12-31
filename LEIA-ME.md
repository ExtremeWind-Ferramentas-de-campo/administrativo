# Portal Administrativo — Extreme Wind

## O que tem na pasta

```
portal/
├── index.html                          tela de login + menu
├── assets/base.css, base.js            estilo e funções comuns dos módulos
├── logo-ew.png / icon-192.png          marca
├── config/
│   ├── config.js                       MODO_DEMO, API_URL e campos do perfil
│   └── modulos.js                      ← as opções do menu ficam aqui
├── modulos/
│   ├── solicitacao-materiais.html      quadro do almoxarifado
│   └── _MODELO.html                    modelo em branco para módulos novos
└── apps-script/
    ├── Codigo.gs                       login, senha, perfil
    ├── Materiais.gs                    dados do quadro de materiais
    └── SupervisaoCampo.gs              projetos e leitura do RDO
```

---

## Cadastrar quem vai usar o portal

Recarregue a planilha depois de colar o `Codigo.gs`: aparece um menu **Portal**
na barra de cima.

- **Portal > Cadastrar pessoa** — pede tudo num campo só, separado por ponto e
  vírgula. Ao terminar, mostra a senha do primeiro acesso.
- **Portal > Resetar senha de alguém** — devolve a senha para o CPF.
- **Portal > Ver usuários cadastrados** — lista quem existe e quem ainda não
  trocou a senha.

O cadastro pede só **matrícula, CPF e email**. Nome, setor e cargo a própria
pessoa preenche no primeiro acesso — o portal abre "Meus dados" sozinho e não
deixa passar sem completar. Depois de preenchidos, esses campos travam: só o
setor administrativo altera. Assim ninguém troca o próprio setor depois.

**A senha do primeiro acesso é sempre o CPF, só os números**, sem ponto e sem
traço. No primeiro login o sistema obriga a criar uma senha pessoal.

As senhas do modo demonstração do site (`Torre2026`, por exemplo) só existiam no
navegador. No servidor elas não valem.

---

## Login único com o Painel Geral

O portal também abre dentro do **Painel Geral** (repositório
`extreme-wind-app-mobile`, item *Portal Administrativo*), no site e no app.
Lá dentro, os dois logins são um só:

- Quem está logado no Painel entra no portal sozinho, sem digitar nada.
- O formulário de matrícula e senha não aparece, e os botões *Sair* e
  *Trocar senha* do portal ficam escondidos. Quem manda é o login do Painel.
- **Sair do Painel encerra o portal** também.
- Se outra pessoa entrar no Painel no mesmo aparelho, o portal troca de sessão.
- Quem entra pelo Painel e **não tem cadastro no portal é cadastrado na hora**,
  com nome e função do Painel e perfil **USUARIO**. Para dar ADMIN, SUPERVISOR
  ou DIRETORIA, mude a coluna `perfil` na aba USUARIOS. Essa pessoa não tem
  senha do portal; se precisar entrar fora do Painel, use
  *Portal > Resetar senha de alguém*.
- Visitante do Painel (código de visita) não entra no portal.

Como funciona: o portal pede ao Painel o token de login e manda para a ação
`sessaoExterna` (`Codigo.gs`). O Apps Script confere o token no servidor de
login do Painel (`URL_LOGIN_SITE`) e usa a **matrícula que aquele servidor
devolve** — nunca uma matrícula informada pelo navegador.

**Requisito:** a ação `sessao` do servidor de login do Painel precisa devolver
`matricula`. Se não devolver, o portal mostra "Login único indisponível" e a
aba LOG registra `SESSAO_EXTERNA … site sem matrícula; campos: …` com o que
veio.

Ao publicar o `Codigo.gs`, o Google pede autorização nova ("conectar a um
serviço externo"), porque o portal passa a consultar o servidor do Painel.

Fora do Painel (abrindo o endereço do portal direto), nada muda: matrícula e
senha do portal.

---

## Supervisão de Campo

Duas telas dentro do módulo:

**Projetos em Andamento** — parque, cliente, tipo de reparo, início, situação,
supervisor responsável, turbinas com suas blades e a lista de técnicos. Cria e edita: **ADMIN e
SUPERVISOR**. DIRETORIA e USUARIO apenas visualizam — e a recusa é feita no
Apps Script, não só escondendo o botão.

Os cards são pintados pela **cor do cliente**, a mesma do Status RDO
(`corDoCliente`, em `assets/base.js`). A legenda aparece quando há mais de um
cliente na tela.

### Nenhum campo é obrigatório

Nada no formulário de projeto barra o salvamento. A versão anterior exigia que
todo técnico viesse da lista da MINI MASTER, para trazer a matrícula junto.
Quando a MINI MASTER não carrega, nenhuma sugestão aparece, a matrícula fica
sempre vazia e o projeto vira **impossível de salvar** — o supervisor digita o
nome certo e continua levando alerta, sem pista do motivo.

Card pela metade é problema menor que card que não nasce. Os avisos continuam
existindo: ao salvar, um recado lista o que ficou pendente (sem parque, técnico
sem matrícula, concluído sem data de fim) e o card pode ser completado depois.

Se as sugestões de técnico não aparecerem, o problema está na MINI MASTER, não
no formulário — rode `verConfiguracao()` e veja quantos técnicos ele lê.

### Filtros da tela de projetos

Cliente, supervisor, situação e período. Cliente e supervisor são montados a
partir dos projetos que existem — filtro que oferece opção sem resultado só
frustra.

O **período** usa **sobreposição**, não a data de um campo só: o projeto entra
se o intervalo dele tocar o intervalo pedido. Isso responde às três perguntas de
uma vez — começou depois de X, terminou antes de Y, esteve ativo entre X e Y.
Projeto em andamento conta como aberto até hoje; projeto sem nenhuma data some
quando há filtro de período.

### Supervisor do projeto

**Um supervisor por projeto** — o campo designa o responsável, não monta equipe.
A lista vem das **contas com perfil SUPERVISOR** na aba `USUARIOS`, com status
diferente de `INATIVO`. Escolher na lista preenche a matrícula ao lado; nome
digitado sem escolher é recusado, porque sem a matrícula o filtro por supervisor
não encontraria o projeto depois.

**Status RDO** — só leitura da planilha do RDO. Mostra, para a data escolhida,
quais projetos em andamento já têm relatório e quais faltam. Filtra por
`Data_exp`, cliente e parque. Clicar no card abre o `Link_PDF`.

Sábado e domingo aparecem como **"não obrigatório"**: o relatório pode existir,
mas a falta não é cobrada.

### O casamento é pelo nome do parque

A cobrança compara o parque do projeto com a coluna `Parque` do RDO, usando a
célula inteira.

**O parque é digitado pelo supervisor, em texto livre.** O projeto nasce antes
do primeiro RDO, então não dá para escolher de uma lista tirada do RDO: no dia
do cadastro aquele parque ainda não existe lá.

O preço disso é que a grafia passa a depender de quem digita. "SANTO AGOSTINHO
1", "Santo Agostinho 01" e "STO AGOSTINHO 1" são três parques diferentes para o
Status RDO — o projeto vai constar como **sem relatório para sempre**. Escreva
exatamente como aparece na coluna `Parque` do RDO. Para ver a grafia real, use
**Portal > Conferir colunas do RDO**.

**Parque e equipe andam juntos, de propósito.** O número no fim
("SANTO AGOSTINHO 1") é a equipe, mas o casamento usa a célula inteira como um
rótulo só. Separar exigia adivinhar onde termina o nome do parque, e o resultado
saía inconsistente: "OITIS 1" ficava inteiro enquanto "SÃO FERNANDO 1" era
dividido. Mantendo junto, os dois lados usam exatamente o mesmo texto e cada
dupla parque+equipe vira uma linha própria na cobrança.

Por isso **não existe mais campo "número da equipe"** no cadastro: ele já estava
dentro do nome do parque, e ter os dois só criava chance de divergir.

### Tipo de reparo e data de finalização

O **tipo de reparo** vem da planilha **Banco de inputs**, aba `ATV POR HR`. Só
entram na lista as linhas em que a coluna `Atividade obrigatória` está como
`Não` — atividade obrigatória é rotina de todo dia, não é o reparo que define o
projeto. O campo filtra enquanto se digita, mas continua aceitando texto livre:
se a planilha estiver fora do ar, o cadastro não trava.

As colunas são achadas pelo cabeçalho, ignorando maiúsculas e acentos. Se o
cabeçalho mudar, acrescente o nome novo em `COLUNAS_INPUTS`, no
`SupervisaoCampo.gs`.

A situação **Concluído** exige a **data de finalização**, e a data não pode ser
anterior ao início. Enquanto o projeto está em andamento o campo fica escondido
e a data é apagada — assim não sobra data de fim em projeto que ainda roda.

### Turbinas e blades

Cada turbina carrega as **próprias 3 blades**, e não uma lista solta: com duas
turbinas no mesmo projeto, blade fora do bloco deixaria de dizer a qual turbina
pertence. As 3 caixas são opcionais — preencha só as que interessam. Bloco de
turbina aberto e deixado sem nome some sozinho ao salvar.

O check **"Projeto sem turbina"** distingue "não tem turbina" de "ninguém
preencheu" na aba SUPERVISORES — vale marcar, mas não é obrigatório:
sem ele, "ninguém preencheu" e "não tem turbina" ficariam indistinguíveis na
aba SUPERVISORES. Marcar o check esconde os blocos mas **não apaga** o que já
foi digitado — desmarcar traz de volta.

**Sem turbina não quer dizer sem blade.** Serviço em solo é blade já desmontada,
então marcar o check abre uma lista de blades soltas, com quantas linhas forem
precisas. Não são 3 caixas fixas como no bloco de turbina, onde as 3 são as pás
daquela máquina — aqui pode ser uma blade só, ou várias de turbinas diferentes
que chegaram juntas. A lista é opcional: projeto sem turbina e sem blade salva.

### Status RD EHS

Mesma mecânica do Status RDO: filtros de data, cliente e parque, cobrança dos
projetos em andamento e card que abre o PDF.

**De onde vem:** aba `Reports EHS` da **mesma planilha do RDO** (`ID_RDO`). É a
aba que o app de campo grava desde que o report saiu do construtor de
formulários (`ReportEHS.gs` no backend do RDO). Nenhuma propriedade nova.

As propriedades antigas `ID_EHS` e `ABA_EHS` são **ignoradas** de propósito:
apontam para a planilha velha e, se valessem, a tela mostraria os reportes
antigos sem dar erro. Pode apagá-las. Para mudar só o nome da aba, use
`ABA_EHS_REPORTS` ou **Portal > Configurar aba do EHS**.

Colunas usadas: `Data`, `Parque`, `Link_PDF` (essenciais), `Cliente`,
`Matricula_login`, `Supervisor`, `Recebido_em`. As colunas das perguntas do
formulário, que vêm depois, não são lidas.

O app grava **um report por matrícula por dia**, então o mesmo parque pode ter
mais de um. Qualquer um satisfaz a cobrança; o card lista todos que enviaram e
o botão abre o PDF do primeiro. A lista de baixo mostra cada report.

O casamento continua pelo nome do parque. Como o app pré-preenche o parque pela
aba `SUPERVISORES` (que é espelho dos projetos daqui), a grafia tende a bater
sozinha — só diverge se o técnico estiver sem projeto e escolher outro parque.

Diagnóstico: **Portal > Conferir colunas do EHS**.

### Espelho na aba SUPERVISORES

Os projetos **em andamento** são copiados para a aba `SUPERVISORES` da planilha
**Banco de inputs**, **uma linha por projeto**: `SUPERVISOR`, `CLIENTE`,
`PARQUE`, `TIPO DE REPARO`, `MATRICULA` (todas as matrículas dos técnicos numa
célula só, separadas por vírgula), `TURBINA` e `BLADE`.

`TURBINA` traz os nomes separados por vírgula, ou o texto `Sem turbina` quando o
projeto está marcado assim.

`BLADE` traz `nome da turbina: blade, blade, blade`, com ` | ` entre turbinas — o
prefixo aparece sempre, mesmo com uma turbina só, para a coluna não ter dois
formatos. Em projeto **sem turbina** a coluna traz as blades soltas em lista
crua, sem prefixo: não há turbina para nomear, e `TURBINA` já diz `Sem turbina`.

`TURBINA` e `BLADE` são **opcionais**: se esses cabeçalhos não existirem na aba,
o espelho grava as outras cinco colunas normalmente em vez de falhar inteiro.

Acontece sozinho **a cada gravação de projeto** no portal. Também dá para forçar
em **Portal > Atualizar aba SUPERVISORES**.

**É espelho, não base.** A aba é reescrita da linha 2 para baixo a cada
gravação: o que for digitado ali à mão não volta para o portal e se perde na
próxima gravação. A linha 1 (cabeçalho) nunca é tocada. Projeto concluído sai da
aba — só andamento aparece.

Se o espelho falhar (planilha fora do ar, sem permissão de edição, aba
renomeada), **o projeto é salvo mesmo assim**: a base do portal é a `PROJ_CARDS`,
não essa aba. A falha fica no `LOG` com a ação `ESPELHO_SUP`, e a próxima
gravação bem-sucedida corrige tudo, porque reescreve inteiro.

As colunas são achadas pelo cabeçalho, ignorando maiúsculas e acentos. Se o
cabeçalho mudar, acrescente o nome novo em `COLUNAS_SUP_INPUTS`.

### Endereço das planilhas

Os IDs do RDO e da MINI MASTER ficam nas **Propriedades do Script**, não no
código. O código vai para o GitHub; as propriedades não.

**No editor do Apps Script:** ícone de engrenagem (Configurações do projeto,
na barra da esquerda) > Propriedades do script > Adicionar propriedade.

| Propriedade | Valor |
|---|---|
| `ID_RDO` | link ou ID da planilha do banco de dados do RDO |
| `ABA_RDO` | nome da aba dos relatórios (ex.: `Relatorios`) |
| `ID_MINIMASTER` | link ou ID da planilha MINI MASTER |
| `ABA_MINIMASTER` | nome da aba dos técnicos (deixe vazio para a primeira aba) |
| `ID_INPUTS` | link ou ID da planilha **Banco de inputs** |
| `ABA_INPUTS` | nome da aba dos tipos de reparo (padrão: `ATV POR HR`) |

Pode colar o link inteiro do navegador — o ID é extraído sozinho.

Quem prefere não mexer nas propriedades pode usar **Portal > Configurar
planilhas**, no menu da planilha, que faz o mesmo por perguntas.

Depois, rode **`verConfiguracao()`** pelo botão Executar: mostra o que está
gravado, se consegue ler as três planilhas, quantos técnicos e quantos tipos de
reparo achou, e como parque e equipe estão sendo separados. O resultado sai em Registro de execução.

### "Cannot call SpreadsheetApp.getUi() from this context"

Esse erro aparece quando a função é executada com o editor aberto fora da
planilha. As funções de instalação não dependem mais de tela: quando não há
interface, a mensagem sai em **Registro de execução** e a função termina normal.

Se o menu **Portal** não aparecer na planilha, abra a planilha pelo Google
Sheets e recarregue (F5) — o menu só é criado no momento em que ela abre.

### Card do relatório

Mostra: parque (a célula `Parque` inteira, com o número), cliente, `Data_exp`,
`Turbina`, `Blade`, `Tipo_reparo` e `Avanco_reparo` com barra. "Finalizado"
aparece quando `Reparo_finalizado` começa com SIM.

A borda e a barra seguem a **cor do cliente**. SIEMENS, GE, NORDEX, VESTAS,
WOBBEN/ENERCON, GOLDWIND e WEG têm cor fixa em `CORES_CLIENTE`, no topo do
script de `status-rdo.html`. Cliente novo recebe uma cor estável da paleta
sozinho — o mesmo nome cai sempre na mesma cor. Para fixar, acrescente a linha
lá.

### Colunas da planilha do RDO

Descobertas pelo cabeçalho, comparando com `COLUNAS_RDO` no topo de
`SupervisaoCampo.gs`. Use **Portal > Conferir colunas do RDO** para ver o que
foi reconhecido, o cabeçalho real e o que falta.

A coluna `Parque` traz nome e equipe juntos ("SANTO AGOSTINHO 1"), e é usada
inteira como chave.

Colunas usadas hoje: `Data_exp`, `Parque`, `Cliente`, `Link_PDF`,
`Tipo_reparo`, `Turbina`, `Blade`, `Avanco_reparo`, `Reparo_finalizado` e
`Matricula_login` — esta última vira o nome de quem enviou, cruzando com a
MINI MASTER.

### Técnicos

Os nomes vêm da planilha **MINI MASTER**: coluna A é a matrícula, coluna B é o
nome. No projeto, o supervisor digita o nome, a lista filtra e ele escolhe — a
matrícula vem junto e não é digitada. Assim não nasce técnico com matrícula
trocada. Nome sem escolha na lista não salva.

A lista fica em cache por 10 minutos: técnico novo na MINI MASTER aparece nesse
prazo.

### Sessão

Dura **12 horas** e se renova a cada uso. Fica gravada na aba `SESSOES`, com o
token em hash — quem abrir a planilha não consegue se passar por ninguém.

Antes ficava só no `CacheService`, e era isso que derrubava a sessão pouco depois
de entrar: o Google descarta entradas de cache quando quer, e **toda nova
implantação do App da Web limpa tudo**. O cache continua na frente como atalho,
mas quem manda é a aba.

"Sair" apaga a linha da aba, então o token deixa de valer na hora.

Rode `limparExpirados()` de vez em quando para remover as sessões vencidas.

### Perfis

- **ADMIN** — setor administrativo. Cadastra pessoas, usa os módulos e
  **cria e edita** os projetos em andamento.
- **SUPERVISOR** — cria e edita os projetos em andamento, e é quem aparece na
  lista do campo "Supervisor do projeto".
- **DIRETORIA** — acompanha tudo, sem alterar projetos.
- **USUARIO** — enxerga os mesmos módulos que os outros (Solicitação de
  Materiais, Status RDO e Projetos em Andamento). A diferença é que **não cria
  nem edita** projeto: só visualiza os cards.

O perfil **não separa telas**, separa o que se pode alterar. Todos os quatro
perfis abrem os três módulos.

Quem edita projeto está em `PERFIS_EDITAM_PROJETO`, em **dois** lugares:
`assets/base.js` (monta a tela) e `apps-script/SupervisaoCampo.gs` (decide de
verdade). Mudar só o primeiro não muda permissão nenhuma.

Quem enxerga cada módulo é definido por `perfis` em `config/modulos.js`.
Perfil de uma pessoa já cadastrada se troca direto na coluna `perfil` da aba
`USUARIOS`.

---

## Visual

O portal usa a mesma linguagem dos apps de campo: cena de fundo com os
aerogeradores girando, painéis de vidro e botão de tema claro/escuro no canto
superior direito.

O tema é gravado em `localStorage` na chave `ew_theme` — a **mesma** dos outros
apps. Quem escolhe escuro num deles abre o outro já no escuro. Sem escolha
salva, segue o tema do aparelho.

Os ícones vêm do Font Awesome 6 pelo CDN. Sem internet, os cards continuam
funcionando; só os pictogramas somem.

---

## Instalar como app (Chrome)

O portal tem `manifest.json` + `sw.js`. Aberto pelo endereço do GitHub Pages
(https), o Chrome mostra o ícone de instalar na barra de endereço e o portal
mostra um botão **Instalar** ao lado do botão de tema. No Android aparece também
em ⋮ > Instalar app. No iPhone: Compartilhar > Adicionar à Tela de Início.

Instalado, o portal **continua precisando de internet**: login e dados vêm do
Apps Script, que nunca é guardado no aparelho. Offline só abre a casca da tela.

Ao publicar mudanças, suba o número em `CACHE` no `sw.js` (`ew-portal-v1` →
`v2`). HTML, JS e CSS já vêm da rede primeiro, então a versão nova aparece
mesmo sem isso; o número serve para descartar a cópia velha.

**Mesmo domínio do site de campo:** o Cache Storage é por domínio, não por
pasta. Este `sw.js` só apaga caches que começam com `ew-portal-`, mas o
`sw.js` do site de campo apaga *todo* cache que não é o dele. Efeito prático:
quando o site de campo atualiza, o portal perde a cópia offline e baixa de
novo no próximo acesso. Não quebra nada. Para acabar com isso, troque no
`sw.js` do site de campo o filtro do `activate` para apagar só os caches que
começam com `ew-site-`.

---

## Acrescentar uma opção no menu

1. Coloque o `.html` dentro de `modulos/`.
   Se for começar do zero, copie `modulos/_MODELO.html` — ele já vem com a
   barra e as cores do portal.
2. Abra `config/modulos.js` e copie o bloco de exemplo que está comentado no fim.
3. Ajuste `cod`, `nome`, `desc`, `url`, `perfis`, `icone` e `cor`. Salve.

Para o ícone, procure em fontawesome.com/icons e copie a classe
(ex.: `fas fa-boxes-stacked`). A `cor` pinta a borda de cima do card, o ícone e
o "Abrir".

Não precisa mexer no `index.html`. Se o card não aparecer, é quase sempre
vírgula faltando ou vírgula sobrando entre os blocos `{ }`.

---

## Ligar o backend

Passo a passo completo está comentado no topo de `apps-script/Codigo.gs`.
Resumo:

1. Planilha nova → Extensões > Apps Script → cola o `Codigo.gs`
2. Roda `configurarPlanilha()`
3. Roda `definirPepper()` — **uma vez só**. Se apagar essa propriedade depois,
   nenhuma senha funciona mais.
4. Cola `Materiais.gs` como um segundo script e roda `configurarMateriais()`
5. Cadastra as pessoas: recarregue a planilha e use o menu **Portal >
   Cadastrar pessoa**
6. Implantar > App da Web → *Executar como: eu* / *Acesso: qualquer pessoa* →
   copia a URL `/exec`
7. Em `config/config.js`: `MODO_DEMO = false` e cola a URL em `API_URL`

Enquanto `MODO_DEMO` estiver `true`, isto é um protótipo. Não use com dados reais.

---

## Testar antes de publicar

Abrir o `index.html` com dois cliques (`file://`) faz o navegador bloquear os
arquivos de `config/`. Rode um servidor local, dentro da pasta `portal`:

```
python -m http.server 8000
```

E abra `http://localhost:8000`.

Usuários de teste (modo demo):

| Matrícula | Senha         | O que acontece                          |
|-----------|---------------|-----------------------------------------|
| 10432     | 52398471023   | primeiro acesso, cadastro incompleto    |
| 10087     | Torre2026     | entra como ADMIN, cadastro completo     |

---

## Publicar no GitHub Pages

**Antes de subir, faça estes três:**

1. `config/config.js` → `MODO_DEMO = false` e `API_URL` com a URL `/exec` real
2. **`config/demo.js` já não está nesta pasta** — ele tinha matrícula, CPF e senha
   de exemplo. Para testar sem backend de novo, recrie o arquivo e descomente a
   tag `<script>` dele no `index.html`
3. Confira que o `.nojekyll` foi junto (o Git não mostra arquivos que começam com
   ponto por padrão)

Depois: Settings > Pages, aponte para a branch e a pasta. Os caminhos são todos
relativos, então funciona tanto na raiz quanto em `/portal/`.

`apps-script/` pode subir ou não — não tem senha nem chave dentro (o PEPPER fica
nas Propriedades do Script, não no código). Publicar só expõe a lógica do backend
para quem quiser estudá-la.

### O repositório vai ser público?

O GitHub Pages gratuito só serve site de repositório público. Isso significa que
qualquer pessoa lê o `index.html` e descobre a sua `API_URL`. Não é uma falha:
quem valida senha é o Apps Script, e ele bloqueia a matrícula por 15 minutos
depois de 5 tentativas erradas. Mas é bom você saber que o endereço do endpoint
é público, e que quem quiser tentar entrar precisa de matrícula **e** senha.

Se preferir que nem o endereço apareça, o caminho é repositório privado com
Pages — o que exige plano pago do GitHub.

---

## Quadro de Solicitação de Materiais

O quadro abre **na mesma aba** do portal e tem um botão "Portal" no canto
superior direito para voltar — que devolve ao menu, não ao login: o portal
retoma a sessão guardada ao recarregar. A sessão vale 8 horas; passado isso, ou
se o token cair antes, a tela de login volta com o aviso. Não tem login próprio: usa a sessão aberta no
portal. Se alguém abrir
`modulos/solicitacao-materiais.html` direto, aparece uma tela pedindo para entrar
pelo portal.

Como os dados ficam:

- **Cards** → aba `MAT_CARDS`, uma linha por solicitação
- **Configuração do quadro** → aba `MAT_META` (nextSeq, colunas, revisão global)
- **Anexos** → pasta no seu Drive, fora da planilha. O card guarda só a ficha do
  arquivo. Uma célula do Sheets aceita 50 mil caracteres; um anexo de 3 MB em
  base64 tem 4 milhões.

O quadro consulta o servidor a cada 8 segundos. Se ninguém mexeu, a resposta é
só o número da revisão — não lê a planilha inteira à toa.

**Edição simultânea:** cada card tem sua própria revisão. Duas pessoas em cards
diferentes nunca se atrapalham. Na mesma solicitação, quem salva primeiro passa;
o segundo recebe um aviso, vê a versão que ficou e refaz a alteração. Nada é
sobrescrito em silêncio.

Enquanto alguém está com uma solicitação aberta, atualizações que chegam ficam
esperando e entram quando a janela fecha — para o formulário não ser trocado
debaixo de quem está digitando.

### Fotos e PDFs

- **Fotos aparecem no card**, sem precisar abrir. Se houver mais de uma, setas
  passam de uma para a outra ali mesmo. Clicar na foto abre em tela cheia.
- **PDF abre clicando no nome do arquivo**, dentro do próprio quadro, sem baixar.
  No celular, se a página vier em branco, use "Abrir em nova aba" na barra de cima.
- Dentro da solicitação, as fotos aparecem em grade e cada arquivo tem o botão
  de baixar do lado.

O que o card mostra é uma **miniatura** de 340 px gerada no navegador na hora do
envio, guardada como arquivo separado no Drive. O original só é baixado quando
alguém abre ou baixa de fato. Sem isso, um quadro com trinta fotos de 4 MB
levaria mais de 100 MB a cada abertura.

### Instalação do módulo

No mesmo projeto do Apps Script, crie um segundo script (Arquivo > + > Script,
nome `Materiais`) e cole `apps-script/Materiais.gs`. Depois rode
`configurarMateriais()` uma vez. Ela cria as duas abas e a pasta de anexos.

Reimplante o App da Web depois de colar (Implantar > Gerenciar implantações >
editar > Nova versão), senão as ações novas não sobem.

### Anexos e privacidade

Os arquivos ficam **privados** no Drive, sem link público. Para baixar, o quadro
chama o Apps Script com o token da sessão; ele confere o token, confere que o
arquivo está mesmo na pasta de anexos e devolve o conteúdo. Quem não estiver
logado no portal não abre anexo nem com o id na mão.

Limite de 4 MB por arquivo — não é da planilha, é o tempo de execução do Apps
Script, que começa a estourar acima disso.

Rode `limparAnexosOrfaos()` de vez em quando: ela manda para a lixeira arquivos
que nenhum card referencia mais.

---

## Manutenção da planilha

Duas funções, nenhuma urgente. O ideal é criar um acionador mensal para cada
(no editor do Apps Script: ícone do relógio > Adicionar acionador > Timer mensal).

- **`limparExpirados()`** — no `Codigo.gs`. Apaga códigos de recuperação com mais
  de 7 dias e faz a faxina da aba `LOG`.
- **`limparAnexosOrfaos()`** — no `Materiais.gs`. Manda para a lixeira do Drive
  arquivos que nenhum card usa mais.

### Prazos do LOG

São dois, definidos no topo do `Codigo.gs`:

- `DIAS_LOG_SEGURANCA = 180` — login, troca de senha, reset, cadastro, erro.
  Volume baixíssimo (umas 40 linhas por dia numa equipe de 20). É o que você
  consulta se precisar entender um acesso indevido, e esse tipo de coisa
  aparece semanas depois.
- `DIAS_LOG_OPERACAO = 15` — anexos enviados e baixados. Volume alto, utilidade
  curta.

Salvar no quadro **não** gera linha de log: a própria aba `MAT_CARDS` já guarda
`atualizado_por` e `atualizado_em` de cada solicitação. Só conflito e exclusão
são registrados.

---

## Gantt de Campo (módulo novo)

Arquivo: `modulos/gantt-campo.html`. Entra pelo card **Gantt de Campo** dentro de
Supervisão de Campo. É **só leitura**: mostra os mesmos projetos de *Projetos em
Andamento* em linha do tempo, uma coluna por semana.

- Semana ISO, começando na segunda. O número bate com a planilha de campo:
  14/09/2026 = W38. O mês de cada semana é o da quinta-feira dela, por isso a
  semana de 28/09 aparece sob outubro.
- A coluna da semana corrente fica marcada em vermelho.
- Os nomes dos técnicos aparecem na primeira semana, na semana atual e sempre que
  a formação muda. Quem sai fica **vermelho e riscado** na última semana dele.
- Abrindo o arquivo direto do computador (`file://`), a tela roda em **modo
  exemplo**, com dados fictícios, só para conferir o desenho. No portal, nunca.

### Campos novos no projeto

Os dois são gravados dentro do JSON da aba `PROJ_CARDS`. Nenhuma coluna nova.

- **`equipes`** — histórico das formações. Uma lista, cada item valendo a partir
  de uma data:

      equipes: [
        { desde:'2026-08-17', tecnicos:[ {nivel:'N1', nome:'...', matricula:'...'}, ... ] },
        { desde:'2026-08-24', tecnicos:[ ... ] }
      ]

  O campo `tecnicos` **continua existindo** e guarda a formação vigente — é ele
  que o espelho `SUPERVISORES` e o Status RDO leem. Projeto antigo, sem
  `equipes`, abre com uma formação só e não precisa ser recadastrado.

- **`fimPrevisto`** — previsão de término. Vale enquanto o projeto roda e é o que
  estica a barra do Gantt. É separado de `fim`, que só existe quando o projeto é
  concluído; assim a previsão sobrevive à conclusão e dá para comparar previsto
  com realizado.

### Gatilho diário — obrigatório

Uma troca de equipe marcada para uma data futura só entra na aba `SUPERVISORES`
quando alguma coisa reescreve o espelho. Sem gatilho, ele fica parado na última
gravação de projeto.

No editor do Apps Script: **Acionadores** > *Adicionar acionador* >
função `atualizarAbaSupervisores`, origem *Baseado no tempo*, tipo *Contador de
dias*, de madrugada.

O `SupervisaoCampo.gs` já recalcula a equipe vigente na hora de escrever o
espelho (função `equipeVigenteDoProjeto_`); o gatilho só faz isso acontecer todo
dia.

---

## Histórico de versões

### v1.44.1 — 31/12/2026

**Mobilização: viagens do Painel acham o card certo**
- O Painel grava o código do parque em maiúsculas (B2-03) e a Mobilização usa minúsculas: agora a comparação ignora a diferença.
- Card de troca aceita a viagem lançada no projeto original, que é o que a Logística escolhe no Painel.
- A leitura das viagens foi ligada em 31/12/2026 (propriedade `MOB_VIAGENS_ID`; a conta do servidor tem acesso só de leitura). Para desligar, apague essa propriedade.
- Instalar no Apps Script Supervisorio: `MobilizacaoEquipes.gs`. Publicar nova versão **antes** do site.
- `sw.js`: cache v51 → v52.

### v1.44.0 — 31/12/2026

**Mobilização: carro da equipe no card**
- Área nova **Carro da equipe**: placa, locadora, condutor, último checklist e problemas apontados nele.
- Fonte: planilha Controle de Frota, pelos dados que o Painel publica na tela da Frota (a mesma do quadro Veículos / Frota da Reunião). O acionador de 15 min guarda uma cópia na propriedade `MOB_FROTA`; se a leitura falhar, vale a última.
- O carro é ligado pelo nome do projeto e número da equipe (card de troca usa o do projeto original). Placa anotada no item Veículo também mostra o carro e avisa se na planilha ele ainda está em outro projeto.
- A leitura pública (Reunião) não recebe placa nem condutor.
- Instalar no Apps Script Supervisorio: `MobilizacaoEquipes.gs`. Publicar nova versão **antes** do site.
- `sw.js`: cache v50 → v51.

### v1.43.0 — 31/12/2026

**Mobilização: Logística junto com a Frota, trabalhando ao mesmo tempo que o Almoxarifado**
- A etapa Logística virou **Logística e Frota** (o id continua LOGISTICA). O Almoxarifado segue numa etapa só dele.
- As duas partes abrem na Documentação/EHS, cada uma no seu bloco do card. Cada uma só segura o card na própria etapa.
- **Como vai**, por técnico: carro da empresa, outro meio, os dois ou já está na cidade. O card só pede o que esse jeito exige (veículo, passagem, hospedagem); o resto aparece como "não precisa".
- Como vai e Veículo: Logística ou Frota marcam. Passagem e hospedagem: só a Logística. A passagem espera a data do parque.
- Aviso quando a viagem sai antes de o material estar separado ou chega depois da integração.
- Viagem lançada na Mob e Desmob do Painel preenche o "Como vai" (Veículo alugado = carro da empresa) e ignora a cancelada. **A leitura continua desligada**: ligar com `ligarViagensPainel()` só depois de a conta do servidor ter acesso à planilha MOB_DESMOB_EVENTOS.
- Card que já estava em Logística fica na etapa e passa a pedir como cada técnico vai.
- Instalar no Apps Script Supervisorio: `MobilizacaoEquipes.gs` e `MobilizacaoPublica.gs` (o Código.gs não muda). Publicar nova versão **antes** do site.
- `sw.js`: cache v49 → v50.

### v1.42.0 — 31/12/2026 (entrou junto com a v1.43.0)

**Mobilização: ASO, certificações e treinamentos conferidos pela planilha de vencimentos do EHS**
- Lê a aba CONTR VENC TREINAM E DOCS todo dia às 6h ou no botão "Atualizar planilhas". Em dia no início do projeto = OK; vencido = bloqueado, com o motivo; sem data = pendente, com o motivo.
- O que uma pessoa marcou à mão nunca é desfeito, e nada é reconferido a partir de Mobilizado.
- Perfil compara só o nível (N1, N2, N3 ou reparador).
- "Documentos" e "TDOC do parque" continuam marcados à mão.
- Validade de documento não sai na leitura pública do andamento.

### v1.41.0 — 30/12/2026

**Mobilização e Reunião Diária com a mesma equipe: mudança de técnico em um lugar vale no outro**
- **Mobilização → Reunião:** incluir, tirar, trocar e a chegada do substituto alteram a equipe do projeto na RD_Equipe. Quem entra ocupa a linha de quem saiu ou uma vaga livre (são 3 por projeto). O portal grava só a linha da pessoa e confere depois; se a linha mudou de lugar no meio, desfaz.
- **Reunião → Mobilização:** quem entra lá entra no card, e quem sai de lá sai do card (fica no histórico). Vale até o card chegar em Desmobilização.
- O que não deu certo fica em `rd_mover.equipe`, o card mostra o motivo (sem vaga, nome recusado ou linha mudou) e o acionador de 15 minutos tenta de novo.
- Projeto em Parques Ativos (Bloco 1): a Reunião só muda quando o substituto chega, para a equipe em campo não ficar com vaga vazia.
- Nome da Reunião que não está na VAGAS MESTRE não é sincronizado: o card avisa.
- Instalar no Apps Script Supervisorio: só `MobilizacaoEquipes.gs` (o Código.gs não muda). Publicar nova versão **antes** do site e do Painel v1.32.0.
- `sw.js`: cache v48 → v49.

### v1.40.0 — 30/12/2026

**Mobilização: Integração depois da Documentação/EHS e passagem automática para o Bloco 2**
- Ordem nova: Pedido → Seleção → Documentação/EHS → **Integração** → Almoxarifado → Logística → Mobilizado → Desmobilização.
- **Integração = data marcada pelo parque:** a Segurança informa a data no card e a etapa fica OK. Ela vai para a coluna DataIntegracaoCliente da Reunião e aparece na faixa do Bloco 2 (a caixa "Data Integração Cliente" de lá fica escondida no visual atual do card). Se a coluna mudar lá, o card acompanha até Mobilizado. A Logística recebe aviso da data. "Integração realizada", por técnico, passou para Mobilizado.
- **Gatilho:** ao sair da Documentação/EHS, o projeto passa do Bloco 3 para o Bloco 2 da Reunião Diária; se o card voltar para a Documentação/EHS, ele volta para o Bloco 3. O portal grava **só as colunas Bloco e DataIntegracaoCliente** da RD_Parques. O bloco só muda se o projeto ainda estiver no bloco esperado. Depois confere: se a linha mudou no meio, desfaz. O que não deu certo é tentado de novo a cada 15 min.
- Projeto sem "Especialista" na Reunião não muda de bloco (mesma regra do botão Avançar de lá): o card mostra o aviso e segue.
- **Requisição de material liberada desde a Documentação/EHS**, sem travar a etapa. Só é cobrada no Almoxarifado.
- **Coleta em Mobilizado:** a Coordenação, o Almoxarifado ou a Logística escolhe "Equipe coleta e sai para o destino" (cobra do Almoxarifado) ou "Enviar até os técnicos" (cobra da Logística). Nos dois casos, fica OK quando a REQ chega a Concluído.
- `MobilizacaoPublica.gs`: `mobAndamento` passa a mandar `porta`, `id` e `partes` (itens da Integração até Mobilizado, só quantidades).
- Coluna nova no fim da aba MOB_CARDS: `rd_mover`.
- Instalar no Apps Script Supervisorio: `MobilizacaoEquipes.gs`, `MobilizacaoPublica.gs` e 3 linhas no doPost do Código.gs: `case 'mobIntegracao': resposta = acaoMobIntegracao_(corpo); break;`, `case 'mobEntrega': resposta = acaoMobEntrega_(corpo); break;` e `case 'mobLevarRD': resposta = acaoMobLevarRD_(corpo); break;`. Publicar nova versão **antes** do site e do Painel v1.31.0.
- `sw.js`: cache v47 → v48.

### v1.39.0 — 30/12/2026

**Mobilização: a Reunião Diária mostra as etapas concluídas e os pedidos**
- Novo `apps-script/MobilizacaoPublica.gs`: GET `?acao=mobAndamento` com etapa, data de conclusão, o que falta por setor, REQs e trocas de técnico de cada projeto em preparo. Só leitura. Como o endereço não pede login, não sai nome, matrícula nem motivo escrito.
- A faixa que mostra isso é da Reunião Diária (Painel v1.30.0, `www/rdo-mobilizacao.js`). O portal não grava nada na planilha da Reunião.
- Tela da Mobilização: aviso no topo de que a área está em melhoria constante.
- Instalar no Apps Script Supervisorio: o arquivo novo + 1 linha no `doGet` do Código.gs (`mobAndamento`) e publicar nova versão. Instalar **antes** de publicar o Painel v1.30.0 (sem isso a RD fica como estava).
- `sw.js`: cache v46 → v47.

### v1.38.0 — 29/12/2026

**Pedidos de prazo do checklist de Equipamentos Individuais**
- Técnico que perdeu o prazo pede para enviar fora dele, com o motivo, pela Ferramenta de Campo (v1.19.0). O Almoxarifado recebe o aviso no sino e responde em Solicitação de Materiais > **Pedidos de prazo**: libera até o dia e a hora que escolher (até 7 dias) ou recusa. A resposta chega no sino do técnico.
- O botão só aparece para o setor Almoxarifado e para ADMIN; quem confere é o servidor.
- Novos: `apps-script/PrazoChecklistEI.gs` e `modulos/checklist-prazos.js`. Grava `prazos_extras.json` na pasta EQUIPAMENTOS INDIVIDUAIS (APP) do Dropbox.
- Instalar no Apps Script Supervisorio: o arquivo novo, as 3 linhas `case` do topo dele no doPost do Código.gs e o `ValidacaoChecklistEI.gs` (1 linha no `vceAvisosHora`).
- `sw.js`: cache v45 → v46.

### v1.37.1 — 29/12/2026
- **Versão do portal à vista**: selo azul ao lado do nome, na tela de login e na inicial.
  O número fica num lugar só, no fim do `index.html` (`[data-versao]`). **Todo commit de versão troca esse número junto com o topo deste LEIA-ME.**
- `sw.js`: cache v44 → v45.

### v1.37.0 — 28/12/2026

**Mobilização: sem a etapa Convocação e quadro maior**
- A etapa Convocação e o item Aceite (RH) saíram: da Seleção o card vai direto para
  Documentação/EHS. Card que ainda estiver em Convocação aparece em Documentação/EHS
  (`MOB_ETAPAS_ANTIGAS`). Vaga sem gente segura o card só na Seleção.
- Quadro na largura toda da tela: coluna cheia fica mais larga, com os cards lado a lado, e
  coluna vazia vira uma faixa fina. Topo da página mais baixo. No celular nada muda no desenho.
- Arquivos: `MobilizacaoEquipes.gs`, `modulos/mobilizacao.html`, `sw.js` (cache v44).

### v1.36.1 — 28/12/2026

**Mobilização: card não nasce mais em dobro**
- Quando a Reunião Diária era lida por duas execuções ao mesmo tempo (acionador de 15 min e
  chamada da tela), o mesmo projeto podia virar dois cards com o mesmo número. A trava agora
  descarrega a planilha ao entrar e ao sair (`mobComTrava_`). Só muda `MobilizacaoEquipes.gs`.

### v1.36.0 — 28/12/2026
- **Mobilização liberada para todos** (`MOB_TESTE_MATRICULAS` vazia em `config/config.js`). Os avisos do sino passam a
  aparecer para RH, Segurança, Almoxarifado, Logística e Frota.
- **Mobilização alimentada pela Reunião Diária.** O card nasce quando o projeto está no Bloco 3 (Aprovação de
  Documentações) ou no Bloco 2 (antes, só no 2, que vive vazio). Até Mobilizado, cada leitura (15 min ou o botão) leva
  para o card datas, cliente, supervisor, local, vagas e gente nova. O que foi editado no portal não é trocado (a tela
  mostra a diferença) e quem sai da equipe lá é avisado, nunca tirado sozinho. "TROCA · …" vira card e herda o cliente
  do projeto original; "TÉCNICO · …" não vira card.
- **Mais rápida.** Abrir a tela não lê mais a Reunião (15 s); ela desenha na hora a última cópia guardada no navegador
  (mesma matrícula, até 12 h, sem telefones) e atualiza em seguida. REQs ficam 60 s em cache; avisos gravados em lote.
- A trava do servidor é a mesma de todos os módulos: cada card novo pega e solta a sua, para não deixar os outros em
  "ocupado".
- Apps Script: `MobilizacaoEquipes.gs` inteiro (coluna nova `rd_dados` no fim da `MOB_CARDS`, criada sozinha).
  Atenção: o acionador de 15 min usa o código assim que ele é SALVO, antes de publicar. `sw.js` v43.

### v1.35.0 — 23/12/2026
- **Mobilização de Equipes de volta ao portal**, ainda só para a matrícula 166 (`MOB_TESTE_MATRICULAS` em
  `config/config.js`; lista vazia = todos). Junta as prévias v1.22.0 a v1.25.0 (abaixo) com o portal atual:
  Almoxarifado lê a REQ da Solicitação de Materiais; Logística com Passagem/Hospedagem/Veículo e a viagem lida da
  Mob e Desmob do Painel; card nasce da Reunião Diária; escolher pessoas só entre disponíveis; tela de celular.
- Setores: Almoxarifado virou setor próprio nos avisos (`Notificacoes.gs`; antes caía em Logística). Só a
  Mobilização manda avisos por setor, então nada muda nos outros módulos.
- `assets/notificacoes.js` volta a mostrar os avisos da Mobilização (só para quem está na lista de teste);
  `config/modulos.js` volta com o card MOB; a tela usa `assets/tela.js` (não consulta com a tela fora de vista).
- Apps Script: `MobilizacaoEquipes.gs` inteiro, linha do ALMOXARIFADO no `Notificacoes.gs`, rotas `mob...` no
  `doPost` e rodar `configurarMobilizacao` (acionadores de 6h e 15 min). `sw.js` v42.
- **Leitura das viagens do Painel DESLIGADA por enquanto:** a conta do servidor não tem acesso à `MOB_DESMOB_EVENTOS`,
  e abrir planilha sem acesso derruba a chamada inteira, mesmo com `try/catch`. Passagem, Check-in e Retorno são
  marcados à mão. Para ligar: compartilhar a planilha com a conta do servidor e rodar `ligarViagensPainel()`.
- Servidor: implantação versão 120 (24/12/2026). A 119 dava "sem permissão" por ter saído sem essa trava.

### v1.34.1 — 23/12/2026
- **Checklists: só fecha a avaliação com todas as fotos.** `vceDecidir_` recusa quando falta foto ou item sem foto, vem repetido ou não é do envio. Vale para o Portal e para o app Movimentação (antes dava para aprovar mandando só uma).
- **Ponte com o app Movimentação:** envio que não pode ser publicado (ex.: pasta apagada) espera de 5 min a 1 h para tentar de novo, em vez de repetir o erro no LOG a cada minuto. Mudança nova na pasta não espera.

### v1.34.0 — 23/12/2026
- **Sino também na Ferramenta de Campo.** `Notificacoes.gs`: `notifResumo`, `notifListar` e `notifMarcarLidas` aceitam o login do campo (`tokenCampo`, conferido por `tecnicoDoCampo_` do `MateriaisComprovantes.gs`). Por ele a pessoa vê só os avisos da própria matrícula; avisos de setor e de perfil continuam só no Portal.
- O contador do campo tem cache separado do contador do Portal. Nada muda no sino do Portal.

### v1.33.0 — 23/12/2026
- Checklists de Equipamentos Individuais: item que **ficou no outro parque** aparece destacado, com o parque de registro e a observação do técnico. Já vem aceito; quem avalia pode trocar por **Pedir foto**, e o técnico manda pela correção normal.
- Item de outro parque que está com o técnico mostra os dois parques.
- Corrigido: as respostas não apareciam na avaliação dos envios feitos com o checklist por item (app v1.13.0 em diante), porque o nome agora traz o ID.
- Fotos do envio: limite da listagem de 100 para 300 arquivos (envio de 60 fotos mais as correções).
- (v1.32.0 é a troca de dados com o sistema do Almoxarifado, ainda não publicada.)

### v1.31.1 — 23/12/2026
- **Checklists de Equipamentos Individuais sem menção a bônus.** Os avisos do sino (técnico + Líder de HUB) e a aba Checklists deixam de dizer que o técnico "perdeu o bônus":
  agora dizem **"Prazo de correção encerrado"**. A regra não mudou (correção até quarta 14:00; depois, "REPROVADO (prazo perdido)" na planilha).
- Arquivos: `apps-script/ValidacaoChecklistEI.gs` (textos dos avisos) e `modulos/checklists-validacao.js` (textos da aba).
- Lado do campo: Ferramentas de Campo v1.14.0.

### v1.31.0 — 21/12/2026
- **Checklists: correção, prazos e avisos.** Reprovado = o técnico reenvia pela Ferramenta de Campo só as fotos recusadas até **quarta 14:00** (prazo gravado na 1ª reprovação; se ela sair depois de quarta 14:00, ele ganha 24 h a partir dela). O envio volta na aba como **Correção** (primeiro da fila), com a foto recusada e a nova lado a lado; só elas são avaliadas, as outras seguem válidas. Foto reenviada antes do prazo conta a tempo.
- **Prazo perdido:** reprovado sem correção até quarta 14:00 → `prazoPerdido` no `decisoes.json`, planilha com **"REPROVADO (prazo perdido)"** e aviso "perdeu o prazo de envio e o bônus" para técnico e líder (fica 7 dias no sino).
- **Sino (Notificacoes.gs, módulo checklistEI):** Almoxarifado recebe "N checklists para validar até ter 14:00" (vermelho se atrasado) e as correções reenviadas; técnico + **Líder de HUB do parque** (supervisor do card na Reunião Diária, mesma regra do Status RDO) recebem a reprovação com o prazo. Parque sem líder achado: Coordenação junto.
- Filtros da aba: Para validar, Reprovadas, Aprovadas, Todas. Cartões mostram o prazo de cada etapa.
- **Instalar:** só o `ValidacaoChecklistEI.gs` novo (mesmas 4 linhas do roteador da v1.30.0) e rodar **`instalarGatilhoChecklistEI()`** uma vez no editor (gatilho de hora em hora `vceAvisosHora`: marca prazos perdidos e acerta o sino). Usa `ValidacaoRDO.gs` e `Notificacoes.gs`, que já estão no projeto.
- Lado do campo: Ferramentas de Campo v1.9.0.

### v1.30.0 — 21/12/2026
- **Solicitação de Materiais: aba Checklists.** Botões **Solicitações / Checklists** na barra do quadro. Em Checklists, o Almoxarifado vê os checklists de **Equipamentos Individuais** que os técnicos enviam pela Ferramenta de Campo (card do Almoxarifado — Segurança), por semana (Wnn) e por situação (Novas, Reprovadas, Aprovadas). O número no botão é o de envios novos; fica vermelho quando algum passou do prazo de **terça 14:00**.
- Cada envio abre com as respostas do técnico e as fotos agrupadas por equipamento. Cada foto: **Válida** ou **Inválida** (inválida pede motivo da lista e, se quiser, um detalhe). Tudo válido = **APROVADO**; alguma inválida = **REPROVADO** com os motivos.
- O resultado vai para `6 - PENDENCIA DE CHECKLIST/EQUIPAMENTOS INDIVIDUAIS (APP)/Wnn/decisoes.json` e a planilha `RELATÓRIO CHECK LIST Wnn - EQUIPAMENTOS INDIVIDUAIS (APP).xlsx` é refeita na hora: coluna Status na aba EQUIPAMENTOS INDIVIDUAIS e linha do técnico na aba **Status Consolidado** (só quem já foi avaliado). Envio novo entra sem status, como novo.
- **Quem vê a aba:** setor Almoxarifado no cadastro (qualquer grafia com "almox") ou perfil ADMIN. A trava é no servidor.
- Reenvio do técnico depois da avaliação volta a aparecer como novo (a decisão vale para aquele envio). Se ele reenviar com a avaliação aberta, o servidor recusa e pede para abrir de novo.
- `apps-script/ValidacaoChecklistEI.gs` (novo) + 4 linhas no roteador do `Codigo.gs` (ver o topo do arquivo); `modulos/checklists-validacao.js` (novo). Lado do campo: Ferramentas de Campo v1.8.0 (`ChecklistEI.gs` sem "aguardando avaliação" e lendo o `decisoes.json`).

### v1.29.0 — 21/12/2026
- **Login único, caminho de volta: o Portal abre o Painel Geral já logado.** Novo item **Painel Geral** no menu da conta (some quando o Portal já está dentro do Painel). Abre o Painel numa aba nova, sem digitar senha.
- Como funciona: `codigoPainel` (servidor do Portal) sorteia um código de uso único, 40 caracteres, válido por 2 minutos; no cache fica só a impressão dele. O navegador abre o Painel com `#ewPortal=CODIGO`; o servidor do Painel troca o código em `trocarCodigoPainel` (some na primeira troca) e abre a sessão do Painel. Quem diz a matrícula é sempre o servidor, nunca o navegador.
- Só entra no Painel quem tem conta **ATIVA** no Painel (pendentes ainda fazem o primeiro acesso de lá).
- `apps-script/PainelSso.gs` (novo) + 2 linhas no roteador do `Codigo.gs`; ação `SESSAO_PAINEL` na aba LOG (lista de segurança). Lado do Painel: `sessaoPortal` no login do Painel (conta extwindlog) e `ew-auth.js` do extreme-wind-app-mobile.
- `sw.js` v40.

### v1.28.0 — 21/12/2026
- **Login: olho de mostrar senha mais evidente.** Em azul, maior (22 px) e com fundo, no canto direito do campo; aceso (azul cheio, olho riscado) = senha visível. Antes era cinza-claro e passava despercebido.
- Olho também em **Repita a nova senha** (primeiro acesso) e **Repita a senha** (recuperação): agora os 5 campos de senha têm.
- O olho riscado deixa de depender do Font Awesome (desenho próprio, igual ao aberto). O texto da senha não passa mais por baixo do botão.
- `sw.js` v39.

### v1.27.0 — 18/12/2026
- **Incidente:** às 12:18 uma função temporária (`zsGuardarToken`, do ZapSign) rodada no editor gravou uma chave com `setProperties(..., true)`, que **apaga todas as outras** Propriedades do Script. Foram junto o `PEPPER`, as planilhas (`ID_*`), as chaves do Dropbox e outras. Sem o PEPPER nenhuma senha nem sessão confere: o portal caiu para todos às 13:54. O PEPPER é sorteado e não tinha cópia; foi criado um novo e as senhas de todos voltaram para o CPF (9 já estavam no CPF, 23 voltaram).
- **`apps-script/Guardiao.gs` (novo) — protocolo de segurança, 3 camadas independentes:**
  1. cópia de toda propriedade de configuração (PEPPER, `ID_*`, `ABA_*`, `DROPBOX_*`, `ZAPI_*`, pastas…) nas **Propriedades do Documento**, um cofre que `setProperties(..., true)` e `deleteAllProperties()` não alcançam;
  2. `hash_()` pede o PEPPER a `pepperSeguro_()`: se sumiu, volta da cópia no mesmo pedido de login;
  3. gatilho `guardiaoVerificar` a cada 5 min devolve o que sumiu e, se o PEPPER for **trocado**, volta o original. Tudo fica na aba LOG, ação `GUARDIAO` (guardada 180 dias, como as de segurança).
  - Conferir: `guardiaoStatus()` (só nomes, nunca valores). Testar: `guardiaoAutoteste()`. Apagar uma configuração de propósito: `guardiaoEsquecer('CHAVE')`. Trocar o PEPPER de propósito: `guardiaoTrocarPepper_DESTROI_SENHAS()`.
- `Codigo.gs`: `hash_` usa `pepperSeguro_()`; `definirPepper()` não cria outro PEPPER se houver cópia; `GUARDIAO` entra em `ACOES_SEGURANCA`.
- **Regra para quem mexe no Supervisorio:** nunca `setProperties(obj, true)` nem `deleteAllProperties()`. Para gravar uma chave, `setProperty('CHAVE', valor)`.

### v1.26.3 — 18/12/2026
- **Status RDO:** desfeita a v1.26.2 a pedido. Voltam os 4 botões da v1.26.1 (Validar, Stand-by, Stop-work EW, Stop-work Cliente) em grade 2x2.
- `sw.js` v38 (acima da v37 da v1.26.2, para os navegadores pegarem a tela de volta).

### v1.26.1 — 18/12/2026
- **Status RDO:** botões da validação organizados. Linha de status em cima (bolinha + quem decidiu, com **Desfazer** como link no canto) e os 4 botões numa grade 2x2 fixa: Validar / Stand-by em cima, Stop-work EW / Stop-work Cliente embaixo. A decisão atual fica preenchida com a cor em vez de sumir. Só aparência; servidor igual.
- `sw.js` v36.

### v1.26.0 — 18/12/2026
- **Status RDO:** dois botões novos na validação do RDO, **Stop-work EW** e **Stop-work Cliente** (bolinha vermelha). Nenhuma decisão pede motivo escrito (nem o Stand-by): o botão já diz o motivo.
- Placar ganha o item **Stop-work**. A linha do RDO mostra a decisão e quem decidiu para todos.
- `apps-script/ValidacaoRDO.gs`: decisões `STOP_EW` e `STOP_CLIENTE`; leitura pública ganha `stopEw` e `stopCliente` (sem nome). Publicado no Apps Script como versão 92.
- `sw.js` v35.

### v1.25.0 — 18/12/2026
- **Status RDO: botão Stand-by na validação do RDO.** Cada RDO novo tem **Validar** (verde) e **Stand-by** (laranja,
  motivo obrigatório); sem decisão fica **aguardando** (amarelo). Dá para trocar a decisão e desfazer. O placar ganha
  "Em stand-by". Invalidar ficou de fora a pedido (18/12).
  - `apps-script/ValidacaoRDO.gs`: coluna `validado` guarda SIM ou STANDBY; coluna nova `motivo` (o cabeçalho da aba
    RDO_VALIDACOES ganha a coluna no primeiro clique). Leitura pública (`?acao=rdoValidacoes`) mantém `validacoes` só
    com os SIM e ganha `standby` — sem nome, matrícula nem motivo. Também entra no repositório o que já estava
    publicado e faltava aqui (`chaveParqueRdValid_` e a regra nova de `mesmaPessoa_`, de 17/12).
  - Quem decide: Líder de HUB que é supervisor do card do parque na Reunião Diária (como antes) e a matrícula 166
    (Robson) em **todos** os parques (`RDO_VALIDA_TODOS`).
- **Matrícula 166 com acesso a tudo no portal** (permanente): avalia por qualquer setor mesmo com a lista de avaliadores
  ligada (`AVAL_MATRICULAS_QUALQUER_SETOR` no `Avaliacao.gs`) e atende Chamados sempre, mesmo se a propriedade
  CHAMADOS_ATENDENTES mudar (`Chamados.gs`). O resto já liberava (ADMIN ou listas com a 166).
- Apps Script instalado e publicado em 18/12/2026 (versão 91). Testes locais: 33 + 7 casos. `sw.js` v34.

### v1.24.0 — 18/12/2026
- **Finalizar na Reunião Diária conclui o projeto no portal.** Antes, o botão Finalizar só gravava em `RD_Finalizados`:
  o projeto seguia em Projetos em Andamento e o Status RDO continuava esperando RDO (UDV 1, UDV 2 e TUCANO 2, 16/12).
  - `apps-script/SyncReuniaoDiaria.gs` (entra no repositório como está publicado + a correção): a cada 10 min, registro
    FINAL de `RD_Finalizados` dos últimos 45 dias, de parque que não está mais na Reunião Diária, conclui o único projeto
    ativo do mesmo nome com fim depois do início: `fim` = data do registro, status concluído. Periódica não conclui;
    dois projetos ativos com o mesmo nome não são tocados.
  - `apps-script/Avaliacao.gs` (substituído pela versão publicada, que estava fora do repositório + a correção): na
    união PRJ × Reunião Diária de 09/12, fica o registro da Reunião Diária quando só ele tem avaliações, para as já
    feitas não sumirem do Bloco 5 nem da tela de Avaliação.
  - Colado e publicado no Supervisorio em 18/12/2026; conferido: os três saíram da lista ativa e as avaliações seguem.

### v1.23.0 — 17/12/2026
- **Status RDO: os números do quadro do RDO da Reunião Diária em cada card.** % Planejado e Avanço (com barras;
  Avanço verde quando alcança o planejado, laranja quando está atrás), dias realizados, data início e prev. fim,
  e Stand by / Produtivo / Setup / Garantia. "Sem histórico confiável" e "Sem atividades lançadas" como na RD.
  Com os números, a barra antiga (Avanço digitado no RDO) sai do card, como já saiu da RD.
  - **Mesma regra da RD, copiada e não reescrita:** `apps-script/PercentuaisRDO.gs` é gerado por
    `apps-script/gerador-percentuais/gera_pct.js`, que recorta sem alterar as 21 funções e 7 tabelas do
    `dashboard-reuniao-diaria.html` (RD v1.16.0). Mesmos dados também: API pública da RD + abas analise e
    Reparos pelo mesmo gviz. Conferido em 17/12/2026: **540 de 540 RDOs** dos últimos 60 dias iguais aos da RD.
  - Regra mudou na RD? Rodar o gerador (instruções no topo dele) e colar o `PercentuaisRDO.gs` novo.
  - Custo: leitura da API da RD e das duas abas a cada 10 min (cache em pedaços), só com o Status RDO aberto;
    RDO novo fora da conta força releitura, no máximo a cada 2 min. A Validação passa a usar a mesma leitura
    da API (`rdApiDados_`, uma por execução). Falha = card sem números, o resto da tela segue.
  - Só RDOs com Data_exp nos últimos 60 dias têm números. Teste no editor: `testarPercentuaisRdo()`.
- `sw.js` v33.

### v1.22.0 — 17/12/2026
- **Status RDO: validação do RDO pelo Líder de HUB.** Cada RDO enviado a partir de **18/12/2026** ganha, no card,
  a linha "Aguardando validação do Líder de HUB" (bolinha amarela) ou "Validado por NOME · data hora" (verde).
  Placar novo "Aguardando validação" quando houver pendente.
  - **Quem valida:** só quem tem **Líder de HUB** na coluna FUNÇÃO da MINI MASTER **e** aparece como
    **Supervisor** do card do parque na Reunião Diária (nome da RD casado com o nome completo da MINI MASTER:
    primeiro nome igual e demais partes presentes). Só para essa pessoa aparecem os botões **Validar** /
    **Desfazer**; a tela também lista os parques dela. ADMIN e DIRETORIA não validam.
  - A conferência é refeita no servidor a cada clique (data e parque vêm da planilha do RDO, não da tela).
  - Unidade = **um RDO** (ID da aba Relatorios), não parque + dia: um parque pode mandar mais de um por dia.
  - Gravado na aba **RDO_VALIDACOES** da planilha do portal (nasce sozinha). Desfazer apaga a linha; o LOG
    guarda o histórico (`RDO_VALIDAR`). Nada é escrito na planilha do RDO.
  - Parque sem card na RD (hoje: Baixa do Feijão 1, Tucano 2, UDV 1 e 2) não tem quem valide: fica amarelo.
- Novo `apps-script/ValidacaoRDO.gs` (supervisores lidos da API pública da RD, cache 10 min, com reserva da última
  leitura boa). `SupervisaoCampo.gs`: o RDO passa a trazer o **ID** (cache `rdo_dados_v2`) e o `rdoStatus`
  devolve `validacao`. `Codigo.gs`: ação `rdoValidar` e `doGet(e)` com `?acao=ehsValidacoes` e
  `?acao=rdoValidacoes` (leitura pública para a Reunião Diária: só ID, data e parque dos últimos 21 dias).
- Data de início: propriedade opcional `RDO_VALID_INICIO` (aaaa-mm-dd). Teste no editor: `testarValidacaoRdo()`.
- `sw.js` v32.

### v1.21.1 — 16/12/2026
- **Portal fora de vista não consulta o Apps Script.** Dentro do Painel Geral o portal é um iframe que fica
  escondido quando a pessoa troca de aba no Painel, mas para ele a aba continuava "visível" (`document.hidden`
  falso). Com isso a Solicitação de Materiais (20 s), Projetos em Andamento (20 s), Gantt de Campo (60 s),
  Frota — Atividades (90 s) e o sino (2 min) seguiam buscando dados sem ninguém olhando: até ~210 execuções
  por hora por pessoa. Agora todos param com a tela fora de vista e atualizam na hora ao voltar.
  - Novo `assets/tela.js`: `telaVisivel()` (aba escondida ou iframe escondido, que mede 0 × 0) e
    `aoVoltarATela(fn)`. Na dúvida conta como visível, para nunca deixar de atualizar quem está olhando.
  - Carregado logo depois de `config/config.js` no `index.html`, em `chamados`, `frota-atividades`,
    `gantt-campo`, `mobilizacao`, `projetos-andamento` e `solicitacao-materiais`. Toda página que usar
    `assets/notificacoes.js` precisa carregar o `tela.js` antes.
  - Solicitação de Materiais, Frota — Atividades e Projetos em Andamento passam também a atualizar ao voltar
    para a tela (antes, só no timer).
- `sw.js` v31 (com `assets/tela.js` na lista).

### v1.21.0 — 16/12/2026
- **Solicitação de Materiais, aba EPIs: kit padrão por cliente e função.** Além do **Cliente** (GE, Nordex,
  Siemens, Outros), agora há uma linha **Função** (Líder, N1 e N2, N3). Escolher os dois preenche de uma vez os
  EPIs do kit do formulário FM-14-CO (6 PDFs "Requisição-&lt;CLIENTE&gt; &lt;FUNÇÃO&gt;"). Siemens e Nordex usam o mesmo kit.
  Trocar de cliente ou de função tira o kit anterior (só o que ninguém mexeu) e põe o novo.
  - **Todos:** protetor auricular, óculos incolor e fumê, capacete, luva multitato, joelheira e balaclava.
  - **GE:** mais a luva Impact Plus (713). Líder e N1/N2 levam respirador 6800 3M (653), cartucho 60926 (630) e película.
  - **Siemens/Nordex:** mais luva vaqueta (641) e perneira. Líder e N1/N2 levam respirador 6800 (653), cartucho 6003
    (630), filtro 5N11 (634), retentor (656) e película.
  - **Líder:** mais Tyvek (66), protetor solar 1 L, 2 caixas de luva cirúrgica e pasta de documentos.
  - **Calça, camisa e bota** continuam vindo do tamanho do técnico (MINI MASTER): 2 calças, 2 camisas e 1 bota. Na
    Siemens/Nordex vêm também 1 calça RF e 1 camisa RF no mesmo tamanho. O ID segue a tabela de tamanhos do FM-14-CO
    (`ID_TAMANHO_FM14`): calça M/G/GG/XXG = 613/611/612/613, camisa 623/621/622/623, calça RF M/G = 670/615,
    camisa RF M/G = 671/625, bota 41/42/45 = 604/605/601 (41 na Siemens/Nordex Líder = 605). Tamanho fora da tabela
    é achado pela descrição do catálogo, como antes. O 671 foi acrescentado no fim do catálogo de EPIs.
  - **Película, pasta de documentos e perneira** não têm ID: entram sozinhas em "Itens que não estão na lista".
  - A função fica gravada no card (`funcaoEpi`) e aparece na etiqueta do quadro ("NORDEX · N1 e N2").
  - **"Outros"** continua com a lista antiga (Honeywell, sem quantidade) e sem função.
- **Os IDs são os do FM-14-CO, sem "correção" pelo catálogo.** São códigos nossos e têm a interpretação deles
  (ex.: 630 é o cartucho da GE e o da Siemens; 613/623 valem para M e XXG).
- `sw.js` v30.

### v1.20.1 — 14/12/2026
- **Mobilização de Equipes retirada do portal**, a pedido. O card MOB saiu do menu, e os avisos da Mobilização não
  aparecem mais no sino para ninguém. A v1.19.0 (start pela Reunião Diária e card de troca) foi desfeita no site.
  O código dela ficou guardado no ramo local `guardado-mobilizacao-v1.19.0`.
- Os Chamados TI/DEV (v1.20.0) e o restante do portal continuam iguais.
- `sw.js` v29.

### v1.20.0 — 14/12/2026
- **Chamados TI/DEV (card CHM).** Quem precisa de algo de TI (computador, celular, internet, e-mail, acessos,
  impressora, programas) ou de DEV (portal, Ferramenta de campo, dashboards, planilhas, sistema novo) abre o
  pedido em `modulos/chamados.html`: tipo, categoria, prioridade (Baixa, Média, Alta, Urgente), título, descrição
  e até 3 prints ou PDFs (o print pode ser colado com Ctrl+V; imagens são reduzidas antes de subir).
  - Status: Aberto → Em atendimento → Aguardando solicitante → Concluído (ou Cancelado). Cada chamado tem a
    conversa e o histórico das mudanças. Código no formato CHM-0001.
  - Quem abriu vê só os próprios chamados, responde, cancela e reabre (explicando o motivo).
  - Quem atende (matrículas em `CHAMADOS_ATENDENTES`, hoje a 166) vê todos, com contadores, assume, pede
    informação, muda status e prioridade e conclui (descrevendo a solução).
  - Avisos no sino: chamado novo e resposta de quem abriu (para quem atende); "precisa de você", resposta e
    conclusão (para quem abriu). Link direto: `chamados.html?id=7`.
- Apps Script: arquivo novo `Chamados.gs` + 5 linhas no `doPost`. Rodar `configurarChamados` uma vez: cria as abas
  CHAMADOS e CHAMADOS_MSG na planilha do portal e a pasta "Extreme Wind — Anexos de Chamados" no Drive.
- `sw.js` v27.

### Prévia v1.25.0 da Mobilização (entrou na v1.35.0) — 23/12/2026
- **Viagem lançada no Painel marca o card sozinha** (`apps-script/MobilizacaoEquipes.gs`, `modulos/mobilizacao.html`).
  O servidor lê a planilha MOB_DESMOB_EVENTOS (aba EVENTOS) da tela "Mob e Desmob" do Painel, pelas colunas do cabeçalho
  (ID_EVENTO, DATA, TIPO, MAT, PARQUE, CHEGADA, PLANO), com cache de 5 min. Casa o evento com a pessoa do card pela
  matrícula + ParkID da Reunião Diária (`rd_park_id`; na TROCA, o do card pai), só eventos a partir de 30 dias antes do card.
  Passagem = OK com a MOB lançada; Check-in = OK quando a chegada (ou a saída) já passou; Retorno = OK com a DESMOB depois
  da MOB, quando a data já passou. Marca como `por: 'PAINEL'` (sublinhado azul, igual à VAGAS MESTRE), só na leitura,
  sem gravar na aba. Marcação manual (OK ou bloqueado) sempre vence.
- Bloco novo no card, da etapa Logística em diante: "Viagem (Mob e Desmob do Painel)" com o botão "Lançar viagem no Painel".
- Planilha do Painel trocável pela propriedade `MOB_VIAGENS_ID`. Se a conta do servidor não tiver acesso, o card mostra
  o erro e os itens continuam manuais.

### Prévia v1.24.0 da Mobilização (entrou na v1.35.0) — 23/12/2026
- **Mobilização legível no celular** (`modulos/mobilizacao.html`, só telas até 600 px; mesmo visual).
  Quadro: colunas empilhadas (as vazias encolhem, sem arrastar para o lado). Card: cada pessoa vira uma ficha com o nome do item acima de cada botão; "Todos OK · <item>" acima das fichas; Voltar etapa / Avançar fixos no rodapé (Incluir pessoa e Reconferir ficam no corpo). Painel: números em 2×2 e Bloqueios/REQs em fichas.
  No computador só muda o rodapé do card: Incluir/Reconferir numa linha e Voltar/Avançar na de baixo.

### Prévia v1.23.0 da Mobilização (entrou na v1.35.0) — 17/12/2026
- **A Reunião Diária avisa o start.** Quando a Reunião avança um projeto para o Bloco 2, ela manda um aviso ao portal
  (ação `mobAvisoRD`, sem login: só faz o portal ler a Reunião na hora, o que é seguro repetir; no máximo 1 leitura a
  cada 20 s). O card nasce na hora, em vez de esperar até 15 min. A tela mostra "🚀 A Reunião Diária deu o start" e
  destaca o card novo; a leitura de 15 min continua como reserva se o aviso falhar.
  Precisa de 3 linhas no `dashboard-reuniao-diaria.html` (pacote separado, depende de autorização do dono da Reunião).
- **Escolher pessoas mostra só quem está disponível.** Saem da lista: quem está na equipe de um projeto em Parques
  Ativos (Bloco 1) da Reunião, mesmo que a VAGAS MESTRE ainda diga Reserva; quem não está em Reservas/Aguardando
  convocação; quem já está em outra mobilização ou neste card. A janela diz quantos ficaram de fora e por quê.
  A caixa "Só disponíveis" saiu (agora é sempre). O servidor recusa de novo na hora de incluir.
  A equipe que a própria Reunião montou entra no card como veio (sem esse filtro).
- Apps Script: só o `MobilizacaoEquipes.gs` + 1 linha no `doPost` (`mobAvisoRD`).

### Prévia v1.22.0 da Mobilização (entrou na v1.35.0) — 17/12/2026
- Mobilização ganha duas etapas, a pedido do usuário:
  - **Almoxarifado** (depois da Documentação/EHS). A requisição é feita **só na Solicitação de Materiais** (para não
    ter dois lugares de pedir): o supervisor faz a REQ lá escrevendo o código da mobilização (ex.: MOB-0002) no
    projeto ou nas observações, e ela aparece sozinha no card; ou a Coordenação vincula uma REQ que já existe.
    A Mobilização só lê a coluna da REQ no quadro de Materiais: separação OK quando a REQ sai da coluna Separação
    (Envio, Em deslocamento ou Concluído). Substitui o antigo item "Kit EPI (REQ)" da Logística.
  - **Integração** (antes de Mobilizado): integração no cliente (Segurança, por pessoa; saiu da EHS) e a coleta do
    material no dia da integração = REQ em Concluído no quadro de Materiais. A data da integração vem da Reunião Diária.
- Novo setor **Almoxarifado** no sino (antes caía junto da Logística). "Devolução do material" na Desmobilização passa ao almoxarifado.
- A troca agora junta no card original só depois da Integração.
- Apps Script: ações `mobVincularReq` e `mobReqs` (2 linhas novas no `doPost`); a aba MOB_CARDS ganha as colunas `data_integracao`
  e `almox` (REQs vinculadas). A Mobilização só lê a aba MAT_CARDS; o Materiais.gs não muda.

### v1.19.0 — 14/12/2026
- **Mobilização: o start vem da Reunião Diária.** A mobilização só nasce quando a Reunião Diária avança o projeto
  para o Bloco 2 (Mobilização). O portal confere a Reunião a cada 15 minutos (e ao abrir a tela) e cria o card
  sozinho, com parque, cliente, datas (Data + Duração), supervisor, cidade, as vagas e as pessoas da equipe montada
  lá (achadas pelo nome na VAGAS MESTRE). O botão "Novo pedido" saiu; entrou "Puxar da Reunião Diária".
  - O portal só **lê** a Reunião (mesmo endereço público que o site dela usa). Nada é gravado na planilha nem no
    Apps Script da Reunião, que são de outro setor.
  - Se a Reunião voltar o projeto para o Bloco 3 ou apagá-lo depois do start, o card ganha a etiqueta
    "Reunião: ..." e a Coordenação recebe aviso no sino. O card não é cancelado sozinho.
  - Card cancelado não volta a nascer da Reunião.
- **Troca de integrante.** O botão **Trocar** na pessoa tira ela do card e abre um card de troca (ex.: MOB-0003-T1)
  só para a vaga dela. A coluna **Troca** aparece no quadro só quando há troca esperando substituto. Escolhido o
  substituto, o card de troca anda pelo fluxo (Seleção → Convocação → EHS → Logística) e, quando alcança a etapa do
  card original (ou passa da Logística), o substituto entra no original e o card de troca some.
  - Enquanto a troca anda, a vaga não conta como faltando no original. Cancelar o original cancela as trocas dele.
- Apps Script: `MobilizacaoEquipes.gs` atualizado + 2 linhas no `doPost` (`mobTrocar`, `mobPuxarRD`). A aba MOB_CARDS
  ganha 7 colunas no fim (sozinha). Rodar de novo `configurarMobilizacao` para ligar a leitura a cada 15 minutos.
- `sw.js` v28. (Publicada depois da v1.20.0, que subiu antes por pedido.)

### v1.18.1 — 14/12/2026
- **Sino de notificações liberado para todos**, com a faixa "🧪 Em testes" no topo da lista, igual à da Frequência e Assiduidade.
- A **Mobilização de Equipes** continua só para a matrícula 166 (`MOB_TESTE_MATRICULAS` em `config/config.js`).
  Os avisos da Mobilização também só aparecem para quem está nessa lista, porque os outros ainda não abrem a tela.
- O contador do sino passa a vir da própria lista (`notifListar`), para não contar avisos escondidos.
  Nada mudou no Apps Script.
- `sw.js` v25.

### v1.18.0 — 14/12/2026
- Novo módulo **Mobilização de Equipes** (`modulos/mobilizacao.html`, card verde-água "MOB" no menu). Leva um pedido
  ("X pessoas de tal perfil no parque Y") até a equipe no parque, em 7 etapas: Pedido → Seleção → Convocação →
  Documentação/EHS → Logística → Mobilizado → Desmobilização.
  - Cada etapa tem itens por pessoa, e cada item é de um setor (ex.: ASO = RH, Integração = Segurança,
    Veículo = Frota). Só quem é do setor marca. Bloquear exige motivo. O card só avança com tudo OK nesta etapa
    e nas anteriores. Quem entra no meio, numa substituição, aparece com as pendências das etapas que já passaram.
  - Coordenam (criar pedido, escolher pessoas, avançar, voltar, cancelar): perfis ADMIN e SUPERVISOR, setor
    Coordenação e a matrícula 166. ADMIN e 166 podem marcar qualquer item, para destravar.
  - Número **MOB-0001** dado pelo servidor.
  - A mesma pessoa não entra em duas mobilizações em andamento. Exceção: quem já está na Desmobilização da anterior.
  - **Pessoas vêm da VAGAS MESTRE** (RH & DP/8 - VAGAS, aba BANCO DE DADOS). Todo dia às 6h o portal baixa a
    planilha do Dropbox e copia para a aba MOB_BASE, só leitura: a VAGAS MESTRE nunca é alterada. Há também o
    botão "Atualizar VAGAS MESTRE". Disponível = RESUMO GESTAO A VISTA em RESERVAS ou AGUARDANDO CONVOCAÇÃO.
  - Verificações automáticas ao incluir a pessoa (sublinhado azul; o setor pode corrigir):
    - perfil (RESUMO IGOR; LÍDER = PERFIL "LIDER");
    - treinamentos que o perfil pede (ART/BST/BRT/BTT);
    - no México, passaporte e visto válidos até o fim;
    - TDOC do parque (colunas "SIE - SÃO VITOR - BA" etc.).
    A VAGAS MESTRE não tem validade de certificação: "Certificações válidas" é marcado pela Segurança.
  - Ao chegar em Mobilizado, a tela mostra a lista para montar a equipe na **Reunião Diária**, que continua sendo
    a fonte única das equipes. O portal não grava na planilha da Reunião.
- Novo **sino de notificações** (`assets/notificacoes.js`) no portal e no módulo de Mobilização. Cada pessoa vê
  o que é dela, do seu setor (campo "setor" do cadastro) ou do seu perfil.
  - Avisos da mobilização:
    - "N itens para a Segurança";
    - bloqueios;
    - "pronta para avançar";
    - "começa em N dias e ainda não está no parque".
  - Os avisos somem sozinhos quando resolvidos. Clicar no aviso abre o card.
  - Qualquer módulo pode usar o sino com `notifSincronizar_()` / `notificar_()` (Notificacoes.gs).
- Apps Script (Supervisorio): arquivos novos `Notificacoes.gs` e `MobilizacaoEquipes.gs` + 14 rotas no `doPost`
  do `Codigo.gs`.
  - Abas novas na planilha do portal: NOTIFICACOES, MOB_CARDS, MOB_PESSOAS, MOB_LOG e MOB_BASE.
  - Rodar `configurarMobilizacao()` uma vez. Ela cria as abas, faz a primeira cópia e liga a rotina das 6h.
  - Testes: `testarMobilizacao()` e `testarNotificacoes()`, que mostra quem cai em cada setor.
  - Passo a passo: Dropbox `17 - SITE E APP (DASHBOARDS)/_scripts/mobilizacao_equipes/INSTALAR.md`.
- **Em teste:** card, tela e sino aparecem só para a matrícula 166 (`MOB_TESTE_MATRICULAS` em `config/config.js`).
  Para liberar para todos, deixe a lista vazia (`[]`).
- `sw.js` v24.

### v1.17.1 — 10/12/2026
- **Frequência e Assiduidade:** escolha do **Mês** passou para o cartão "Por técnico", na ponta direita (ao lado de Projeto e Técnico). Em cima fica só o **Baixar PDF**. Sem dados no mês, o cartão continua aparecendo com a escolha do mês.

### v1.17.0 — 10/12/2026
- **Frequência e Assiduidade:**
  - Liberação automática na **segunda 14/12/2026 (00:00)**: até lá só a matrícula 166; a partir daí todos os perfis ADMIN, SUPERVISOR e DIRETORIA (card do menu, tela e Frequencia.gs olham a mesma data).
  - Aviso fixo no topo: "Em testes — os números podem mudar enquanto conferimos o bot".
  - Barra de cima só com a escolha do **mês** (de Novembro/2026 até o mês atual, até ontem) e o **Baixar PDF**. Saíram De/Até, Cliente, Parque e Técnico.
  - Escolha de **Projeto** e busca de **Técnico** agora ficam dentro do cartão "Por técnico" e filtram só as caixas; o PDF sai do projeto/técnico escolhido ali (ou de todos).
  - **Atenção:** o Frequencia.gs mudou (liberação por data) — colar no Supervisorio e fazer Nova versão antes de segunda.

### v1.16.0 — 10/12/2026
- **Frequência e Assiduidade:**
  - "Por técnico" sobe para logo depois do gráfico "Assiduidade por dia".
  - Caixas no tom da Reunião Diária (escuro: projeto #0F2A40, equipe #123350, linhas #1E4363; claro: #F4F7FA / branco).
  - Matrícula junto do nome ("248 Mezac Rocha"); a coluna "Mat." saiu.
  - **Cruzamento RDO × ponto com tolerância de 20 min:** colunas **Entrada ±20 min** e **Saída ±20 min** (% das entradas/saídas até 20 min antes ou depois do horário do RDO), também no topo de cada caixa e no placar.
  - **Mapa de presença mais fácil de ler:** técnicos agrupados por projeto e equipe (os mesmos das caixas), matrícula + nome, dia da semana embaixo de cada data, quadrados maiores, coluna "Dias certos" (ex.: 11 de 20) e legenda que diz o que cada cor significa.
- `sw.js` v21.

### v1.15.0 — 10/12/2026
- **Frequência e Assiduidade — caixas seguem os projetos ativos da Reunião Diária:** a tela lê a mesma API pública da RD (só leitura) e monta uma caixa por projeto ativo (Parques Ativos, sem vaga em branco) e, dentro, uma por equipe, com os técnicos que estão hoje naquele card. Os números de cada técnico são todos os dias de RDO dele no período, de qualquer parque; quando o RDO é de outro parque, ele aparece embaixo do nome (ex.: "RDO: BAIXA DO FEIJÃO 1"). Técnico da RD sem RDO no período aparece com "sem RDO no período"; projeto sem nenhum RDO também. Quem teve RDO no período e hoje não está em nenhum card ativo vai para "Fora dos projetos ativos da Reunião Diária". Com filtro de cliente/parque/técnico, só aparecem equipes com dados. Se a RD não responder, a tela volta a agrupar pelo parque do RDO.
- `sw.js` v20.

### v1.14.2 — 10/12/2026
- **Frequência e Assiduidade — tela mais larga:** a página passa a usar até 1920 px de largura (antes 1180 px), com margem lateral proporcional à tela. Placar numa linha só em telas grandes, gráficos mais largos e até 3 equipes lado a lado dentro da caixa do projeto. Só esta tela muda; o resto do portal segue igual.
- `sw.js` v19.

### v1.14.1 — 10/12/2026
- **Frequência e Assiduidade — "Por técnico" em caixas:** uma caixa por projeto (com dias no RDO, frequência, assiduidade, horário errado, local errado e dif. RDO > 20 min do projeto) e, dentro dela, uma caixa por equipe (lado a lado na tela larga), cada uma com os mesmos indicadores e a tabela dos seus técnicos: matrícula, dias no RDO, faltas, frequência, assiduidade e as três porcentagens. Atrasos, saídas antecipadas, batida sem saída, horas e nota de local continuam no placar e no PDF.
- `sw.js` v18.

### v1.14.0 — 10/12/2026
- **Frequência e Assiduidade — "Por técnico" dividido por parque e equipe:** cada parque tem uma linha de resumo; dentro dele, uma linha por equipe (a do RDO de cada dia) e os técnicos dessa equipe. Quem passou por mais de uma equipe aparece em cada uma, com os dias daquela equipe. A ordenação pelo título da coluna vale dentro de cada equipe. Nome curto na tabela (nome completo ao passar o mouse); última linha = geral.
- **Três porcentagens novas** (no placar, nas linhas de parque/equipe e por técnico): **Horário errado** (entrada depois do início do RDO ou saída antes do fim, sobre as batidas), **Local errado** (marcação a mais de 10 km da subestação ou na hospedagem, sobre as marcações com local) e **Dif. RDO > 20 min** (entrada ou saída mais de 20 min antes/depois do RDO). Tucano: local "—" até confirmar a subestação de referência (`LOCAL_SEM_REF`).
- `sw.js` v17.

### v1.13.0 — 09/12/2026
- **Frequência e Assiduidade: botão 📄 Baixar PDF**, no mesmo padrão dos relatórios do bot Ponto x RDO (faixa azul com o logo, indicadores, resumo por parque, uma página por parque e a página de referência das subestações). O tipo segue o período escolhido: 1 dia = **Diário** (técnicos de cada parque com distância de cada batida, ocorrências, situação e a conferência ponto × carro do rastreador Kratos); até 7 dias = **Semanal** (grade técnico × dia); mais que isso = **Mensal** (totais por técnico e faixa dia a dia). Respeita os filtros de cliente, parque e técnico. Arquivo novo `modulos/frequencia-assiduidade-pdf.js` (jsPDF + AutoTable, carregados só no clique).
- `apps-script/Frequencia.gs`: coluna nova **detalhe** na aba FREQ_DIARIO (JSON com distâncias, conferência com o carro, hospedagem, subestação e placa). A aba da v1.12.0 ganha a coluna sozinha no próximo envio do bot. **Instalação (Supervisorio):** colar o arquivo por cima e fazer **Nova versão**; depois o bot reenvia o período.
- `sw.js` v16.

### v1.12.0 — 09/12/2026
- **Dashboard de Frequência e Assiduidade** (card FRQ, só ADMIN, SUPERVISOR e DIRETORIA): `modulos/frequencia-assiduidade.html`. A equipe do dia é a do RDO; as batidas vêm do Sólides Ponto, conferidas pelo bot Ponto x RDO. Mostra frequência (dias com batida), assiduidade (dias completos e no horário), faltas, atrasos, saídas antecipadas, batidas sem saída, horas ponto − RDO e nota de local; gráficos por dia e por parque, onde as batidas foram feitas (parque até 5 km da subestação, aceitável 5–10 km, trajeto, hospedagem, sem local), mapa de presença técnico × dia e tabela por técnico.
- `apps-script/Frequencia.gs` (novo): aba FREQ_DIARIO na planilha do portal. `frequenciaDados` (tela, com sessão e perfil) e `frequenciaGravar` (bot, com a chave FREQ_CHAVE das Propriedades do script; reenviar um dia substitui as linhas daquele dia).
- **Instalação (Supervisorio):** colar o arquivo; no `doPost` do `Codigo.gs` acrescentar `case 'frequenciaDados': resposta = acaoFrequenciaDados_(corpo); break;` e `case 'frequenciaGravar': resposta = acaoFrequenciaGravar_(corpo); break;`; rodar `configurarFrequencia()` (cria a aba e a chave do bot) e fazer **Nova versão** da implantação.
- `sw.js` v15.
- **Em teste, só para o Robson (matrícula 166):** o card, a tela e o servidor conferem a matrícula. Para liberar aos perfis ADMIN/SUPERVISOR/DIRETORIA: tirar a linha `matriculas` do card FRQ em `config/modulos.js`, esvaziar `MATRICULAS_TESTE` na tela e `FREQ_MATRICULAS_TESTE` no `Frequencia.gs` (e Nova versão). O `index.html` passou a aceitar o campo opcional `matriculas` nos cards.

### v1.11.0 — 09/12/2026
- **Validação do EHS aparece na Reunião Diária.** Quando alguém marca **Autorizado = Sim** num report do **Status RD EHS**, o dia daquele parque fica **verde** no quadro Segurança / EHS da Reunião Diária, mesmo com DDS "Não" ou item NÃO CONFORME. Marcado Não ou sem marcação: o quadro fica como antes.
- `apps-script/EhsValidacaoPublica.gs` (novo): leitura pública por GET `?acao=ehsValidacoes`, que devolve só data, parque e SIM/NÃO dos últimos 21 dias (sem matrícula nem nome), com cache de 60 s. É assim porque a planilha do portal é privada e a do RDO não pode receber escrita nossa (REGRAS_AUTOMACAO).
- **Instalação (Supervisorio):** colar o arquivo; no `Codigo.gs`, trocar `function doGet() {` por `function doGet(e) {` (a versão publicada não tem o parâmetro) e pôr como 1ª linha `if (e && e.parameter && e.parameter.acao === 'ehsValidacoes') return ehsValidacoesResposta_();`; rodar `testarEhsValidacoes()` e fazer **Nova versão** da implantação.
- O lado da Reunião Diária é o pacote `AUTORIZADO_2026-12-09_ehs-validado-verde`, publicado no site extreme-wind-app-mobile v1.7.0 (commit 70775bf, 09/12/2026, autorizado pelo Robson).

### v1.8.0 — 07/12/2026
- **Planilha da Logística preenchida pelo próprio portal, sem depender de PC ligado.** Arquivo novo: `apps-script/PreencherLogistica.gs`. Faz no servidor do portal o que o `preencher_logistica_portal.py` (Dropbox, `_scripts`) fazia num computador:
  - baixa a `Controle_Logistico_Requisicoes.xlsx` do Dropbox;
  - preenche só as células **vazias** das colunas H a N da aba Sheet1, a partir da situação dos cards na aba ENVIOS_PORTAL (data da coleta e EM TRAJETO ao entrar em Em deslocamento; ENTREGUE e data da assinatura quando o comprovante é validado; ENTREGUE quando o card é concluído e o Almoxarifado já marcou ENVIADO);
  - devolve a planilha ao Dropbox.
- Proteções:
  - confere célula por célula que nada mais mudou, e que os outros arquivos do .xlsx ficaram iguais;
  - faz backup em `backups_fila` antes de gravar;
  - só grava se a planilha não mudou desde o download (rev do Dropbox). Se alguém da Logística salvou no meio, adia para a rodada seguinte;
  - não grava se houver cópia em conflito na pasta.
- O relatório continua em `02 - ENTREGA MATERIAIS/preenchimento_logistica_portal.json`, e cada rodada é registrada na aba LOG (ação `MAT_PLANILHA`).
- Testado fora do Google com uma cópia da planilha real: o resultado ficou byte a byte igual ao do script Python.
- **Instalação:**
  1. Colar o arquivo no editor do Apps Script e salvar.
  2. Rodar `testarPreencherLogistica()`, que só simula.
  3. Rodar `testarGravacaoEmCopia()`, que grava `backups_fila/TESTE_...xlsx`. Abrir esse arquivo no Excel para conferir.
  4. Rodar `configurarPreencherLogistica()`, que cria o acionador de 30 em 30 minutos. Ele só age de segunda a sábado, das 07:30 às 20:00.

  Não precisa de nova implantação. Para desligar: `desligarPreencherLogistica()`.

### v1.7.0 — 07/12/2026
- **Status RD EHS — botão do Bot EHS no card do report.** Cada card de "Reportes encontrados" ganha um botão **"Bot: …"** que abre uma caixinha com os pontos que o Bot EHS achou naquele report (ATENÇÃO / OBS / INFO, padrão do cliente e hora da análise). É aqui que a equipe valida; o técnico não vê nada e não é barrado. A validação continua sendo o **Autorizado Sim/Não**.
  - Cores: vermelho = tem ATENÇÃO; laranja = só observação; verde = "nada a apontar"; tracejado = "aguardando análise" (o bot roda a cada 30 min).
  - Sem o bot instalado o card fica exatamente como antes (o botão não aparece).
- **De onde vem:** o Bot EHS roda no projeto do **RDO** (`BotEHS.gs`, Site de campo) e grava a aba **"Bot EHS - Observações"** na planilha do RDO. O portal só lê essa aba, casando por **data + parque** (report reenviado = vale o mais novo).
- Arquivos: `apps-script/BotEHSPortal.gs` (novo), `apps-script/StatusEHS.gs` (1 linha no `acaoEhsStatus_`), `modulos/status-ehs.html` (botão + caixinha), `sw.js` v14.
- **Instalação (Supervisorio):** colar o `BotEHSPortal.gs`; no `StatusEHS.gs`, logo depois de `r.autorNome = quemFez(r);`, acrescentar
  `if (typeof botEhsDoReport_ === 'function') r.bot = botEhsDoReport_(r);` — rodar `testarBotEhsPortal()` e fazer **Nova versão** da implantação. Propriedade opcional `ABA_BOT_EHS` (nome da aba).

### v1.6.1 — 07/12/2026
- **Solicitação de Materiais — Envio → Em deslocamento automático, pela planilha da Logística** (pedido urgente da Logística). Até aqui o robô diário só fechava cards (Concluído ou Cancelado), e a etapa "Em deslocamento" dependia de alguém mover o card à mão. Por isso o "Recebimento de Materiais" dos técnicos ficava vazio.
- Regra: um card em **Envio** vai para **Em deslocamento** quando todas as linhas não canceladas dele na `Controle_Logistico_Requisicoes.xlsx` saíram para entrega, ou seja:
  - **Data da Coleta** (col. H) preenchida, ou
  - **Status Logística** (col. J) = ENVIADO, EM TRAJETO ou ENTREGUE.

  Entregue sem data de assinatura também entra, e aí o técnico é chamado a mandar a foto do comprovante. Concluído e Cancelado continuam com prioridade.
- `apps-script/MateriaisMovimentos.gs`: novo destino `deslocamento`, aceito só a partir de "envio" (`ORIGEM_POR_DESTINO`). O card ganha `updatedAt`. O gerador do JSON (`_scripts/gerar_movimentos_portal.py`, no Dropbox) foi alterado junto. A regra está registrada no `REGRAS_AUTOMACAO.md`.
- **Instalação:** colar o `MateriaisMovimentos.gs` no editor do Apps Script e salvar. Não precisa de nova implantação, porque o arquivo roda pelo acionador, não pelo /exec. Até ele ser colado, o robô ignora o destino novo sem dar erro. **Instalado no Supervisorio em 07/12/2026**, e o `movimentos_portal.json` foi gerado de novo no mesmo dia (0 movimentos, porque a planilha da Logística ainda não marcava saída).

### v1.6.0 — 07/12/2026
- **Frota — Gestão de Atividades** (card novo **Frota** no menu → `modulos/frota.html` → `modulos/frota-atividades.html`). Leva o Painel-de-ATIVIDADES.html (Dropbox, Checklist Sr. Fernando) para dentro do portal, com as mesmas 4 abas:
  - **Painel**: indicadores (atividades, concluídas, % concluído, atrasadas e custo previsto em R$), gráficos por status, prioridade e responsável, e os próximos vencimentos, com filtros.
  - **Quadro**: plano de ação 5W2H editável na própria linha, com busca, ordenação e "Copiar para Excel".
  - **Kanban**: Não iniciado → Em andamento → Acompanhamento → Concluído, arrastando ou pelas setas.
  - **Atividades semanais**: rotina de segunda a sexta por responsável. A marcação fica guardada por semana, com quem marcou.
- Antes, as alterações ficavam só no navegador de quem mexia. Agora tudo entra pelo portal e é gravado numa planilha própria da Frota, "FROTA - Gestão de Atividades (Portal)", no Drive da extreme.wind04 (`FROTA_PLANILHA_ID` no `.gs`; abas `FROTA_ATIVIDADES`, `FROTA_ROTINA` e `FROTA_ROTINA_MARCAS`), com quem alterou e quando. A tela se atualiza sozinha a cada 90 s.
- Backend: `apps-script/FrotaAtividades.gs` (novo), mais 6 linhas `case 'frota...'` no `doPost` do Codigo.gs. `configurarFrotaAtividades()` cria as abas e copia as 22 atividades e as 18 rotinas do HTML antigo. Passo a passo: Dropbox `_scripts/frota_atividades/INSTALAR.md`.
- Quem altera: perfis em `PERFIS_EDITAM_FROTA` (hoje, todos). Quem não está na lista vê a tela em "Somente leitura".
- Apps Script publicado na versão 73 da implantação do portal (mesmo /exec).
- `sw.js` cache v13.

### v1.5.0 — 04/12/2026
- **Projetos em Andamento — equipe vinda da Reunião Diária fica só para leitura** (`modulos/projetos-andamento.html`). A Reunião Diária passa a ser o lugar único da composição das equipes.
  - Projeto com `equipeFonte = 'reuniao'` abre a equipe travada, sem botões de troca nem de técnico. Mostra o aviso "a equipe vem da Reunião Diária (parque)" e o botão **Abrir Reunião Diária**. Ao salvar, a equipe gravada é a que já estava.
  - Projeto sem essa marca (fora da Reunião) continua editável como antes.
- **Sincronismo (`apps-script/SyncReuniaoDiaria.gs`, instalar no editor pelo diff de `_scripts/equipes_fonte_unica/`)**:
  - Marca `equipeFonte`/`equipeFonteParque` nos projetos casados com a Reunião e tira a marca quando o projeto deixa de casar.
  - Desfaz edições feitas no portal ou na aba SUPERVISORES quando todos os técnicos têm matrícula certa.
  - Enquanto não for instalado, nenhum projeto tem a marca e a tela fica igual à v1.4.0.
- `sw.js` cache v12.

### v1.4.0 — 04/12/2026
- **Envios do portal (`apps-script/EnviosPortal.gs`, novo)**: grava na planilha do portal a situação de cada card da Solicitação de Materiais e de cada requisição do almoxarifado ligada a ele (pelo código do card, pelos anexos e pela pasta REQUISICOES PARA CARDS/ENVIADAS).
  - Aba **ENVIOS_PORTAL**: uma linha por requisição, com coluna do quadro, status, foto do comprovante, assinatura e as datas em que o card entrou em Envio, Em deslocamento, Concluído ou Cancelado.
  - Aba **ENVIOS_PORTAL_HIST**: uma linha por mudança de status, foto ou assinatura (quando, de → para).
  - Acionador `atualizarEnviosPortal` a cada 10 minutos; só grava quando algo mudou. Na primeira carga as datas de etapa ficam em branco (o portal não guardava esse histórico); a partir daí são preenchidas quando o card muda de coluna.
  - Não altera cards, a planilha da Logística nem o Dropbox.
- **Leitura pública `GET ?acao=enviosPortal`** (encaixe no `doGet` do Codigo.gs, ao lado de `gantt` e `avaliacoes`): devolve só códigos, projeto, situação e datas, sem nomes. Usada pelo dashboard **Envios Logísticos** do Painel Geral.
- **Instalação (feita em 04/12/2026):** arquivo EnviosPortal no editor, encaixe no doGet, `configurarEnviosPortal()` rodado uma vez (259 linhas na primeira carga) e **Nova versão** da implantação (versão 72, mesma URL /exec).

### v1.3.0 — 04/12/2026
- **Solicitação de Materiais — movimento automático (`MateriaisMovimentos.gs`)**: o acionador diário `aplicarMovimentos` passa a concluir ou cancelar cards em **"Em deslocamento"**, e não só em "Envio (Logística)". A regra continua a mesma: o card só vai para Concluído quando todas as linhas dele na planilha da Logística estão ENTREGUE e com data de assinatura.
- Ao concluir pelo robô, o card fica marcado como **"Entregue"** e o item de assinatura do checklist é marcado ("Planilha da Logística"). Ao cancelar, o status final fica vazio. Antes o robô só mudava a coluna.
- Não mexe em fotos de comprovante nem em "entrega validada".
- O gerador do arquivo (`_scripts/gerar_movimentos_portal.py`, no Dropbox) também passou a considerar "Em deslocamento". Cópia anterior: `gerar_movimentos_portal.py.bak_2026-12-04_deslocamento`.
- **Instalação:** colar o `apps-script/MateriaisMovimentos.gs` no editor do Apps Script do portal e salvar. Não precisa de nova implantação: o acionador roda a versão salva.

### v1.2.1 — 04/12/2026
- **Solicitação de Materiais — baixar anexo**: o aviso de erro agora diz o motivo real (ex.: "o arquivo não
  existe mais no Drive (NAO_ENCONTRADO)") em vez de só "Não foi possível abrir o arquivo".
- `Materiais.gs` (precisa colar no editor e publicar Nova versão): o download passa a aceitar qualquer arquivo
  que algum card usa, além dos que estão na pasta de anexos — a mesma regra das miniaturas. Antes, se a
  propriedade `PASTA_ANEXOS` apontasse para outra pasta, todo download era recusado enquanto as fotos
  continuavam aparecendo. Recusas e falhas vão para a aba LOG (MAT_BAIXAR) com o motivo.
- `diagnosticarPastaAnexos()` (Materiais.gs): mostra no registro a pasta em uso e quantos anexos estão dentro/fora dela.
- `sw.js` v11.

### v1.2.0 — 03/12/2026
- **Assinaturas de Requisições**: a janela de conferência ficou grande (até ~1.280 px, quase a altura da tela)
  e mostra o **PDF assinado já aberto**, sem baixar nada. No computador: dados, itens e Validar/Recusar à
  esquerda; o PDF à direita, página por página como folhas de impressão. No celular: uma coluna, PDF abaixo dos dados.
- Barra do PDF: nº de páginas, zoom (50% a 300%), **Imprimir** e **Abrir em nova aba**. O botão antigo
  "Abrir PDF assinado" saiu.
- As páginas são desenhadas com o PDF.js 3.11.174 (cdnjs), porque o link do Dropbox vem como "baixar arquivo"
  e o leitor do navegador não abre PDF dentro da página no Android. O Dropbox libera a leitura do link pela
  página (CORS): **nenhuma mudança no Apps Script**.
- `sw.js` v10: links do Dropbox (`*.dropboxusercontent.com`, PDF assinado e selfie) nunca vão para o cache do aparelho.

### v1.1.0 — 03/12/2026
- Novo módulo **Assinaturas de Requisições** (`modulos/assinaturas-requisicoes.html`, card roxo "ASS" no menu):
  a Logística confere as requisições que os técnicos assinam na Ferramenta de Campo (Meus Equipamentos >
  Requisições: assinatura + selfie) e **valida** ou **recusa** com motivo.
- Quem valida: os mesmos validadores da Solicitação de Materiais (botão Validadores, liberados pelo 166).
- Validar grava `ASSINATURAS REQUISICOES/VALIDADAS LOGISTICA/validado_<REQ>_mat<mat>_<data>.json`. Se a
  requisição está ligada a um card (pasta REQUISICOES PARA CARDS/ENVIADAS), o card ganha comentário e, com
  todas as requisições dele validadas, vai para Concluído / Entregue.
- Recusar grava `ASSINATURAS REQUISICOES/CANCELAMENTOS/cancelar_...json` (mesmo arquivo do cancelamento do
  almoxarifado): o técnico vê o motivo na Ferramenta de Campo e assina de novo. Nada mudou no Apps Script de campo.
- Apps Script do portal: arquivo novo `ValidacaoAssinaturas.gs` + 4 rotas no `doPost` do `Codigo.gs`
  (`assinaturasListar`, `assinaturaDetalhe`, `assinaturaDecidir`, `assinaturaArquivo`). Teste: `testarValidacaoAssinaturas()`.
- `sw.js`: cache v9.

### v1.0.1 — 03/12/2026
- Solicitação de Materiais: o aviso ao lado de **+ Anexar arquivo** passa a listar todos os tipos aceitos
  (fotos JPG, PNG, GIF, WEBP, SVG; PDF; DOCX; XLSX, XLS, CSV; PPTX; MP4, WEBM; TXT, MD, JSON, HTML, EPUB, TTF) e o limite de 4 MB.
- Quando o tipo não é aceito, a mensagem de erro mostra a lista dos tipos aceitos.

### v1.0.0 — 03/12/2026
- Marco inicial da numeração: estado do portal até o commit b63f056 (inclui a coluna "Em deslocamento",
  o comprovante de entrega e os validadores na Solicitação de Materiais).

## Frota — Controle de veículos (23/12/2026)

Segunda opção do módulo **Frota** (`modulos/controle-frota.html`): mostra todos os carros da Getrak (inclusive México), com
bloqueado/desbloqueado, ignição, condutor, projeto e último comando, e **bloqueia/desbloqueia** um carro ou vários de uma vez.
Também lista os pedidos que os técnicos fizeram **fora do horário (06:00 às 18:00)** para a administração liberar com um toque.

- **Quem vê:** só quem está com **ADMINISTRATIVO, ADMINISTRATIVO/ ENG ou DIRETORIA na coluna C da Mini Master** (25 pessoas em 23/12/2026).
  A opção fica escondida para os demais; quem recusa de verdade é o servidor.
- **Como funciona:** o módulo só pede. O Apps Script do RDO (`API_FROTA_VEICULOS` em `config/config.js`, ações `veiculoAdmin*`) confere o
  login deste portal (ação `sessao`) e a coluna C, grava o comando e o bot do WhatsApp (Chico Ventania) executa na Getrak em cerca de 1 minuto
  e avisa o grupo. O rastreador pode levar até 15 minutos para confirmar. A situação dos carros vem do bot a cada 10 minutos.
- Substitui a tela que existiu por algumas horas no site Ferramentas de Campo (`Claude/controle-frota/`, removida).
- `sw.js` subiu para `ew-portal-v41`.
