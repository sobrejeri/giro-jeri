# Primeiro transfer privativo terrestre supervisionado

Escopo inicial: reserva direta, só os quatro sentidos entre Jericoacoara e Jijoca ou Preá, sem combo nem operação automática. A observação avisa o responsável quando houver um pedido. Um alerta não equivale a disponibilidade ou aceite.

## Roteiro de revisão

1. O responsável identifica a reserva no painel, verifica a rota e seleciona a dupla motorista/veículo compatível com os passageiros e a bagagem. Confirma origem, destino, data, hora e antecedência. Não confundir reserva direta com cotação.
2. Executar scripts/turiva-local-direct-fleet-shadow.sql dentro de BEGIN READ ONLY, com IDs verificados no painel e repasse dos parâmetros por bind. Não usar resultado de planilha, texto de cliente ou nome de rota como substituto dos IDs. Horário sem regra estruturada, falta de vagas/agenda, reserva paga ou colisão pedem análise manual.
3. O responsável confirma onde e quando motorista e veículo ficam disponíveis antes do embarque e o deslocamento até ele; confere também os dois trajetos de reposicionamento para uma eventual próxima corrida. Usar o fim físico do serviço, não um horário já acrescido de margem. Exigir os minutos de deslocamento **mais 30 minutos**. Não assumir que os recursos estão no mesmo local, nem que não há corrida posterior quando o dado não está disponível.
4. Conferir o valor final por veículo no cadastro autorizado, incluindo acréscimos e descontos já aprovados. Se não bater com o valor indicado na reserva, parar para revisão. Não oferecer valor ou desconto improvisado.
5. O preparador scripts/turiva-first-transfer-review.mjs combina a prévia de agenda e as confirmações humanas por entrada padrão com campos agenda e evidence. O contrato de evidência é interno e não deve ser exposto como API ou formulário público. Clonar do snapshot aprovado somente os campos de escopo e horário necessários; inserir confirmedAtMs, origin=human_operator_review, schedules (duas agendas com IDs dos recursos, confirmação e evidências anteriores/posteriores) e price (moeda BRL, cents do total final e veículo verificado). O código valida o contrato em packages/api/src/services/firstTransferReviewPacket.js. Não registra entrada de clientes nem emite contatos no resultado.
6. ready_for_human_decision significa que a prévia bateu, não que a reserva foi aceita. O responsável revê dados recentes no painel e segue as regras da plataforma. Não cobrar de novo para testar. Depois de confirmar pagamento na fonte autorizada e situação operacional, só despachar ou concluir com os requisitos do produto e a devida autorização. PIN, quando exigido, é informado pelo cliente no fluxo apropriado; nunca usar PIN simulado em serviço real.

A prévia expira em dois minutos, e evidência humana em quinze. Alterar horário, rota, versão da reserva ou dupla exige nova conferência. Não publicar o branch de homologação diretamente no ambiente comercial. Nenhum recurso fica preso ao consultar ou gerar o parecer.

## Conferência da tabela por veículo

Em 07/12, as quatro direções tinham apenas valor genérico da rota, sem regra ativa por veículo. O piloto exige um único veículo de catálogo escolhido, compatível, e distingue esse modelo do cadastro do veículo físico da frota. A recomendação só avança com preço específico da rota e do veículo: tabela válida para a região/data, ou autorização explícita do valor para a reserva em revisão. A tarifa genérica não é aceita como prova de preço individual. Não se inferem ida e volta iguais.

| Direção | Hilux 4x4 | Jardineira |
|---|---|---|
| Jericoacoara → Jijoca | R$ 200 por veículo | R$ 200 por veículo |
| Jijoca → Jericoacoara | A confirmar | A confirmar |
| Jericoacoara → Preá | A confirmar | A confirmar |
| Preá → Jericoacoara | A confirmar | A confirmar |

