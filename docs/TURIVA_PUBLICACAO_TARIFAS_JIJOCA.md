# Turiva: pacote de publicação da primeira tabela Jeri → Jijoca

Escopo: habilitar apenas o primeiro cadastro conjunto das duas tarifas no painel, a partir da versão que está no ar. Não há atualização de preço ou da reserva, novas cobranças, publicação de teste, mudança de outras rotas, agendamento de frota ou ativação do operador. O responsável continua sendo quem decidirá e cadastrará os preços reais; não usar as cifras do ensaio.

### O que vai para produção, se aprovado

- Cinco arquivos de código da proteção: formulário do Catálogo, cliente de API e seu validador, rota administrativa e seu serviço.
- Migration `174_jijoca_first_vehicle_matrix.sql`: função de escrita limitada ao serviço do backend e índice contra duplicata na ida. A migration não insere nem altera tarifas.
- Os arquivos de teste e esta documentação servem apenas de evidência. Não é necessário levar código dos pilotos, scripts de agenda ou outros commits da homologação.

### Ordem e portões de mudança

1. Conferir por leitura o commit ativo e a branch oficial. Se divergirem da base testada, reconstruir e testar este pacote antes de publicar. Confirmar dois modelos esperados ativos e compatíveis, rota ativa terrestre com preço fixo, nenhuma tarifa específica anterior e ausência de duplicatas. Registrar o preço de referência e a contagem da volta sem alterar registros. Se qualquer condição mudar, parar e revisar.
2. Em uma janela combinada, com automação desligada, aplicar somente a migration autorizada antes de qualquer deploy do código. Se houver bloqueio ou duplicatas, não insistir nem limpar linhas: o banco deve voltar ao estado anterior da transação.
3. Confirmar a função, o índice, a permissão reservada ao backend e as mesmas contagens da ida e da volta. Atualizar primeiro a API Render com o código aprovado; confirmar o commit no health endpoint. Só então atualizar o painel admin, sem mudar checkout ou publicar pilotos. Se o método de publicação disponível não permitir essa ordem, parar antes do push.
4. Confirmar no painel admin que aparece **Salvar as duas tarifas** somente na ida elegível; não enviar o formulário com preço fictício em produção. Confirmar checkout de leitura e os mesmos dados, sem aceitar reserva nem emitir pagamento. O titular pode inserir os valores reais quando decidir, em uma ação própria.

### Reversão sem apagar dados

Se a API ou o painel falhar, reverter primeiro o painel e depois a API à versão anterior. A migration aditiva pode ficar inerte, protegendo contra duplicatas, desde que o código antigo continue saudável. Consultar por leitura se alguém gravou preços após a publicação. Nunca apagar ou ajustar tarifas no rollback. Se for necessário remover o índice ou a função, tratar como operação separada, com aprovação e revisão do estado atual. Revalidar o serviço e os preços após qualquer reversão.
