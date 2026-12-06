# Homologação: cotação e aceite de transfer

Esta versão foi preparada sobre o commit em produção do Turiva e não altera o Pix do estacionamento. A migração 150 adiciona apenas o RPC interno de aceite; não aplica ajustes a reservas ou pagamentos existentes.

## O que testar
- Rota tabelada: dois veículos ativos têm valores próprios. O cálculo não aceita veículo sem preço quando há matriz, nem veículo indisponível.
- Cotação: data e hora de Fortaleza válidas, antecedência global ou da rota, e rota ativa quando selecionada. Se a janela vencer antes do aceite, o cliente deve escolher novo horário.
- Aceite: confirmação e reserva pendente de pagamento são gravadas juntas; reenvio retorna a mesma reserva e falha de gravação não consome a cotação.
- Fila de cotações: não exibir contato do cliente. Consultar o encontro do cliente com a equipe apenas na reserva paga, na tela autorizada.
- A atribuição comercial ao operador que cotou não equivale a despacho. Este aceite não escolhe motorista, não agenda frota física e não efetua pagamento.

## Verificação e publicação
1. Executar `node --test packages/api/test/{transferQuoteFlowHttp,transferRoutePricing,carrinhoHorario,prefTransferRoute,transferDesktopRender,operatorCompanyBookingHttp}.test.js` e o roteiro PostgreSQL `scripts/test-transfer-quote-db.sh` num banco descartável (o próprio script cria e destrói o seu banco).
2. Antes de um deploy autorizado, testar uma cotação com dados fictícios, incluindo aceite concorrente, mínimo de horário e rota inativa. Não enviar aviso a clientes ou prestadores reais durante essa execução.
3. Confirmar que a estrutura suporta a migração 150, aplicar primeiro o RPC e manter o commit anterior disponível para retorno. Não fazer merge comercial geral só para publicar este ajuste.
4. A disponibilidade de motorista e veículo por capacidade/agenda deverá ser homologada no despacho antes de autorizar aceite automático em escala.

## Despacho e ordem de serviço

- A API só libera atribuição e envio de ordem de serviço quando a reserva está comercialmente paga e o pagamento está aprovado. O operador só pode agir nas suas reservas.
- A migração 151 também bloqueia a atribuição no banco, protegendo outros caminhos que gravem na mesma tabela.
- A suíte PostgreSQL exercita bloqueio sem pagamento, atribuição após pagamento e bloqueio de nova atribuição após estorno. Os testes usam dados fictícios e não enviam notificações.
- A disponibilidade da agenda de um motorista/veículo físico ainda exige homologação separada. Cotador ativo, rota ativa e aceite único não garantem que um recurso específico esteja livre.
