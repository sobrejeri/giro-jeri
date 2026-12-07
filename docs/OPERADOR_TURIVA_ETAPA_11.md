# Turiva: despacho condicionado ao pagamento

## Escopo desta entrega
A etapa trata somente da verificação do pagamento antes do despacho comercial de um passeio compartilhado avulso, em um grupo expressamente escolhido. Não reclassifica a reserva do piloto privado, não muda os outros modais e não automatiza a organização de veículos de passeios compartilhados. O operador continua organizando o transporte fora da plataforma. Os recebimentos já testados em produção não precisam ser repetidos.

## Como foi preparado
1. Consulta oficial autenticada, somente leitura: pagamento exato e conta do Mercado Pago; pedido exato do Pagar.me e recebíveis completos, sem filtrar possíveis destinatários ou estornos. Os dados de comprador/cartão não são devolvidos pelos adaptadores.
2. A comprovação tem de corresponder à reserva, à transação, à Turiva como único recebedor, ao valor integral e à moeda BRL. Rótulo local de pago, notificações do gateway e informações vindas do navegador não substituem essa comprovação.
3. Despacho, envio de ordem de serviço e mudanças de fase da operação passam pela mesma verificação. A autorização na API não dispensa a barreira do banco. O piloto privado continua proibido de receber pagamento ou despacho.
4. Falta de credencial, indisponibilidade, divergência, pendência ou estorno não autoriza despacho. Dúvidas ficam para conferência humana; não há estorno, cobrança ou despacho automático.

## Fechamento da etapa sem emitir cobrança
- Este pacote é de homologação. A chave de ambiente `SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED` e a chave independente do Supabase precisam permanecer desligadas até a revisão da homologação. Não converter reservas históricas nem habilitar comercialmente pelo painel sozinho.
- Verificar, em ambiente privado, se o servidor lê as provas de pagamentos anteriores da própria Turiva, com consultas GET somente leitura e sem copiar dados pessoais para logs. Fixar o recebedor Mercado Pago e o recebedor Pagar.me pelos valores de configuração privados, sem divulgar chaves.
- Repetir na mesma instalação: recusa sem confirmação; confirmação do valor e da conta corretos; uma única atribuição; ordem de serviço só após atribuição; recusa se pausa/estorno; testar a experiência do operador sem disparos reais, usando dados de homologação.
- Confirmar o formato real das respostas dos dois gateways antes de configurar aceitação. O leitor do Pagar.me cobre cartão nesta etapa; para o Turiva o Pix permanece no Mercado Pago. Quando houver juros/acréscimo que não esteja fixado em um registro autoritativo do checkout, a verificação não assume o valor: encaminha à revisão. Os demais fluxos permanecem no comportamento existente.
- Não confundir homologação técnica com autorização de ativação. Antes de operar comercialmente, mostrar evidências do mesmo ambiente que será habilitado e confirmar a autorização separada.
