# Turiva: passagem do ensaio local para a homologação

O painel, o transporte HTTP de teste e o banco descartável já têm cenário de
duas solicitações para a última vaga de um passeio compartilhado. Isso não é
aceite comercial, não testa um recebedor real e não autoriza publicação.

## Verificação antes de montar o piloto hospedado

```sh
node scripts/check-operator-homologation.mjs
# Para outro serviço de homologação Turiva, passe a origem HTTPS dele.
```

A checagem faz um GET em `/health`, sem credenciais ou redirecionamento. O
serviço atual de estacionamento responde como `parking-sandbox`. Não troque
sua branch, não use o banco de produção e não habilite gateways nele para
contornar esse resultado. A futura API do operador deve declarar
`operator-sandbox`, com banco isolado confirmado, notificações desativadas,
pagamentos desativados/simulados, e os recursos
`shared_tour_inventory` e `shared_tour_operator_acceptance`. Isso é uma
barreira contra ambiente incorreto, não substitui o teste de acesso, estoque ou
conciliação.

## Critérios para fechar a homologação

1. Verificar acesso ao projeto Supabase de homologação na organização correta
   sem copiar dados privados, apontar para produção ou colar chaves no chat.
2. Cadastrar uma saída fictícia com lotação conhecida e duas solicitações de
   teste. Validar a última vaga, bloqueio por falta de lotação, repetição, e
   cancelamento com pagamento ainda inconclusivo. Sem abrir operação comercial.
3. Conferir transfer e passeio no servidor isolado, incluindo o vínculo da
   confirmação com o pedido, o despacho de teste e o PIN aplicável. O teste
   local de cada tela não substitui a autenticação e a configuração hospedadas.
4. Conciliar com registros existentes o parcelado em duas vezes. O recebimento
   relatado pelo titular no Pagar.me não comprova, por si só, que o checkout
   Turiva gerou a compra. Não reemitir cobrança para obter evidência.
5. Revisar os resultados e registrar o que ainda exigir intervenção humana.
   A etapa 12 (publicação e ativação comercial) é separada e depende do titular.
