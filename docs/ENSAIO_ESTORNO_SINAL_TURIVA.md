# Estorno do sinal Turiva: ensaio isolado
Executado apenas por CI com PostgreSQL descartável e provedor fictício em loopback. Não utiliza credenciais, URLs de produção, status comerciais ou dados de clientes.

A cobrança online de teste contém somente o sinal. O pedido de reembolso integral dessa cobrança não inclui o saldo presencial. O ensaio guarda uma chave de tentativa antes de emitir, impede duas emissões concorrentes e exige consulta do pagamento e do reembolso específico antes de registrar confirmação. Resposta perdida fica em revisão manual, sem reemitir automaticamente. Referência: [Mercado Pago — reembolsos](https://www.mercadopago.com.br/developers/pt/docs/sales-processing/cancellations-and-refunds).

Fora do ensaio: aprovação de operação comercial, regra de cancelamento da reserva, tratamento de exceções e comprovação em conta de teste do provedor. Encaminhar para análise pelo painel não é autorização de estorno.
