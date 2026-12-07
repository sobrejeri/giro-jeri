# Turiva · passagem de homologação para atendimento supervisionado

A produção mantém apenas observação agregada. O backend da revisão privada foi publicado fechado por padrão. No banco de produção, o ensaio usou uma reserva e uma identidade fictícias em uma transação desfeita: decisão única, versão inválida recusada, pausa e reserva inalterada. Não houve login real de administrador nesse ensaio, pagamento, contato ou despacho. A leitura e a escrita da rota retornam 404 enquanto fechada.

## Entregas para validação final

- Tela administrativa de revisão privada: /revisao-privada/transfer/:bookingId no painel. Usa o login existente e faz confirmação explícita antes do registro. Sem link na navegação geral, sem estoque ou financeiro. É uma recomendação, não um aceite. Esta tela está em homologação, não publicada.
- Fonte verificável de relatório parcial: scripts/turiva-operational-daily-source.sql. Executar em transação somente leitura, com a data civil fechada de Fortaleza. Mostra reservas geradas, conclusões registradas, preços cotados e aceites de estacionamento com carimbo de data. Não comprova demanda, envio de mensagem, pagamento ou repasse, e pode incluir testes não marcados. Valores financeiros não apurados não viram R$ 0,00.
- O usuário já validou o recebimento por cartão e Pix. Não criar nova cobrança apenas para repetir essa prova.

## Sequência de ativação e critério de pausa

1. Testar o painel com login real de um único administrador designado, em uma reserva fictícia por até 30 minutos. Validar uma recomendação, repetição negada e desligamento; encerrar o teste e remover escopos temporários. Isso não habilita atendimento real.
2. Para o primeiro atendimento real, separar uma única modalidade, um operador responsável e uma janela com cobertura humana. Recomendo começar por transfer privativo, sob supervisão, usando o fluxo já existente do operador para decisões reais. O Dot não administra contatos ou confirmações até o fluxo ter autorização e controles verificados.
3. Conferir com o responsável os estados antes/depois do aceite, pagamento confirmado pelo provedor, atribuição, pausa e trilha de decisão. Nunca registrar conclusão física sem a confirmação prevista; PIN só quando exigido. Pedido, notificação ou pagamento incertos ficam para revisão humana. Não redisparar efeitos externos.
4. Tratar a origem dos dados financeiros e de atendimento como avanço separado. O relatório operacional parcial pode ser conferido agora; não apresentar comissão/repasse como apurado sem fonte conciliada.
