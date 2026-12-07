# Turiva Operador — etapa 12: prontidão comercial

**Decisão atual: não ativar.** A etapa 11 comprovou no painel publicado um aceite para a última vaga, despacho único após confirmação sintética e conclusão com PIN de quatro dígitos. O exercício usou reservas e contas dedicadas; não emitiu cobrança, ordem de serviço ou mensagem. No fim, as reservas foram arquivadas e as duas chaves de piloto ficaram desligadas. A versão publicada é `36e8d15fb4e4b718d4524345a94648b80c46472b`.

## Diagnóstico inicial

- 17 passeios ativos no catálogo; o inventário consultado não tinha lotação cadastrada para saídas futuras. Esse dado histórico não é requisito para o compartilhado.
- 31 rotas de transfer ativas; dois recursos com janelas de agenda futuras vinculados a operadores ativos, excluindo as contas do piloto. Uma contagem não valida cobertura, veículo, agenda operacional nem prestador apto.
- Nenhum registro nas duas filas agregadas verificadas: solicitação futura aguardando aceite e pedido futuro pago aguardando despacho. Isso não demonstra ausência de ocorrências ou de atendimentos em outros pontos.
- O aceite de última vaga e o despacho testados estão restritos às rotinas de homologação. Não abrir essas chaves para produção comercial. Os testes de Pix e cartão aprovados pelo titular não precisam ser repetidos.

## Entrada segura, em etapas

1. **Observação:** usar a checagem diária existente em leitura agregada, sem dados pessoais ou ação em pedidos. Serve para detectar mudanças em catálogo, fila ou problema de saúde, não é monitoramento contínuo.
2. **Primeiro recorte:** selecionar uma saída de passeio compartilhado com região, data, horário e responsável operacional. É permitido gerar agendamentos de 1, 100 ou mais passageiros sem consultar capacidade, vagas ou frota cadastradas. O operador organiza os veículos e motoristas fora do Turiva. Deixar combos, cotação sem tabela, estacionamento e repasses fora desse recorte.
3. **Prontidão de software:** preparar o mecanismo comercial separado do piloto. Validar o cadastro do agendamento compartilhado e o encaminhamento ao operador, sem vincular frota ou travar assentos; testar repetição segura, cancelamento e vencimento. Implementar execução no servidor, auditoria, escalonamento humano, modo sem gravação e comando de pausa. Para transfer, validar calendário verdadeiro, limites de operação e conciliação sem repetir cobranças.
4. **Operador autenticado em modo sombra:** computar a ação que seria tomada e registrar só para a equipe, sem aceitar, cotar ou despachar. Conferir a saída e as divergências com o responsável. O status ou um aviso de pagamento sozinho não serve como autorização para despachar.
5. **Ativação restrita:** somente após validação e autorização específica do titular. Exigir o modo desligado como padrão, IDs de recorte explícitos, janela curta e instrução de retorno. Checkout normal, Pix, cartão, catálogo, comissões e repasses permanecem intocados.
6. **Expansão:** após aprovação dos resultados, homologar cada modalidade restante por separado. Atendimento, comunicações, despacho real e financeiro têm limites e permissões próprios.

## Fechamento da etapa

Para concluir a etapa 12, apresentar evidência dos dados da saída e do encaminhamento ao operador responsável, relatório do modo sombra, pausa verificada e autorização expressa para o primeiro recorte comercial. Qualquer divergência no pedido ou no pagamento ou ação fora do recorte implica pausa e revisão humana. Preservar os registros de pagamento e não usar a migração de homologação como mecanismo de operação real.

Este documento está somente no ramo de homologação. Não gera deploy nem altera configurações de produção.

## Regra corrigida pelo titular

No passeio compartilhado, o número de passageiros serve para o agendamento e é informado ao operador. O Turiva não compara esse número à capacidade de veículos, não exige confirmação de frota para gerar o agendamento e não aplica teto fixo de passageiros. O operador organiza os veículos e motoristas fora da plataforma. Permanecem as verificações de catálogo, horário, antecedência e preço; agendamento não comprova despacho. Esta regra não altera privativos, transfers ou o fluxo comercial atual.

A versão de homologação remove as antigas travas de 50 ou 200 passageiros na API somente para passeio compartilhado. O cálculo continua por pessoa, sem selecionar veículos. A validação técnica do formato da quantidade e do valor permanece. Antes de publicar, validar a solicitação real em homologação privada e conferir o encaminhamento no painel do operador, sem gerar cobrança.

## Verificação do agendamento compartilhado

- Validado localmente nos handlers reais com banco, autenticação e notificações simulados: o pedido para 1, 100 ou 201 pessoas preserva a quantidade, usa o preço do catálogo, é listado como aguardando aceite para o operador da região e não aparece para o operador de outra região. Nenhuma reserva, cobrança ou mensagem real foi criada.
- O piloto anterior de lotação não implementa essa regra comercial: mantém inventário e limite de 200 no aceite privado. Preservá-lo desligado; não reajustar seus limites, ativar flags ou usá-lo como evidência de aceite de compartilhado sem frota.
- A mudança para `paid` ainda passa pelo gatilho legado de disponibilidade da base. Investigar e separar a contabilidade de lotação somente para o fluxo compartilhado sem frota antes de liberar uso comercial. Provar isolamento de fluxos e que demais agendamentos preservam seus controles. Não repetir pagamentos reais.
- A fila normal aplica município e preferências de modais/veículos inferidas do catálogo. Isso não verifica lugares, mas pode esconder solicitações de um operador que organizaria outro veículo. Antes de liberar o fluxo, confirmar a regra de roteamento e testar os cenários com preferências restritivas.
- Ensaio integrado seguinte: usar uma base descartável e dados sintéticos, interceptar gateways e notificações, executar solicitação e carrinho conforme os pontos de entrada do comprador, conferir a fila na interface do operador da região e verificar que o ambiente não gerou cobrança, envio ou despacho. O isolamento da produção continua obrigatório.
