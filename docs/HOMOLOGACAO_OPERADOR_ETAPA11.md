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

### Conferência de uma compra em duas vezes já realizada

Localize no painel Pagar.me o ID do **pedido** (prefixo `or_`), sem exportar
dados de cartão, CPF ou credenciais. Qualquer conferência deve começar por um
registro de checkout Turiva vinculado a esse pedido; uma venda avulsa na
mesma conta ou um valor igual não estabelece vínculo. No cartão em linha,
`payments.installments` reflete o número solicitado pelo checkout, não
prova sozinho o número capturado.

O verificador em `packages/api/src/payments/pagarmeInstallmentEvidence.js`
recebe um registro já vinculado pelo servidor e uma função exclusiva para
consultar um pedido existente. Exige o mesmo código do checkout, BRL, valor,
uma cobrança paga e uma transação de crédito capturada no número esperado
de parcelas. Se as informações faltam ou houver reprocessamento ou
divergência, devolve revisão, sem exibir dados pessoais nem gravar nada.
Equívoco de conciliação não autoriza nova cobrança ou estorno.

Referências: [Pedidos no Pagar.me](https://docs.pagar.me/reference/pedidos-1)
e [Cartão de crédito](https://docs.pagar.me/reference/cart%C3%A3o-de-cr%C3%A9dito-1).

## Candidato único de implantação (não publicado)

A branch `fix/go-live-turiva-operator-unified` nasce da versão publicada
`4e95ed1`, que contém o Pix privado conciliado. Preserva seus limites e
regressões e agrega o rascunho de transfers, passeios, painel e cartão.
Inclui o limite de parcelas da diária e da diferença de extensão do
estacionamento, sem alterar o piloto privado de cartão à vista.

Não redeployar a branch de testes de transfers por cima do que está ativo.
Antes de qualquer publicação, confira o último commit servido, aponte o
candidato para o banco de homologação autorizado e execute a lista de
migrações sobre esse banco, não este histórico inteiro na produção. A
migração 154 aceita a coluna `assignment_id` do piloto apenas se tipo,
unicidade e chave estrangeira corresponderem. O teste cobre instalação
nova e base que já recebeu a coluna.

Sequência de revisão da versão: CI aprovado → ensaio hospedado → autorização
do titular → confirmação da versão atual e do plano de retorno → migrações
compatíveis revisadas → implantação coordenada de API e site com controles
automáticos desligados → teste de saúde e regressão → autorização para
ativação comercial. Uma implantação coordenada não é uma transação única:
se uma peça falhar, mantenha o operador desativado, preserve escrita de
pagamento e retorne o código às versões registradas. Não apague o banco para
reverter código.

### Ensaio da atualização do banco

`scripts/test-operator-upgrade-db.sh` reproduz em um banco descartável a
ordem específica do piloto publicado: instala a base de Pix com a coluna de
atribuição já existente, grava um piloto **sintético** conciliado e desliga
emissão. Só então aplica os controles pendentes de despacho, PIN e cotação.
O teste compara a prova de pagamento antes/depois, confirma que não foi
criada cobrança nem atribuição e que a consulta privada antiga permanece
compatível para o dono. Também usa os tipos de status encontrados na versão
publicada, não apenas campos de texto. Não é migração em produção ou prova
de capacidade hospedada.
