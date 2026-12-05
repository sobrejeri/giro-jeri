# Turiva · Operador virtual V1
Estado: piloto local de decisões com eventos sintéticos. Não há integração
contínua, conta de operador, envio de mensagens ou operação comercial ativa.

## Inventário e lacunas
| Fluxo | O que já existe no Turiva | O que falta para o Dot |
|---|---|---|
| Solicitação, aceite e capacidade | API de operador, trânsito por reserva/grupo/perna; verificações de região e atualização condicional de estado; agenda e catálogo | Adaptadores por modalidade, disponibilidade comprovada e reserva de capacidade atômica sob a identidade operacional; corrida de dois operadores em ambiente isolado |
| Passeio e transfer sob cotação | Rotas separadas de cotação e resposta do cliente; cadastro de veículos, preços por rota/veículo e regras de antecedência | Preço resolvido no servidor a partir de regra aprovada, versão e validade registradas, roteiro/paradas e sem cotação se faltar regra |
| Combos e ida/volta | Reservas agrupadas e reservas com pernas | Verificar todas as pernas, capacidade e consequência de falha parcial; nunca confirmar o conjunto sobre uma única evidência |
| Pagamento | Webhook Pagar.me no backend; registros de tentativas e eventos | Receber evento interno somente após a conferência/atualização autorizada pela integração de pagamentos; conciliar valor, reserva e idempotência. Nenhuma credencial financeira para o operador |
| Despacho e OS | API de execução de reserva, lista de executores e rota de ordem de serviço | Confirmar agenda do motorista e veículo e vincular por ação atômica depois do pagamento efetivo; não tratar o estado técnico assigned antes do pagamento como despacho |
| Mensagens e notificações | Conversas e mensagens vinculadas à reserva, notificações existentes | Primeiro homologar chat interno com contas fictícias; WhatsApp ou outro canal entra somente após prova da conexão, envio e roteamento humano |
| Execução e conclusão | Estados comercial/operacional, fluxo de início/finalização e validação de PIN quando aplicável | Evidência do prestador/cliente, PIN validado no backend sem expor seu valor ao Dot; não confundir ausência de evidência com serviço concluído |
| Estacionamento | Rotas próprias para cotar, aceitar via RPC, cobrar, entrar/sair, pedir extensão; controle financeiro separado | Homologar capacidade por veículo e período, evidência presencial ou confiável de entrada/saída e PIN de retirada; tratar extensões e cancelamentos conforme a política da unidade |
| Financeiro e exceções | Rotas financeiras e trilhas de auditoria | Visão agregada para bruto/comissão/líquido/repasses por período e modalidade, fila humana para disputas, reembolso ou atraso; nenhuma operação bancária |

## Arquitetura recomendada para homologação e depois produção
1. **Turiva como fonte da verdade.** Gravar evento durável no backend na mesma
   transação da mudança de negócio; publicar só referência, tipo, data e
   versão. A fila deve conseguir reentregar após falhas; reconciliar perdas
   e eventos fora de ordem. Não enviar nome, telefone, PIN ou dados financeiros
   pessoais no evento. Usar entrega interna autenticada, com rotação de segredo
   e prazo/rejeição de replay; não presumir gatilho Turiva nativo no ChatGPT.
2. **TURIVA OPERADOR IA**, identidade dedicada e revogável, com permissões
   por empresa/unidade, região e modalidade. Separar leitura de fila/catálogo/
   status, cotação autorizada, aceite, despacho, chat e conclusão com prova.
   Reservar configuração, dados bancários, reembolsos e estornos ao humano.
   Nunca usar credencial de admin, service role do Supabase ou chave do gateway
   como identidade do operador.
3. **Uma API restrita**, reutilizando regras de domínio das rotas atuais, sem
   delegar ao Dot atualização direta de tabelas. A operação deve revalidar
   estado, preço/tarifa, prazo, capacidade e elegibilidade na transação.
   Escritas com chave de idempotência, resultado durável e segregação por
   locatário; não confiar em preço, disponibilidade, confirmação de pagamento
   ou validação de PIN enviados em texto ou pelo cliente da API.
4. **Admin controla o modo**, com default pausado. Separar desligado,
   simulação, homologação e produção. Checar a pausa antes de assumir o
   próximo trabalho e imediatamente antes de qualquer efeito, inclusive
   mensagens/despacho. Uma pausa não reverte o que já aconteceu: mostrar
   ações em curso, pendências e última execução.
