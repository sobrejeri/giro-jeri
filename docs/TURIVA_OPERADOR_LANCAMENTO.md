# Turiva Operador V1: validação integrada

Este pacote de homologação agrega as mudanças das PRs #120 a #124 e adiciona o reenvio idempotente do carrinho de estacionamento. O ambiente de teste usa uma identidade de operador, duas filas de eventos fictícios e a API de decisões de teste. A rota interna de cenários fica montada apenas em `NODE_ENV=test`; não habilitar esse modo em serviços de produção.

## Perda da resposta no carrinho

Cada veículo do rascunho tem uma chave estável, persistida no navegador. Se o servidor gravar e a conexão cair antes da resposta, o reenvio devolve a reserva original e não executa novamente os efeitos do fluxo de criação. O banco exige unicidade da chave por comprador. Alterações de unidade, veículo, placa ou período com a mesma chave retornam conflito, em vez de criar silenciosamente outra reserva. Clientes anteriores seguem aceitos sem chave; a garantia de reenvio requer o carrinho atualizado e a migração aplicada.

## Antes de qualquer publicação

- Manter PR em rascunho até a integração com servidor isolado e a homologação completa. O painel local usa gateway simulado. Validar em sandbox oficial, inclusive callbacks, confirmação, revisão de pagamento sem vaga e regra de repasse por unidade.
- Preparar o ambiente com segredos exclusivamente no servidor, sem copiar credenciais ou registros comerciais. Testar o botão de pausa, auditoria e fallback para o atendimento humano.
- Testar migrações **143** e **144** em ambiente descartável e depois em homologação. Aplicá-las antes de qualquer API dependente, somente com autorização e plano de reversão. A 144 é aditiva e mantém clientes antigos compatíveis.
- Planejar **uma versão coordenada** para GitHub Pages, API no Render e banco no Supabase. Um merge pode disparar Pages e Render em paralelo. Não presumir publicação atômica: confirmar que a migração e a API nova entram antes da interface que depende da proteção de reenvio, inclusive se for necessário bloquear temporariamente a publicação da interface. Usar o mesmo commit de lançamento e verificar as versões após a janela.
- Iniciar com automação comercial desativada. Ativar gradualmente apenas após a homologação e autorização do responsável, com checagem pós-deploy e mecanismo de pausa testado. Este pacote não ativa atendimento, repasses nem pagamentos em produção.

## Ensaio integrado: pagamentos de duas unidades

```sh
node --test packages/api/test/dotParkingLifecycle.test.js
```

O ensaio usa dois estacionamentos fictícios com valores e recebedores
diferentes. A API rejeita o operador da outra unidade, emite cobranças
**simuladas** com o split da unidade correta e reaproveita a tentativa aprovada
no reenvio. O Dot recebe apenas fatos derivados do ensaio: segue o fluxo de
estacionamento sem motorista quando a reserva está confirmada, mas pede revisão
humana se o pagamento foi aprovado e a vaga não foi confirmada. Nenhum repasse
é executado ou validado externamente por esse ensaio.

Para homologar on-line, conectar apenas uma API isolada, um banco com dados
fictícios e as credenciais oficiais de teste. Não usar a aplicação de produção,
seus usuários, configurações copiadas de pagamentos ou o banco de outro
projeto. Manter envio de e-mail, push, WhatsApp e rotinas de repasse desligados.
O botão de pausa e a auditoria do operador hospedado ainda precisam ser
homologados nesse ambiente.

A migração **145** precisa entrar junto às migrações antecedentes, antes da
versão da API que passa a reservar uma tentativa exclusiva para a cobrança
inicial de estacionamento. A migração não envia cobranças, não muda registros
antigos e não ativa o operador. Verificar no sandbox a pendência sem resposta,
a reentrega de webhook e a conciliação antes de habilitar fluxo comercial.

### Escopo de reservas por conta e unidade

`node --test packages/api/test/parkingReservationIsolation.test.js` envia
duas reservas fictícias pela API: cada turista recebe apenas a sua na lista
pessoal, e cada operador apenas a que pertence à sua unidade. O teste confirma
as permissões de detalhe e aceite nas duas direções. O gateway não recebe
nenhuma chamada. A Unidade B cadastrada no site fica inativa e não se usa
para este teste automatizado.

A validação de entrada e retirada usa o PostgreSQL descartável:
`bash scripts/test-parking-payment-db.sh`. Uma retirada com PIN não podia
concluir por referência de coluna ambígua no SQL. A migração **146** corrige
essa rotina, preservando a assinatura do backend e restringindo sua execução
ao servidor. O teste confirma o isolamento por unidade, a exigência de
pagamento para entrada e o uso único do PIN dentro da validade. Ainda falta
repetir o fluxo pelas telas em ambiente de homologação isolado.

### Roteiro nas duas telas

`npx playwright test -c playwright.operador.config.js` também abre o painel do
operador e a tela do turista em dois servidores locais, isolados de rede
externa. O roteiro passa pelas rotas reais de reserva, aceite e pagamento
simulado; registra a entrada na tela do operador, solicita o PIN na tela do
turista, recusa um PIN incorreto e conclui com o PIN válido. O PIN deixa de ser
exibido assim que o app recebe o estado concluído. O teste anterior do
PostgreSQL continua garantindo a rotina real do banco separadamente.
