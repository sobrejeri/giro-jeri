# Turiva: pacote privado do Operador, etapa 11

Rascunho sobre o commit em produção `4e95ed1ce1531cf0f5e7ab74f3352dbdd01e6a64`. Não é autorização de implantação.

## O que está no pacote

- Aceite de lotação vinculado à reserva, ao operador ativo e ao horário no cadastro privado. Uma reserva indicada não pode cair no aceite comum ou por grupo. O aviso de lotação insuficiente aparece no painel.
- Despacho só pelo par motorista/veículo da agenda, para o operador ativo vinculado à reserva de teste. A migração 166 exige autorização do banco para o par reserva/operador, o cliente e os recursos exatos, por no máximo duas horas. Uma pausa ou revogação bloqueia leitura, início, despacho e conclusão. A versão mantém o modal antigo para reservas comuns.
- PIN de quatro dígitos no detalhe do cliente dono, após início, com conclusão pelo RPC especial. Não usa o PIN antigo se a consulta falhar. Não envia OS, mensagem, e-mail ou push relacionados aos IDs do piloto.
- Preserva catálogo, regras de preço, gateway, Pix e parcelamento. O checkout bloqueia cobranças para as reservas de homologação pré-registradas e grupos que as contenham. O banco também rejeita registros de pagamento para IDs cadastrados nos dois pilotos, sem mudar a regra de reservas comuns. Registros pagos ou ligados a janelas do Pix histórico não podem entrar na operação privada de transfer.

## Evidências e limite desta revisão

- Compilação do painel do operador, testes focados de escopo, checkout, comunicação e despacho.
- 15 testes locais: lote concorrente com última vaga, escopo e revogação de transfer, despacho repetido sem duplicação, PIN de quatro dígitos, bloqueio de pagamentos do piloto e de notificações. O estado pago nesse teste é sintético e não gera qualquer registro de pagamento.
- Testes de interface fornecidos; o navegador automatizado não executou nesta revisão. Nenhum teste autenticado foi feito no painel hospedado com o código deste pacote.

## Antes de ligar qualquer piloto hospedado

1. Não ligar a configuração global de despacho. A migração 165 já foi instalada com a função desligada e não deve ser repetida. Após aprovação, conferir o estado atual do banco e preparar 154, 155, 163 e 166 como instalação atômica com as duas chaves privadas desligadas. Não aplicar 151 em produção neste pacote: a restrição apropriada ao piloto já é verificada nos RPCs. Não alterar reservas do Pix anterior.
2. Preparar IDs novos para reservas segregadas, sem grupos ou pernas, com dados de contato fictícios e recurso de frota reservado só para teste. Configurar primeiro a lista de bloqueio no servidor; cadastrar as reservas e a autorização curta no banco só depois. Não usar a conta do piloto Pix anterior. Não ligar cobranças, ordens de serviço, notificações ou repasses.
3. Rodar os ensaios de navegador e o teste autenticado do painel, primeiro sem flags e depois com os pares exatos do piloto. Confirmar o plano de retorno da API e do painel antes de solicitar aprovação separada para o pacote hospedado. Não há autorização para ativação comercial.


### Pausa e retorno

A pausa é feita primeiro no banco, desativando apenas `private_transfer_operation_enabled` e `private_shared_tour_acceptance_enabled`, e revogando as autorizações do ensaio. A lista de bloqueio de pagamento e mensagem continua em vigor até a limpeza dos registros de teste. Depois, se necessário, retornar à versão anterior do painel e da API; preservar todos os registros financeiros que já existiam. As rotinas adicionadas ficam desligadas. Não executar automaticamente reversões que apaguem pagamentos ou afetem o catálogo.
