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