5. **Auditoria e relatórios:** data UTC (resumo em America/Fortaleza),
   referência, ação, resultado, identidade, regra/versão e motivo, com
   retenção e acesso restritos. Consolidar por dia local: recebidas, aceitas,
   cotações, clientes atendidos, conclusão, pendências, bruto, comissões,
   ocorrências e itens humanos. Separar proposto, executado e confirmado.
   No piloto local só há distribuição de decisões sintéticas por lote, sem
   histórico durável nem relatório comercial agendado.

O servidor pode receber eventos sem a pessoa estar no app, mas ainda são
necessários fila/conector operacional, verificação de atraso, alerta
de falhas, teste de reinício e método de retomada. Polling autenticado por
cursor pode recuperar eventos perdidos, não substituir disponibilidade
garantida nem uma pessoa no local. Aproveitar Render/Supabase existentes;
não provisionar recurso pago automaticamente.

## Primeiro piloto implementado
Endpoint local `POST /api/internal/dot-operator/replay` somente com
`NODE_ENV=test`, `TURIVA_DOT_SHADOW_ENABLED=true` e
`TURIVA_DOT_SHADOW_TOKEN` válido. Não há rota montada em produção.
Rota separada, sem sessão comercial, limite de 32 KiB e até 50 eventos.
Aceita apenas esquema fechado com identificadores fictícios `test_*`, sem
dados pessoais. As evidências são entradas de teste, não provas da operação.
Não há acesso a banco, gateway, e-mail ou WhatsApp neste adaptador. Todas as
saídas são propostas/esperas/encaminhamentos com `effects: 0`. Deduplicação
**dentro do lote**; colisão de ID não gera proposta de ação. Não prometer
deduplicação durável até a fase da fila.

```sh
node --test packages/api/test/dotOperatorShadow.test.js
```

## Um único Dot, duas filas no piloto
A identidade de trabalho é única: `turiva_operador_ia`. O código de
serviço define a fila no banco: `experiencias` (passeios, transfers e
combos) ou `estacionamento`. A fila do estacionamento não usa a fila de
despacho dos transfers. A conciliação financeira continua somente leitura;
nenhum novo Dot, usuário operacional real, saque, repasse ou cobrança é
criado pelo piloto.

O ensaio `scripts/test-dot-operator-queue.sh` sobe um PostgreSQL novo, local
e descartável; aceita somente referências fictícias. O esquema de teste
fica fora das migrações de produção e exige banco e configuração de
fixture. Prova persistência após reinício, pausa por padrão e durante
uma decisão em curso, uma única entrega concorrente, recuperação de tarefa
abandonada, rejeição de confirmação antiga, eventos duplicados, colisão de
referência sem trocar de reserva e escalonamento humano após três tentativas.

O ensaio integrado `DOT_FIXTURE_WITH_HTTP=1 bash scripts/test-dot-operator-queue.sh`
leva seis eventos fictícios da fila PostgreSQL à rota de decisão HTTP
do Express e grava o desfecho na fila. Cobre pedido e pagamento de teste,
proposta de despacho, valor divergente que exige revisão e dois
estacionamentos com resultados de PIN diferentes. A evidência é construída
pelo ensaio, não lida de reservas reais. Não há consumidor residente.
Próximo passo: fonte de eventos e contas segregadas para homologar o
ciclo comercial completo em ambiente próprio. Idempotência provada aqui
para a fila de teste, não para efeitos comerciais.

## Critério para avançar
Em ambiente isolado com dados seed, criar contas de cliente, operador,
motorista, parceiro de estacionamento e administrador de teste. Provar
solicitação → cotação ou aceite → sandbox Pagar.me → despacho/OS →
execução → conclusão/PIN e notificação, separadamente por modalidade;
cobrir cancelamento, combos, ida/volta e permanência/extensão de
estacionamento. Testar duplicação, corridas pela última vaga, eventos
fora de ordem, pagamento divergente, PIN inválido, pausa com ação em curso,
reconexão, integridade do resumo e isolamento entre empresas. Só pedir
aprovação de ativação depois de demonstrar esses resultados. Nenhum dado,
cliente ou pagamento real na homologação.
