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

| Direção | Hilux 4x4 (homologação) | Jardineira (homologação) |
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

Na primeira tabela da ida **Jeri → Jijoca**, a proteção autorizada em 07/12 já está publicada: use **Salvar as duas tarifas**. O botão não altera os dados gerais da rota nem escolhe valores. A volta, as outras rotas e as edições posteriores ao primeiro cadastro não foram alteradas. O protótipo SQL em `scripts/turiva-initial-jijoca-matrix-rehearsal.sql` continua exclusivo do ambiente descartável e não deve ser executado em produção.

O ensaio de tela roda com Chromium e API isolada de homologação, usando as tabelas de catálogo do esquema base e as migrações pertinentes. Ele verifica que o botão não envia uma tarifa incompleta, mantém a tabela vazia se uma gravação falhar, reabre a ida com os dois valores persistidos e deixa a volta e os preços de referência iguais. A sessão do painel é uma fixture; nenhum login comercial, pagamento ou deploy é feito.

### Conferência da janela antes de aceitar (somente homologação)

`node scripts/turiva-jijoca-supervised-window.mjs < evidencias.json` é uma prévia local, sem acesso a banco ou API. O JSON aceita apenas o ID fixo da rota, horário pretendido em milissegundos UTC, duração confirmada em minutos e dois conjuntos de evidência: motorista e veículo, cada um com uma janela livre contígua previamente conferida após descontar alocações. Cada conjunto inclui hora de conferência, fim físico do compromisso anterior, reposicionamento confirmado até o novo embarque e o próximo embarque confirmado, ou ausência dele expressamente verificada. Não envie nomes, contatos, PIN ou comprovantes.

Para cada recurso, a janela começa depois do reposicionamento anterior **mais 30 minutos** e termina com tempo suficiente para o trajeto confirmado e o reposicionamento posterior **mais 30 minutos**. A prévia cruza as duas janelas. Evidência antiga, incompleta ou ausência de interseção exige revisão manual. Um horário que caiba na prévia não autoriza aceitar, oferecer novo horário, reservar frota, cobrar ou despachar. Os 40 minutos são o cenário de homologação; antes de uso real confirmar duração e horários da solicitação.


### Parecer conjunto de agenda e tarifa (somente homologação)

Para a ida Jeri → Jijoca, o preparador `turiva-first-transfer-review.mjs`
agora usa essa mesma conferência: em `evidence` informe
`durationConfirmed: true`, `durationMinutes` e, em cada entrada de
`schedules`, `confirmedAtMs` e `freeWindow: { confirmed, startMs, endMs }`.
A duração conferida deve ser idêntica à do snapshot autorizado. O parecer
usa o embarque e os IDs da própria reserva, e só fica pronto para decisão
humana quando a janela dos dois recursos e a tarifa aplicável conferem.
Não retorna horários internos, IDs ou valores. As demais direções mantêm a
revisão anterior. O comando não consulta nem altera produção.
