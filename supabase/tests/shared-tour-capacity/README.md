# Ensaio de lotação por saída do passeio compartilhado

Validação de banco descartável. Nenhum arquivo desta pasta é migração ou API
de produção. O ensaio parte de uma saída fictícia com 10 lugares, 9 já usados,
e dois pedidos de um passageiro para o mesmo horário. O teste lança as duas
solicitações em sessões separadas. Só uma pode segurar a última vaga e repetir
a chamada do pedido vencedor não segura um segundo lugar.

Também cobre saída bloqueada, horário genérico sem lotação registrada, saída
em outro município, grupo grande demais, dia da semana inválido e horário
inativo. Sem uma saída exata na agenda, o resultado é **revisão manual**, não
aceite. Nenhum status de reserva ou pagamento muda durante o ensaio.

Execute `bash scripts/test-transfer-quote-db.sh` onde PostgreSQL estiver
disponível. O script inicializa um banco novo sem rede e elimina os arquivos
ao terminar. Nunca aponte o ensaio para o banco comercial.

Antes de integrar ao painel: cadastrar e validar capacidade real por saída,
ligar o aceite à retenção em uma transação, reconciliar pagamento e cancelamento
sem liberar vaga por prazo sozinho, e testar essas regras em homologação.

O ensaio de ciclo de pagamento usa somente recibos sintéticos no próprio banco.
Compara referência, valor e horário. Mesmo com cancelamento, uma cobrança
pendente não libera a vaga. Só depois de o teste registrar vencimento sem
pagamento é que a vaga volta a ficar disponível. Pagamento no prazo mantém a
vaga; pagamento fora do prazo ou com valor diferente fica para revisão. Não
há integração com gateway, despacho ou mensagem.

## Consulta no painel de homologação

O painel de **Novas** pode mostrar **Consultar lotação** para um passeio
compartilhado que ainda aguarda aceite. A API não apresenta a opção por
padrão: `TURIVA_SHARED_TOUR_CAPACITY_PREVIEW=true` é para homologação.
A consulta usa a saída exata do cadastro (passeio, município, data e
horário), respeita a área de atuação e não revela dados do cliente.
É apenas um retrato do cadastro. Nem mesmo um resultado positivo garante
vaga ou permite ignorar a retenção atômica antes de aceitar.

## Navegador, HTTP e banco no mesmo teste

`e2e/10-shared-tour-acceptance.spec.js` roda o painel do operador com o servidor
Express local de `e2e/helpers/shared-tour-homologation.mjs`. A intercepção do
navegador apenas encaminha as chamadas ao servidor local. Sessões, acesso ao
pedido, recusa de preço vindo da tela e aceite são verificados via HTTP.
O servidor cria duas solicitações para a mesma saída fictícia e não
lê credenciais nem chama gateways. A regra de agenda decide a única vaga.
O CI usa `PLAYWRIGHT_TRANSFER_OPERATOR=true` e `PGLITE_FIXTURE_DIR` já
preparado para rodar o painel. Não use esse servidor fora de testes.
