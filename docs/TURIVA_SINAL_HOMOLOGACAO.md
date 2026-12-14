# Checklist: piloto privado do sinal no Turiva Brasil
1. Serviço HTTPS e projeto Supabase próprios para dados fictícios, sem ligação com o Turiva Brasil ao vivo, nem com os pilotos de estacionamento/embarque. Confirmar cota/custo antes de criar. Não copiar grupos de variáveis nem usar o banco de produção.
2. No banco de teste, aplicar a cadeia do rascunho em ordem e preparar reserva sintética, Admin ativo, comprador e frota disponível. Configurar TURIVA_SINAL_CONFIRMACAO_HML, TURIVA_SINAL_SUPABASE_REF_HML, TURIVA_SINAL_RESERVA_FIXTURE e TURIVA_SINAL_PRESTADOR_FIXTURE; a referência do prestador deve coincidir com o recurso motorista da frota fictícia. Manter emissão desativada.
3. Em [Mercado Pago Developers](https://www.mercadopago.com.br/developers/pt/docs/your-integrations/credentials), selecionar explicitamente **Teste**. Chave do servidor somente no gerenciador de segredos do serviço isolado, nunca em chat, commit ou frontend. O prefixo do token não prova que é de teste.
4. Configurar TURIVA_SINAL_MP_LEITURA_HML=true, TURIVA_SINAL_ORIGEM_HML com origem HTTPS exata, TURIVA_SINAL_MP_ACCESS_TOKEN_HML, TURIVA_SINAL_MP_RECEBEDOR_HML e um pagamento-controle já existente na conta de teste em TURIVA_SINAL_MP_CONTROLE_HML. Se não houver controle, prepará-lo pelo processo oficial de teste; não usar transação de produção.
5. Executar `node packages/api/checar-piloto-sinal-hml.mjs`. Somente quando confirmar modo teste e conta recebedora, seguir para a validação do login, bloqueio de agenda e conexão de emissão. Esta checagem faz somente GET e nunca libera cobrança.
6. Rodar Pix e cartão de teste pela API do provedor e conferir valor, recebedor, tentativa, conciliação e prazo. Documento precisa separar o sinal confirmado do saldo presencial. Não publicar o fluxo real sem autorização.

## Checagem inicial sem banco, deploy ou custo adicional
A aplicação GIROJERI (Checkout Bricks) oferece **Credenciais de teste** e **Contas de teste** no painel. A checagem abaixo usa só um pagamento já existente de teste na mesma conta. Se ainda não houver um, não use um pagamento de produção como substituto; a preparação de uma transação de teste é outra etapa.
Em Bash local e com Node.js 22+, sem carregar o `.env` de produção, informe o ID numérico do recebedor e do pagamento de controle. A chave entra sem eco e não é gravada em arquivo nem passada como argumento:
```bash
read -r -p 'ID do recebedor: ' recebedor
read -r -p 'ID do pagamento de teste: ' pagamento
read -r -s -p 'Access Token de TESTE: ' token; printf '\n'
printf '%s\n' "$token" | node packages/api/conferir-controle-mp-sinal.mjs --somente-teste "$recebedor" "$pagamento"
unset token recebedor pagamento
```
Não executar com rastreamento de comandos (`set -x`). O resultado só confirma que é possível consultar o controle em modo de teste na conta esperada. Não valida Pix/cartão de ponta a ponta, não grava evidência no banco e não libera emissão.

## Criar a primeira transação de controle (somente cartão fictício)
Na GIROJERI, abra **Credenciais de teste** e use o Access Token desse ambiente. Use um e-mail autorizado para teste diferente do vendedor, que não seja de uma conta de teste do Mercado Pago. O comando roda localmente, sem Render, sem Supabase e sem checkout publicado. Ele não aceita número de cartão informado: usa exclusivamente o [Mastercard fictício oficial](https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/integration-test/test-cards), titular APRO, R$ 67,50 em 1x.
```bash
read -r -p 'User ID do recebedor: ' recebedor
read -r -p 'E-mail autorizado para teste: ' comprador
tentativa=$(node -p 'require("node:crypto").randomUUID()')
printf 'Referência da tentativa para conferência: %s\n' "$tentativa"
read -r -s -p 'Access Token de TESTE: ' token; printf '\n'
printf '%s\n' "$token" | node packages/api/criar-controle-mp-sinal.mjs --somente-cartao-ficticio "$recebedor" "$comprador" "$tentativa"
unset token recebedor comprador tentativa
```
O pagamento só é solicitado se a tokenização do cartão confirmar modo de teste. Se houver resultado inconclusivo, confira a tentativa no provedor antes de iniciar outra. O comando só imprime um ID de pagamento após confirmar pela API que está aprovado em modo de teste na conta esperada. Essa prova de controle não valida o checkout completo e não cobre Pix.

## Voucher e ordem de serviço com a prova de teste
`TURIVA_SINAL_PROVA_PREVIEW_HML=true` é adicional às proteções existentes e só vale com o projeto isolado e o identificador exato da reserva de teste. A prévia do voucher respeita o titular; a ordem, o Admin. A confirmação não marca o saldo presencial como pago e não libera cobrança.

## Vínculo entre cobrança e reserva
A migração 183, restrita à homologação, guarda o prazo da emissão antes de chamar o Mercado Pago. O identificador devolvido pelo provedor é vinculado à tentativa uma única vez. A conciliação lê essa referência e esse prazo do banco; não usa valores enviados pelo navegador. Se faltar o vínculo após uma resposta inconclusiva, encaminhar para revisão, sem emitir novamente. O ensaio local não cria cobranças.

## Notificação assinada do pagamento de teste
O adaptador `criarWebhookSinalHml` fica fora das rotas públicas. Ele valida a assinatura do Mercado Pago e aceita apenas a referência vinculada à reserva fictícia configurada. O corpo do aviso não é comprovante de pagamento. Só a consulta autenticada ao provedor, o valor correto e a agenda protegida permitem gravar a confirmação de teste. Quando o aviso chegar antes do vínculo ou a consulta for inconclusiva, responde 503. Os testes locais não validam a entrega real do provedor. Antes de expor a rota, validar o webhook no piloto isolado, definir recuperação por consulta se o aviso expirar ou não chegar e testar estorno antes do embarque.

## Receber o aviso no serviço gratuito, sem emissão
O caminho `/webhooks/mercado-pago/teste-sinal` fica desligado por padrão. Na aplicação GIROJERI, usar apenas **URL modo teste**, evento **Pagamentos**. No Render isolado, com emissão desligada, usar `TURIVA_SINAL_MP_WEBHOOK_SECRET_HML` (assinatura secreta, diferente do Access Token) e `TURIVA_SINAL_WEBHOOK_ATE` (janela UTC de até 15 min). A referência deve ser o Pix de teste já registrado no serviço. Avisos de outros pagamentos não disparam consulta. Um evento válido permite somente GET do Pix preexistente: o piloto não usa Supabase, não registra pagamento e não muda agenda/voucher. Depois da tentativa, expirar a janela e desabilitar a URL de teste se não houver novo ensaio.
