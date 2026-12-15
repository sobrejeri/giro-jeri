# Integração da tela Operações com o sinal de 15%

## O que existe
- `Dashboard.jsx`: o botão de atribuição chama `api.assignBooking`, que usa `POST /api/admin/operational/:id/assign`. É uma rota antiga: atribui, altera status e pode enviar ordem pelo WhatsApp. Não deve executar o piloto.
- `POST /api/bookings/:id/cancel`: aplica a política antiga e pode avisar terceiros. Não consulta o registro separado do sinal.
- `POST /api/admin/bookings/:id/force-complete`: conclui reservas pagas no legado e pode iniciar lógica de repasse. O piloto não deve entrar ali.
- O piloto guarda prova do sinal separadamente. Não alterar `bookings.payment_status` para contornar as travas.

## Mudança estritamente protetiva
O middleware adicionado ao cancelamento antigo e à conclusão forçada barra somente os dois IDs explícitos de Pix privado. Não muda a política comercial, o cancelamento de cliente real, o acesso à prévia ou os outros pilotos. Não habilita gravação ou cobrança.

## Próxima integração
Criar transições próprias para reservas com plano de sinal, usando uma única transação e a versão observada para disputar cancelamento/atribuição, com trilha de auditoria. Integrar primeiro no banco isolado, com autorização Admin no servidor, política aprovada e estados visíveis de estorno. Atribuição não dispara WhatsApp em ensaio, e cancelamento nunca estorna saldo presencial. Não publicar sem homologação e autorização.
