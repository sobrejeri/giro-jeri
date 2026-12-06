# Verificação de pagamento do estacionamento
Esta etapa é para homologação, com conta, banco, unidades, clientes e
credenciais de teste. Jamais apontar para o projeto de produção nem usar
dados reais. Não automatiza estorno e não muda o gateway de nenhuma modalidade.

| Meio | Gateway usado hoje pelo estacionamento | Validação oficial a fazer |
|---|---|---|
| Crédito à vista e parcelado | Pagar.me | Chave secreta de teste (sk_test_) no servidor isolado e chave pública de teste no frontend; confirmar aprovação e recusa com dados oficiais de teste |
| Pix | Mercado Pago | Aplicação, credenciais e compradores de teste compatíveis com o fluxo atual; confirmar consulta do Pix e recebimento do webhook sem dinheiro real |

## Roteiro de homologação
1. Usar duas unidades e usuários fictícios; o caixa/usuário de uma unidade não
   pode consultar ou aceitar reserva da outra. Não permitir repasse no teste.
2. Configurar webhook em **URL de homologação**, nunca o URL de produção.
   Guardar credenciais apenas no ambiente seguro do servidor.
3. Após cotar e aceitar, emitir cobrança de teste; comprovar que o valor e o
   identificador batem com a tentativa e que a reserva é confirmada uma vez.
4. Simular pagamento verificado cuja vaga já não pode ser confirmada. A tentativa
   deve permanecer aprovada, a reserva não deve aparecer como confirmada e a
   tela deve pedir revisão humana sem novo QR nem nova cobrança.
5. Reentregar o webhook e consultar novamente, verificar que não foi criado
   outro pagamento nem aviso de confirmação. Em teste separado, divergências
   de moeda, valor ou referência não devem confirmar a reserva.
6. Registrar os IDs de teste e resultados sem chaves, dados de cartão ou
   dados pessoais. Não liberar produção antes do aceite do responsável.

A PR desta etapa valida em CI as respostas simuladas e a separação entre o
recebimento e a confirmação. Não serve como homologação do adquirente.

[Chaves Pagar.me](https://docs.pagar.me/reference/autentica%C3%A7%C3%A3o-2) ·
[Testes Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs)

## Concorrência da cobrança inicial

Após a migração 145, antes de criar cartão ou Pix, a API reserva uma tentativa exclusiva no banco para o comprador e a reserva. Se o comprador tocar duas vezes ou trocar de método enquanto a primeira solicitação estiver em andamento, a segunda não chega ao gateway. Quando o Pix já tem um QR válido, a API devolve o mesmo código. A função de reserva da tentativa é executável somente pelo backend. A trava vale para a cobrança inicial, não para extensões.

Se a conexão cair após iniciar a cobrança, se o QR expirar sem confirmação oficial ou se o gateway retornar estado indefinido, o sistema não libera uma nova tentativa automaticamente. Conferir o gateway antes de marcar falha definitiva. Não cancelar, estornar ou mover dinheiro automaticamente. Homologar os estados intermediários e o procedimento de conciliação com os provedores oficiais antes de publicar.

## Piloto assistido com Pix real (Unidade B)

Este piloto é separado do sandbox e não abre atendimento comercial. É de uma
diária de carro, **R$ 1,00 no total**, para um comprador e um operador de teste
específicos. A Unidade B continua inativa, com capacidade pública zero e fora
do catálogo. Não envolve cartão, split, notificações a terceiros, estorno nem
repasse. O responsável pelo Turiva paga pessoalmente. A automação não paga.

### Antes de pedir o pagamento

- Obter do responsável o ID numérico da conta Mercado Pago que deve receber.
  Verificar com a credencial já configurada no ambiente seguro que a conta
  corresponde ao ID e tem Pix ativo. Não registrar tokens no roteiro nem no
  chat. Uma consulta de recebedor bem-sucedida **não** libera o checkout.
- Verificar que a prévia privada devolve exatamente 100 centavos em BRL, que
  apenas as contas aprovadas a veem e que o fluxo público não aceita a cobrança
  piloto. Não adicionar a unidade ao catálogo para contornar um bloqueio.
- Antes de habilitar a emissão, provar que só se cria uma cobrança para a
  reserva autorizada, com chave de idempotência atribuída pelo servidor. Uma
  resposta incerta não autoriza a emissão de outro Pix. Pagamentos e reservas
  piloto ficam fora das filas e relatórios comerciais.
- Não enviar QR até os requisitos anteriores passarem. A prévia e a checagem do
  recebedor atuais são somente leitura e retornam `checkout_ready: false`.

### Depois que o responsável pagar

Consultar o registro oficial no Mercado Pago e conciliar ID do pagamento,
recebedor, referência da reserva, aprovação, moeda e valor. Conferir que somente
a reserva privada correspondente foi confirmada e que uma nova consulta não
duplicou a confirmação. Se houver diferença ou dúvida, parar e encaminhar para
revisão, sem novo QR. Ao terminar, desabilitar o piloto. Não ampliar permissões
nem habilitar vendas sem autorização separada.

### Acesso preparado no código, ainda desligado

A API restringe a emissão e a conferência à conta compradora e ao identificador
da reserva definidos no servidor. Exige as chaves de habilitação do piloto e o serviço Render oficial. Para emitir,
requer autorização de até 24 horas e uma janela suficiente para cobrir o QR.
Fechar só a emissão mantém disponível a consulta da cobrança já existente. Não
aceita preço, identificação do pagador ou recibo fornecido pelo cliente. O
aviso do Pix do piloto tem rota dedicada que somente o recebe; o pagamento
é conferido ao consultar diretamente o Mercado Pago. Não altere o webhook
comercial da aplicação no painel do provedor.

Antes de qualquer implantação, conferir o CI, preparar somente a reserva
privada com prazo suficiente para pagar e um perfil de teste com dados
autorizados no cadastro, e confirmar que as migrações estão disponíveis.
Revisar a versão que será publicada para não ativar operação comercial nem
aplicar mudanças alheias ao piloto. Manter as chaves de habilitação desligadas
até essa revisão e desligá-las depois da conciliação.
