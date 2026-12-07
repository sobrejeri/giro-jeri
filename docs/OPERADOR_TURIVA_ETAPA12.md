# Turiva Operador — etapa 12: prontidão comercial

**Decisão atual: não ativar.** A etapa 11 comprovou no painel publicado um aceite para a última vaga, despacho único após confirmação sintética e conclusão com PIN de quatro dígitos. O exercício usou reservas e contas dedicadas; não emitiu cobrança, ordem de serviço ou mensagem. No fim, as reservas foram arquivadas e as duas chaves de piloto ficaram desligadas. A versão publicada é `36e8d15fb4e4b718d4524345a94648b80c46472b`.

## Diagnóstico inicial

- 17 passeios ativos no catálogo; nenhuma saída futura encontrada com região, horário, agenda ativa e lotação disponível cadastrados no inventário consultado.
- 31 rotas de transfer ativas; dois recursos com janelas de agenda futuras vinculados a operadores ativos, excluindo as contas do piloto. Uma contagem não valida cobertura, veículo, agenda operacional nem prestador apto.
- Nenhum registro nas duas filas agregadas verificadas: solicitação futura aguardando aceite e pedido futuro pago aguardando despacho. Isso não demonstra ausência de ocorrências ou de atendimentos em outros pontos.
- O aceite de última vaga e o despacho testados estão restritos às rotinas de homologação. Não abrir essas chaves para produção comercial. Os testes de Pix e cartão aprovados pelo titular não precisam ser repetidos.

## Entrada segura, em etapas

1. **Observação:** usar a checagem diária existente em leitura agregada, sem dados pessoais ou ação em pedidos. Serve para detectar inventário, fila ou problema de saúde, não é monitoramento contínuo.
2. **Primeiro recorte:** selecionar uma única saída de passeio com região, data, horário, vagas verificadas e responsável de retaguarda. Deixar combos, cotação sem tabela, estacionamento e repasses fora do primeiro recorte. Não tratar disponibilidade não cadastrada como disponibilidade positiva.
3. **Prontidão de software:** preparar o mecanismo comercial separado do piloto. Validar a retenção e a conversão da vaga em ocupação sem dupla contagem, tentativa repetida, cancelamento e vencimento. Implementar execução no servidor, auditoria, escalonamento humano, modo sem gravação e comando de pausa. Para transfer, validar calendário verdadeiro, limites de operação e conciliação sem repetir cobranças.
4. **Operador autenticado em modo sombra:** computar a ação que seria tomada e registrar só para a equipe, sem aceitar, cotar ou despachar. Conferir a saída e as divergências com o responsável. O status ou um aviso de pagamento sozinho não serve como autorização para despachar.
5. **Ativação restrita:** somente após validação e autorização específica do titular. Exigir o modo desligado como padrão, IDs de recorte explícitos, janela curta e instrução de retorno. Checkout normal, Pix, cartão, catálogo, comissões e repasses permanecem intocados.
6. **Expansão:** após aprovação dos resultados, homologar cada modalidade restante por separado. Atendimento, comunicações, despacho real e financeiro têm limites e permissões próprios.

## Fechamento da etapa

Para concluir a etapa 12, apresentar evidência da agenda real e dos dados da saída, relatório do modo sombra, pausa verificada e autorização expressa para o primeiro recorte comercial. Qualquer divergência de vaga/pagamento ou ação fora do recorte implica pausa e revisão humana. Preservar os registros de pagamento e não usar a migração de homologação como mecanismo de operação real.

Este documento está somente no ramo de homologação. Não gera deploy nem altera configurações de produção.
