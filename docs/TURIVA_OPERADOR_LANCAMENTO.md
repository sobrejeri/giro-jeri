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
