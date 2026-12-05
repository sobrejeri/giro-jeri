# Turiva: homologação oficial de estacionamento

O pacote de homologação é opcional e não altera o ambiente em produção.
O ensaio abaixo exige **API, páginas, banco e contas fictícias separados**.
Não copie o banco de produção. Não transfira integrações comerciais para o
ambiente de teste. Este perfil inicial não homologa split de marketplace.

## Configuração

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

Não conectar WhatsApp, envio de e-mail, push, publicador ou OAuth de parceiros.
Carregar só cadastros fictícios e migrações no banco próprio; o modo de testes
bloqueia cadastro e mudanças administrativas no servidor de pagamentos.

## Antes de pôr o ambiente no ar

1. Rodar `node scripts/check-parking-sandbox.mjs` com os segredos já carregados
   no serviço isolado. A checagem é local, não gasta, não faz chamadas nem
   confirma validade das chaves junto ao provedor.
2. Subir a API isolada e rodar a homologação com instrumentos e usuários
   de teste fornecidos pelos provedores. Testar crédito à vista e parcelado,
   Pix, transição de pendente para aprovado e reentrega do webhook Pix.
3. Conferir contabilização, duplicidade, revisão de pagamento sem vaga e PIN.
   A conciliação de cartão assíncrono e o split oficial são etapas separadas:
   este perfil não processa repasse, estorno, OAuth ou webhook geral do Pagar.me.
4. Não habilitar a operação comercial antes da homologação e da autorização
   do responsável. Uma checagem verde de configuração não representa
   homologação realizada.
