# Turiva: homologação oficial de estacionamento

O pacote de homologação é opcional e não altera o ambiente em produção.
O ensaio abaixo exige **API, páginas, banco e contas fictícias separados**.
Não copie o banco de produção. Não transfira integrações comerciais para o
ambiente de teste. Este perfil inicial não homologa split de marketplace.

## Primeiro deploy: somente login e consulta

O Blueprint separado sobe com `TURIVA_PARKING_SANDBOX_READ_ONLY=true`.
Neste modo não informe chaves dos provedores. Login e leituras seguem
restritos às permissões habituais; a API recusa criação e mudanças de
reservas, Pix, cartão e webhooks. É o modo para conferir sessões e pátios
sem enviar tráfego a um gateway. O roteiro de pagamentos de teste abaixo
exige uma configuração separada, com o modo somente leitura desligado.

## Configuração do ensaio com gateways de teste

Guardar todas as credenciais em segredos do ambiente de teste, nunca no Git
ou no chat. Usar estas variáveis no serviço de teste:

- `TURIVA_PARKING_SANDBOX=true`
- `TURIVA_SANDBOX_SUPABASE_REF`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` e
  `SUPABASE_SERVICE_ROLE_KEY`, do projeto de testes.
- `TURIVA_SANDBOX_APP_ORIGIN` e `TURIVA_SANDBOX_API_ORIGIN`, origens HTTPS
  separadas das de produção. Usar as origens correspondentes em `TURISTA_URL`,
  `COOP_URL` e `CORS_ORIGINS`. `API_BASE_URL` (ou `RENDER_EXTERNAL_URL`) deve
  ser a origem HTTPS da API isolada, usada nos callbacks.
- `PAGARME_API_KEY` e `PAGARME_PUBLIC_KEY`: par `sk_test_` e `pk_test_`.
  [Autenticação Pagar.me v5](https://docs.pagar.me/reference/autentica%C3%A7%C3%A3o-2).
- `MERCADO_PAGO_ACCESS_TOKEN` (ou `MP_ACCESS_TOKEN`): token oficial de teste
  do fluxo utilizado. Por segurança este perfil só aceita o formato
  `TEST-`, mesmo que outro produto do provedor permita formatos diferentes.
  `MERCADO_PAGO_WEBHOOK_SECRET`: assinatura da aplicação de teste, configurada
  para o endpoint `/api/payments/webhook` da API isolada.
  [Credenciais de teste do Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/integration-test/make-test-purchase).

Não habilitar `TURIVA_PARKING_PRIVATE_PILOT` neste serviço. O manifesto
isolado recusa iniciar se o piloto de pagamento real estiver ligado.

Não conectar WhatsApp, envio de e-mail, push, publicador ou OAuth de parceiros.
Carregar só cadastros fictícios e migrações no banco próprio; o modo de testes
bloqueia cadastro e mudanças administrativas no servidor de pagamentos.

## Antes de pôr o ambiente no ar

1. Rodar `node scripts/check-parking-sandbox.mjs` com os segredos já carregados
   no serviço isolado. A checagem é local, não gasta, não faz chamadas nem
   confirma validade das chaves junto ao provedor.
2. Subir a API isolada. O `/health` retorna 503 se o serviço não conseguir
   ler a estrutura básica de estacionamento no banco de teste. HTTP 200 não
   comprova a existência de cadastros, a execução das funções SQL ou os gateways.
   Rodar a homologação com instrumentos e usuários
   de teste fornecidos pelos provedores. Testar crédito à vista e parcelado,
   Pix, transição de pendente para aprovado e reentrega do webhook Pix.
3. Conferir contabilização, duplicidade, revisão de pagamento sem vaga e PIN.
   A conciliação de cartão assíncrono e o split oficial são etapas separadas:
   este perfil não processa repasse, estorno, OAuth ou webhook geral do Pagar.me.
4. Não habilitar a operação comercial antes da homologação e da autorização
   do responsável. Uma checagem verde de configuração não representa
   homologação realizada.

## Instalação separada em Render

O arquivo `render.parking-sandbox.yaml` é um Blueprint separado. Use **esse
caminho** ao criar um Blueprint novo a partir de
`dot/turiva-release-operador-v1`. Não escolha `render.yaml` e não atualize o
Blueprint do site no ar. Antes de aplicar, confira se o painel mostra um
serviço **novo**, `turiva-estacionamento-homologacao`, e o plano **Free**;
não continue se aparecer cobrança, atualização da produção ou associação a
recurso existente. A quota e as condições do plano dependem do workspace.
[Blueprints e arquivo personalizado](https://render.com/docs/infrastructure-as-code)
· [Limites do Render Free](https://render.com/docs/free).

O serviço único serve o turista em `/estacionamento`, o operador em
`/operador/` e a API no mesmo domínio HTTPS. A página de entrada se identifica
como homologação e as respostas pedem que buscadores não indexem o ambiente.
Isso não substitui login ou permissões. As três variáveis de origem do
Blueprint devem apontar para a mesma URL HTTPS nova. Só configure os
webhooks e execute o roteiro oficial depois de confirmar o domínio e as
chaves no painel do provedor. Não coloque chaves no Blueprint.

O banco não faz parte do Blueprint: é preciso indicar/criar um projeto
Supabase separado, preparar a estrutura de teste e provisionar registros
fictícios nele. O histórico SQL também inclui dados de catálogo real,
ativação de integrações e versões numéricas repetidas; não executar o
histórico inteiro nem importar dumps de produção para montar o ambiente.
Não transferir domínios, dados ou contas reais.
[Limites de projetos gratuitos do Supabase](https://supabase.com/docs/guides/platform/billing-faq).

Para conferir a embalagem localmente: `node scripts/build-parking-sandbox.mjs`
e `node scripts/start-parking-sandbox.mjs` com ambiente de teste configurado.
Os scripts recusam subir fora do modo isolado. O teste
`node --test packages/api/test/parkingSandboxSite.test.js` verifica as duas
rotas, arquivos estáticos, bloqueio administrativo e ausência de indexação
sem chamar provedores. Validação do Blueprint e build local não criam recursos.

## Validação sem contratar infraestrutura

Com as dependências do repositório instaladas, execute
`node scripts/smoke-parking-sandbox.mjs`. O teste compila as duas interfaces
com o comando do Blueprint, sobe o servidor apenas para o ensaio local e
verifica as rotas, os arquivos compilados e os estados de prontidão. O banco é
simulado neste teste e não há transação ou ligação com provedores oficiais.

## Ensaio assistido de R$ 1,00 no site oficial

Este ensaio é separado do sandbox: qualquer pagamento confirmado aqui é
real. Usar exclusivamente um comprador e um operador de teste e a unidade
marcada como teste, sem ativá-la no catálogo público. Se a instância não
oferecer acesso privado para essa unidade, não usar uma unidade comercial
nem alterar seu preço como atalho. Manter o operador virtual comercial pausado.

- Pré-checagem: uma diária de carro, exatamente R$ 1,00 no servidor e na tela,
  sem adicionais; conferir o destino do pagamento, a prevenção de cobranças
  duplicadas e que nenhuma notificação é enviada a clientes ou prestadores
  reais. O sandbox simulado verifica o valor, não a aceitação pelo provedor.
- O responsável abre o checkout da reserva de teste e efetua o pagamento.
  Não salvar cartão, não cobrar automaticamente e não tentar um segundo meio
  de pagamento enquanto houver uma tentativa pendente ou indeterminada.
- Só seguir para entrada/retirada depois de conferir a confirmação do
  provedor e o lançamento no Turiva. Não executar repasse ou estorno
  automáticos. Identificar a operação como teste no registro de homologação.

O rascunho inclui uma pré-checagem privada em
`GET /api/parking/pilot/:id`, desligada por padrão. Configurar
`TURIVA_PARKING_PRIVATE_PILOT=true` e os três IDs de teste
(`TURIVA_PILOT_LOT_ID`, `TURIVA_PILOT_BUYER_ID` e
`TURIVA_PILOT_OPERATOR_ID`) só no ambiente aprovado. A pré-checagem exige
que a unidade continue inativa, sem vagas públicas e com o operador fictício
correto. Exibe somente a cotação validada e declara o pagamento indisponível.
Ela não cria reservas, não autoriza pagamentos e não modifica o catálogo.

O marcador interno `policy_snapshot.turiva_private_pilot = "r1-v1"` é
persistido pelo servidor (nunca aceito do formulário). Enquanto o checkout
assistido não for liberado separadamente, as rotas de cartão e Pix recusam
reservas marcadas antes de criar uma tentativa. O marcador mantém os
eventos do piloto fora dos avisos comerciais, da apuração comercial e da
lista de valores a repassar, mesmo que a pré-checagem seja desligada.
Recibos eventualmente existentes ficam disponíveis para auditoria; reembolso
do piloto exige revisão humana. Não aplique o marcador em reservas existentes.

O diagnóstico administrativo em
`GET /api/parking/pilot/:id/pix-receiver` usa somente leituras no Mercado
Pago: compara a conta brasileira vinculada ao token de plataforma com
`TURIVA_PILOT_PIX_COLLECTOR_ID` (ID da conta recebedora aprovado pelo
responsável; não é token nem chave Pix) e verifica se Pix está ativo.
Não retorna nome, ID de conta ou dados de pagamento; não cria cobrança.
O resultado positivo não libera o checkout e não substitui a conferência
do beneficiário que aparecerá no banco do pagador.

## Ensaio SQL sem banco hospedado

O script `scripts/test-parking-payment-db.sh` também monta uma segunda
base PostgreSQL vazia, apenas em loopback, com a lista explícita das
migrações de estacionamento. O ensaio cria dois pátios fictícios e
testa aceite por unidade e a trava de uma única tentativa de R$ 1,00.
Tudo é revertido e a base descartada. Não cria logins do Supabase,
não gera cobrança e não substitui a homologação autenticada no Render.

O teste \`parkingSandboxSessions.test.js\` usa o servidor HTTP real e
simula o Supabase para entrar com dois turistas e dois operadores.
Confere separação das reservas e dos pátios, recusa sessões inválidas
e não faz nenhuma chamada externa. Resta repetir no ambiente hospedado
com contas fictícias do Supabase e as interfaces no navegador.

## Conferir sessões no ambiente hospedado

Depois de verificar no painel que o domínio
`https://turiva-estacionamento-homologacao.onrender.com` pertence ao
serviço isolado do Turiva, prepare no Supabase exclusivo de teste:

