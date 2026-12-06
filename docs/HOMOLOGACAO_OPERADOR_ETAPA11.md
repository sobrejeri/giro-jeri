# Turiva: homologação controlada do operador (etapa 11)

O titular autorizou usar o Supabase atual do Turiva e confirmou que as contas
de clientes cadastradas são de teste. Isso não autoriza ativação comercial,
mensagens externas, novas cobranças nem publicação geral. O ambiente de
estacionamento separado continua intacto; não é necessário outro banco.
O ensaio em banco descartável segue como verificação prévia.

## Critérios antes de gravar no banco atual

1. Escolher uma conta de teste e uma saída que não faça parte do catálogo
   público. Criar IDs exclusivos para serviço, horário e reservas da rodada;
   usar uma vaga conhecida. Não reutilizar preço, lotação ou agenda públicos.
   Se o código atual não puder ocultar essa saída e restringir o acesso,
   não gravar a massa nem liberar o checkout.
2. Confirmar que o escopo dos testes é imposto pelo servidor, não só pela
   tela. Para as reservas de teste, bloquear chamadas aos gateways e todos
   os canais externos de notificação, inclusive rotinas assíncronas. Não
   usar confirmação simulada para liberar despacho real. Não enviar PIN,
   comprovantes nem dados de clientes para logs.
3. Ensaiar com os gatilhos do banco atual: controle de disponibilidade,
   auditoria, pagamento de itinerários e liberação de agenda. A inspeção
   inicial encontrou zero vagas futuras disponíveis e uma trava vinculada
   a piloto privado sem atribuição. Preservar essa trava e a prova do Pix.
4. Depois de demonstrar isolamento, testar duas solicitações pela última
   vaga, repetição, cancelamento e tentativa fora do escopo. No transfer,
   provar confirmação, despacho fictício e conclusão com PIN de quatro
   dígitos. Registrar IDs técnicos, resultados e procedimento de limpeza
   somente dos registros da rodada.
5. Registrar evidências de pagamento separadamente. O Pix privado de transfer
   já foi conciliado; o parcelado em duas vezes do Turiva não teve teste
   real. Os testes simulados não contam como captura real. Não solicitar
   código de uma compra inexistente nem gerar nova cobrança.
6. Manter a publicação e a ativação comercial na etapa 12, sob autorização
   explícita. Antes de qualquer aplicação no banco atual, revisar o impacto
   em outros fluxos e comprovar o plano de recuperação.

## Verificação dos ambientes

`scripts/check-operator-homologation.mjs` é uma checagem somente de leitura
para um eventual ambiente isolado. A exigência de banco separado desse
script não deve ser burlada nem tratada como aprovação para usar o banco
atual. O serviço de estacionamento dedicado não será reaproveitado.

## Candidato único de implantação (não publicado)

A branch `fix/go-live-turiva-operator-unified` nasce da versão publicada
`4e95ed1`, que contém o Pix privado conciliado. Preserva seus limites e
regressões e agrega o rascunho de transfers, passeios, painel e cartão.
Inclui o limite de parcelas da diária e da diferença de extensão do
estacionamento, sem alterar o piloto privado de cartão à vista.

Não redeployar a branch de testes de transfers por cima do que está ativo.
Antes de qualquer publicação, confira o último commit servido, confira o
escopo dos testes no banco atual e revise as migrações pendentes, sem
reaplicar o histórico inteiro ou alterar os controles de produção. A
migração 154 aceita a coluna `assignment_id` do piloto apenas se tipo,
unicidade e chave estrangeira corresponderem. O teste cobre instalação
nova e base que já recebeu a coluna.

Sequência de revisão da versão: CI aprovado → ensaio hospedado → autorização
do titular → confirmação da versão atual e do plano de retorno → migrações
compatíveis revisadas → implantação coordenada de API e site com controles
automáticos desligados → teste de saúde e regressão → autorização para
ativação comercial. Uma implantação coordenada não é uma transação única:
se uma peça falhar, mantenha o operador desativado, preserve escrita de
pagamento e retorne o código às versões registradas. Não apague o banco para
reverter código.

### Ensaio da atualização do banco

`scripts/test-operator-upgrade-db.sh` reproduz em um banco descartável a
ordem específica do piloto publicado: instala a base de Pix com a coluna de
atribuição já existente, grava um piloto **sintético** conciliado e desliga
emissão. Só então aplica os controles pendentes de despacho, PIN e cotação.
O teste compara a prova de pagamento antes/depois, confirma que não foi
criada cobrança nem atribuição e que a consulta privada antiga permanece
compatível para o dono. Também usa os tipos de status encontrados na versão
publicada, não apenas campos de texto. Não é migração em produção ou prova
de capacidade hospedada.
