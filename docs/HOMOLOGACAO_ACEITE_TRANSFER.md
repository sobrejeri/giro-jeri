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

## Agenda da frota (rascunho)

A migração 152 cria uma agenda privada com cadastro inequívoco de motorista e
veículo, janelas de disponibilidade e duração/folga confirmadas por rota.
O banco reserva os dois recursos ao mesmo tempo, impede sobreposição inclusive
com concorrência e recusa pedidos acima da lotação. Se não houver uma janela
completa ou duração confirmada, não faz alocação. Uma repetição idêntica
devolve o mesmo resultado, sem duplicar. A suíte usa reservas e frota fictícias.

Este passo se limita a **cotações de transfers privativos com uma rota
configurada, aceitas e pagas**. Não envia ordem de serviço, não altera a
reserva e ainda não é chamado pelo painel ou pelo Dot. Antes de ligar, cadastrar
a frota real e uma fonte de agenda que inclua os compromissos manuais, ligar
os conflitos ao despacho, garantir que liberações de agenda acompanhem
cancelamentos, testar o PIN e os caminhos de falha; manter ida/volta, grupos
com mais de um veículo e cotações sem rota confirmada em revisão humana.
O aceite automático anterior ao pagamento precisa verificar disponibilidade
por conta própria e não está homologado por este teste.

Na agenda, um cancelamento ou estorno integral libera a alocação futura somente
se ainda não houve despacho, sem apagar o histórico. Estorno parcial, serviço já
despachado ou horário já iniciado não liberam automaticamente os recursos.
O caso despachado requer conferência operacional para não ocupar o mesmo
motorista/veículo duas vezes. Não há cobrança nem estorno iniciado pela agenda.

## Integração da agenda ao despacho (rascunho)

O endpoint de homologação `POST /api/admin/operational/:id/fleet-dispatch`
é fechado por padrão no servidor e no banco. O operador autenticado escolhe
dois recursos cadastrados; a reserva precisa pertencer a ele e estar paga.
O banco grava motorista, veículo e despacho juntos, recusa sobreposição e
retorna o despacho existente sem duplicar. A rotina não envia ordem de serviço
nem confirma o fim da corrida. A rota opera só com cotações privativas já
aceitas de uma rota configurada, sem interferir no fluxo manual não gerenciado.
Ainda faltam cadastro e homologação da frota, interface do operador, verificação
de agenda no aceite anterior ao pagamento e teste autenticado do PIN.

## Conclusão com PIN para transfers da agenda

Ao iniciar um transfer pago que foi despachado pela agenda, o banco cria
o PIN na tabela privada da operação. Só o cliente dono da reserva pode vê-lo,
no detalhe do serviço em andamento. O operador informa o código recebido do
cliente. Cinco PINs incorretos encaminham a corrida para revisão humana.

Só a primeira confirmação correta conclui a reserva e o despacho na mesma
operação. Repetir não conclui nem notifica de novo. A rotina não gera cobrança,
não estorna e não confirma um serviço ainda não iniciado. O fluxo legado
permanece separado. Antes de habilitar o despacho gerenciado, instale e
homologue o despacho (154) e o PIN (155) juntos; teste em duas contas isoladas.
