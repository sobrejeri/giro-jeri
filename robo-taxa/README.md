# Robô da Taxa de Turismo (teste com guia real)

Preenche o formulário oficial da Prefeitura com o pedido digitado no Admin e só avança
com autorização. Serve para **um teste**, feito pelo Admin. Turista não tem acesso.

## O que ele faz

1. Pega o pedido na API do Turiva e preenche o portal. **Nada é confirmado.**
2. Confere campo por campo e manda a foto. Espera o Admin tocar em **Enviar os dados**.
3. Confere se deu 1 taxa no valor certo e manda outra foto. Espera **Gerar guia real**.
4. Gera uma única vez, baixa o boleto, acompanha o pagamento e baixa o voucher.

Cada autorização vale uma vez. Se a conexão cair depois da ordem de gerar, ele nunca gera
de novo: só procura a guia na reimpressão do portal.

Se a rede cair ao abrir ou preencher, ele recomeça até 4 vezes, porque nada foi gravado.
Os dois envios que gravam saem uma vez só. O motivo da parada aparece no Admin com o
código do erro.

A guia gerada é verdadeira e fica em aberto no nome da pessoa até ser paga.

## Busca por documento

Atende a tela **Taxa de Turismo → Minhas taxas** do site (por enquanto, só para o Admin):
lê a reimpressão do portal pelo CPF ou passaporte e devolve a lista, o boleto ou o voucher.
Só leitura, sem banco: o pedido vive na memória da API enquanto a tela espera. Corre em
paralelo com a guia real e usa a mesma chave. Precisa de uma única instância da API, porque
a fila fica na memória dela.

## Ligar

1. **Supabase**: rodar `supabase/migrations/20270102100000_turiva_guia_real.sql`.
2. **API (giro-jeri-api)**: criar `TAXA_GUIA_REAL=true` e `ROBO_TAXA_TOKEN` (32 letras ou
   mais, aleatório). `TAXA_JERI_HOMOLOGACAO=true` já precisa estar ligada. Publicar.
3. **Robô**: criar no Render um *Background Worker* com Docker, neste repositório, na mesma
   branch da API, com *Root Directory* `robo-taxa`. Única variável: `ROBO_TAXA_TOKEN`,
   igual à da API.

No Admin, em Taxa de Turismo → Guia real, deve aparecer **Robô ligado**.

## Desligar

Para encerrar só o teste com guia real, apagar `TAXA_GUIA_REAL` da API: a busca continua.
Suspender o serviço no Render desliga as duas coisas. O limite é de uma guia;
`TAXA_GUIA_REAL_MAX` (até 5) aumenta.

## Dados

Ficam cifrados no banco, com chave derivada de `ROBO_TAXA_TOKEN`: trocar o token no meio
do teste torna os dados ilegíveis. Sem guia, somem em 24 horas; com guia, em até 30 dias
ou quando o Admin apagar. O robô não grava nada em disco e não escreve dados pessoais no
registro.

## Testes

`npm install && npm test` usa um portal simulado, sem falar com a Prefeitura.
`ROBO_CHROMIUM` aponta para um navegador já instalado, se preciso.
