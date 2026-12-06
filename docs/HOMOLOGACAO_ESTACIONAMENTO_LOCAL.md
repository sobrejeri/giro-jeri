# Turiva: pacote local de homologação do estacionamento

**Não é produção nem sandbox oficial do gateway.** O painel usa o frontend
do Turiva, a API Express real do repositório e respostas locais simuladas
para Supabase, autenticação e Pagar.me. Não precisa de chaves e não pode
gerar cobrança nem enviar mensagem. Nenhum serviço é provisionado.

## Abrir no PC

No checkout da branch desta PR, com Node 24 e npm:

```sh
npm ci
node scripts/homologar-estacionamento.mjs --fixtures
```

Abra no mesmo computador: **http://127.0.0.1:5179/__homologacao/**.
A interface escuta apenas no próprio computador; esse endereço não é
um link de teste público nem abre pelo iPhone em outro aparelho.
Reinicie o script para zerar os dados fictícios (também limpe o carrinho
local do navegador se for necessário recomeçar uma seleção).

## Roteiro verificável

1. Abra o carrinho fictício A (R$ 35,00) ou B (R$ 55,00).
2. No Turiva, use **Solicitar tudo**. A reserva nasce em
   `awaiting_partner`. Não há cobrança.
3. Volte ao painel local e atualize o estado.
4. Tentar pagar antes do aceite retorna `409`.
5. O parceiro da outra unidade não aceita (`403`).
6. O parceiro responsável aceita (`200`, `accepted_awaiting_payment`).
7. A sessão de outro cliente não pode pagar (`404`).
8. O cliente correto simula cartão aprovado. A reserva de teste aparece
   como `confirmed` com pagamento `paid`.
9. Repetir a confirmação não cria segunda chamada ao gateway simulado.
   O painel mostra uma chamada simulada e zero chamadas reais para fora.
10. Repita para a outra unidade após reiniciar, para conferir a tarifa e
    que o dono está vinculado à unidade correspondente.

A automação para em ambiente de teste. A transição em banco e a resposta
do gateway são componentes simulados neste exercício. Antes de ativar:
homologar as contas operacionais e a capacidade concorrente com banco
isolado, testar cartão/Pix no sandbox oficial, validar confirmação por
webhook, notificações, retirada/PIN e conciliação por unidade. Não utilizar
dados de cartão reais ou segredos no chat. Não publicar esta ferramenta como
endpoint público.

## Regressão automática

```sh
npx playwright install chromium
npx playwright test e2e/08-estacionamento-homologacao.spec.js --reporter=line
```

O teste dispara o carrinho no Chromium e usa as rotas reais com identidades
fictícias para validar a separação entre cliente, outro cliente, parceiro
correto e parceiro da outra unidade. A mudança na tela do carrinho também
impede que o botão de navegação flutuante intercepte o toque em
**Solicitar tudo** no celular. Checkout comercial e aplicação de
migração no banco remoto não estão incluídos neste pacote.