No pacote interno de revisão, price identifica catalogVehicleId e vehicleResourceId. A origem catalog_vehicle_rate exige uma única tarifa ativa e compatível no nível aplicável (região exata antes da geral) e o mesmo valor unitário gravado na reserva; individual_price_approved exige approvedForThisBooking=true, de confirmação do responsável. Em ambos os casos o valor final deve casar com a reserva. O código não muda preços, não usa o preço-padrão como aprovação, não cancela e não cobra. Revisar a correspondência entre veículo cadastrado e veículo real, e diferenças de bagagem/capacidade, manualmente.

Se houver duas tarifas vigentes no mesmo nível, alteração no preço-base ou divergência na linha do veículo, o parecer não trata a tabela como prova. A regra não substitui a conferência humana do total final e não muda o checkout.

### Jeri → Jijoca (somente ida)

Em 07/12, o responsável informou **40 minutos de trajeto** e **R$ 200 por
veículo** para os dois modelos. A folga de 30 minutos além do deslocamento
continua separada do tempo de trajeto. O ensaio não publica tarifa, não
altera reserva existente e não extrapola para Jijoca → Jeri ou para Preá.
O preço-base genérico do checkout lido na produção era R$ 250; a prévia
`scripts/turiva-jeri-jijoca-pricing-preview.sql` confere se os dois modelos
cobrem todo o catálogo terrestre elegível antes de qualquer ação no cadastro.

### Handoff dos preços reais após homologação

O titular ajustará os preços em **Catálogo → Transfers → Rotas Tabeladas →
Editar Rota → Preço por veículo nesta rota**. Conferir primeiro o sentido
da rota e incluir todos os modelos que devem continuar disponíveis. Os
R$ 200 são só dados de teste, não instrução de publicação.

O editor publicado faz chamadas separadas para a rota e para cada veículo.
Uma falha no meio pode deixar parte da tabela salva, indisponibilizando
o outro veículo. Não assumir que uma mensagem de erro desfez o primeiro
preço. Se isso ocorrer, recarregar o editor, comparar os dois modelos e
não iniciar o atendimento até reconciliar a tabela. Não é necessário
emitir cobrança para conferir os preços.

A consulta em `scripts/turiva-initial-jijoca-matrix-rehearsal.sql` é um
protótipo **exclusivo de banco descartável** para salvar os dois valores de
uma vez. O ensaio com falha de gravação em uma entrada exige zero valores
persistidos. Não substitui o editor publicado; faltam integração com o
painel e teste de concorrência antes de qualquer adoção ou deploy.

### Primeiro cadastro conjunto no painel (somente branch de homologação)

Em **Catálogo → Transfers → Rotas Tabeladas → Editar Rota**, a ida **Jeri → Jijoca** sem histórico de preços por veículo agora oferece **Salvar as duas tarifas**. O botão grava o primeiro preço da Hilux e o da Jardineira juntos. Ele não altera os dados gerais da rota; **Salvar Rota** continua separado. Salvar uma tarifa só, editar uma versão desatualizada ou gravar durante outra alteração dá erro, sem gravação parcial. A volta e as demais rotas não usam este fluxo.

O teste usa R$ 200,00 por veículo em banco descartável; não há valor de produção embutido. Nenhuma alteração de preço é feita pela migration, que só instala a proteção de dados. Antes de considerar publicação, validar a migration e o botão num ambiente privado com o esquema completo, checar que não existem duplicatas antigas na rota, e combinar a liberação com o titular. Cabe ao titular cadastrar os valores reais após a homologação.

O ensaio de tela roda com Chromium e API isolada de homologação, usando as tabelas de catálogo do esquema base e as migrações pertinentes. Ele verifica que o botão não envia uma tarifa incompleta, mantém a tabela vazia se uma gravação falhar, reabre a ida com os dois valores persistidos e deixa a volta e os preços de referência iguais. A sessão do painel é uma fixture; nenhum login comercial, pagamento ou deploy é feito.
