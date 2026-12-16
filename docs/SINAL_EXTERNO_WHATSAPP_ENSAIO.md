# Sinal externo em cotações do WhatsApp: ensaio, não publicado

O canal de atendimento não muda o modelo financeiro. O Turiva recebe 15% de sinal (Pix bancário ou link de cartão à vista criado fora do site) e o cliente paga os 85% diretamente ao prestador. O pedido em cotação não é uma reserva confirmada, e uma cotação que tem ida e volta só pode anunciar os dois serviços quando os dois estiverem efetivamente vinculados e disponíveis.

| Ação | O que o cliente vê | O que o sistema faz |
| --- | --- | --- |
| Admin registra o aceite recebido pelo WhatsApp | Reserva aguardando sinal combinado pelo WhatsApp | Valida cotação, titular, disponibilidade e preço; cria período de validade e congela valores |
| Admin define o canal externo antes de cobrar | Quanto falta pagar de sinal, sem botão de pagar outra vez no Turiva | Trava a escolha da modalidade na mesma transação usada pelo checkout. Recusa se já existe tentativa de gateway ou cobrança antiga sem baixa |
| Admin confere crédito no extrato Pix ou aprovação do cartão no provedor | Sinal confirmado, saldo a pagar ao prestador | Registra origem, meio, valor, referência única, data e responsável; informa o status ao cliente só depois de salvar |
| Pagamento não confirmado, valor divergente, cancelamento ou suspeita | Aguardando, em revisão ou cancelado | Não libera o despacho. Não recupera checkout por conta própria enquanto o canal anterior puder receber |
| Prazo expirou, o cliente quer outro meio | Cotação/reserva em revisão, com instrução para falar com o Turiva | Encarregado confere extrato/estado de cobrança, cancela link ativo se aplicável e reconcilia. Pix direto pode chegar tarde; nunca emitir cobrança nova apenas por tempo decorrido |

## Integração requerida antes de liberar

- O backend hoje reserva o caminho interno com `turiva_pix_preparar` e `turiva_escolha_pagamento`, sob bloqueio da linha de `bookings`. A futura gravação externa deve usar o **mesmo bloqueio**, verificando `payments`, `turiva_pix_sinal`, o plano de sinal e as escolhas anteriores. Não basta desabilitar um botão.
- A opção de proposta manual ainda precisa persistir a origem da cotação do WhatsApp, ou o Admin deve registrar de modo auditável que aquele aceite foi por WhatsApp. Não inferir origem de campos livres, telefone ou da visita ao botão de WhatsApp.
- Usar comprovante externo próprio, sem fingir resposta do Mercado Pago nem preencher um ID de transação interno com dado de outro provedor. A referência única deve ser normalizada e escopada pelo banco ou adquirente e conta recebedora. Não guardar dados de cartão, CVV, chave secreta ou imagem de extrato inteiro.
- Não está pronto apenas gravando o status: o controle de sinal, a agenda, os fluxos de despacho, início, baixa de saldo, conclusão e cancelamento precisam consultar a prova externa válida. A atribuição permanece sujeita à disponibilidade e a uma única confirmação. Revisão e reembolso seguem manuais.
- O app precisa mostrar um estado explícito de pagamento combinado por WhatsApp, além do sinal pago com origem identificada. Uma leitura pública/privada não deve expor identificadores bancários. Avisos ao cliente precisam ser pós-transação e deduplicáveis.
- Provar corrida concorrente entre canal interno e canal externo em PostgreSQL isolado, reenvio da referência, valor/titular divergente, confirmação tardia, seleção de cartão à vista e fluxos antigos intactos. Testar também que uma solicitação não finalizada não prolonga a reserva indefinidamente.
- Não habilitar em produção nem emitir cobrança real nesta revisão. Este ensaio puro verifica o contrato, não concorrência SQL, integração bancária, agenda ou entrega de notificações.
