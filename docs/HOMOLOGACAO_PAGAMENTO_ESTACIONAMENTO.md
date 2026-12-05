# Verificação de pagamento do estacionamento
Esta etapa é para homologação, com conta, banco, unidades, clientes e
credenciais de teste. Jamais apontar para o projeto de produção nem usar
dados reais. Não automatiza estorno e não muda o gateway de nenhuma modalidade.

| Meio | Gateway usado hoje pelo estacionamento | Validação oficial a fazer |
|---|---|---|
| Crédito à vista e parcelado | Pagar.me | Chave secreta de teste (sk_test_) no servidor isolado e chave pública de teste no frontend; confirmar aprovação e recusa com dados oficiais de teste |
| Pix | Mercado Pago | Aplicação, credenciais e compradores de teste compatíveis com o fluxo atual; confirmar consulta do Pix e recebimento do webhook sem dinheiro real |

## Roteiro de homologação
1. Usar duas unidades e usuários fictícios; o caixa/usuário de uma unidade não
   pode consultar ou aceitar reserva da outra. Não permitir repasse no teste.
2. Configurar webhook em **URL de homologação**, nunca o URL de produção.
   Guardar credenciais apenas no ambiente seguro do servidor.
3. Após cotar e aceitar, emitir cobrança de teste; comprovar que o valor e o
   identificador batem com a tentativa e que a reserva é confirmada uma vez.
4. Simular pagamento verificado cuja vaga já não pode ser confirmada. A tentativa
   deve permanecer aprovada, a reserva não deve aparecer como confirmada e a
   tela deve pedir revisão humana sem novo QR nem nova cobrança.
5. Reentregar o webhook e consultar novamente, verificar que não foi criado
   outro pagamento nem aviso de confirmação. Em teste separado, divergências
   de moeda, valor ou referência não devem confirmar a reserva.
6. Registrar os IDs de teste e resultados sem chaves, dados de cartão ou
   dados pessoais. Não liberar produção antes do aceite do responsável.

A PR desta etapa valida em CI as respostas simuladas e a separação entre o
recebimento e a confirmação. Não serve como homologação do adquirente.

[Chaves Pagar.me](https://docs.pagar.me/reference/autentica%C3%A7%C3%A3o-2) ·
[Testes Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs)