- Dois turistas (e-mail já verificado) e dois operadores ativos; os quatro
  e-mails começam respectivamente com `qa-parking-buyer-a@`,
  `qa-parking-buyer-b@`, `qa-parking-owner-a@` e `qa-parking-owner-b@`.
- Um pátio por operador. Crie uma reserva fictícia pendente em cada pátio
  para o turista correspondente, com códigos `TEST-HML-A` e
  `TEST-HML-B`. Não use reservas comerciais nem execute pagamentos.
- Configure `TURIVA_HML_ORIGIN`, `TURIVA_HML_LOT_A_ID`,
  `TURIVA_HML_LOT_B_ID` e `TURIVA_HML_<ATOR>_{EMAIL,PASSWORD,ID}`,
  substituindo `<ATOR>` por `BUYER_A`, `BUYER_B`, `OWNER_A` e `OWNER_B`.
  O ID é o identificador do perfil Turiva, não o identificador do Auth.
  Carregue senhas por armazenamento privado, nunca por chat ou Git.

Execute `node scripts/check-parking-hosted-auth.mjs`. A única escrita HTTP
permitida pelo comando é a abertura das quatro sessões. O roteiro recusa
outro domínio, redirecionamentos e um servidor que não declare o modo
isolado. O resultado não imprime tokens ou dados das reservas. Em seguida,
repita no navegador em quatro contextos separados; o comando valida a API,
não as telas. Esta checagem não habilita o piloto real.
