# Turiva Brasil: sinal online e saldo ao prestador

## Operação
- O titular usa a **tela Operador com a conta Admin**, mantendo o acesso existente. Não criar conta ou operador intermediário, não conceder privilégios adicionais. Registrar o Admin que confirmou preço, agenda, prestador e despacho.
- Só emitir checkout para reserva com preço final confirmado, prestador e disponibilidade verificados. Sob cotação, aguardar o aceite do cliente. Em compartilhados, a operação organiza os veículos sem impor lotação de um único carro.
- Configuração inicial proposta: 15% online e 85% presencial, janela comercial de 24 h, tudo parametrizável. Habilitação futura por serviço, desligada inicialmente. Checkout, voucher e ordem de serviço mostram preço total, sinal ao Turiva e exatamente quem recebe cada saldo e quando. Ex.: R$ 450,00 → R$ 67,50 online e R$ 382,50 no embarque.
- Combos discriminam por item/prestador. Estacionamento só entra após acertar recebimento na entrada ou saída. Nada muda no Turivaoficial.
- Cancelamento tardio e não comparecimento vão para revisão humana; compensação por deslocamento só conforme política validada, com custo comprovado. Não gerar retenção, estorno ou transferência a partir do resultado da triagem. A regra comercial não afasta direitos legais.

## Entregue neste rascunho
Cálculo e rateio em centavos, com configuração explícita por plano; triagem de cancelamento. Sem escrever em banco, alterar o status comercial, tocar no gateway ou expor rota. Os serviços podem receber sua própria configuração ao construir o plano; para combo com taxas diferentes combinar as regras antes de habilitar. Nenhuma tarifa de serviço foi publicada.

## Ligação ao fluxo existente
1. Salvar configuração por serviço e congelar um plano imutável no momento em que o cliente aceita a oferta. Não recalcular uma cobrança em curso após edição de preço ou política. Para reservas antigas sem plano, manter a regra atual.
2. A tela Operador confirma o prestador e o horário com o Admin atual. Se não houver confirmação válida, o checkout não abre. O backend lê somente o plano confirmado, nunca valores ou destinatários do navegador.
3. Criar cobrança online apenas do sinal no gateway atual, sem split. Antes de confirmar, reconciliar valor em centavos, moeda, destinatário e vínculo com a tentativa única. Aplicar idempotência do fluxo existente, sem duplicar voucher ou despacho, e sem aprovar o saldo presencial junto.
4. Renderizar a mesma discriminação no checkout, voucher e ordem de serviço; registro do saldo presencial separado, sem lançamento de receita do Turiva. QR de embarque não registra dinheiro. Preservar o histórico de pedidos e pagamentos existentes.
5. Homologar com dados sintéticos: acesso Admin pela tela Operador; aceite/cotação; espera/recusa/pagamento duplicado; dois prestadores num combo; reatribuição do prestador sem reajuste silencioso; cancelamento no prazo, tardio e falha do prestador; compatibilidade com reserva antiga. Validar a política e o tratamento fiscal antes da ativação. Nada é publicado a partir deste rascunho.

## Piloto pontual de R$ 1,00 no Mercado Pago
Autorização limitada a uma reserva fictícia de transfer privativo, vinculada ao titular e ao Admin, sem ativar clientes, split, despacho ou estorno. O preço R$ 6,67 (sinal R$ 1,00, saldo presencial R$ 5,67) existe apenas na reserva de teste; não deve ser publicado como tarifa. A migração 184 e os serviços permanecem rascunho; a migração não emite cobrança. Antes de iniciar, confirmar aplicação e titular da credencial por consulta autenticada de uma cobrança real preexistente, validar agendamento e ativar apenas a reserva privada. O piloto precisa de uma associação única ao pagamento e confirmação separada da entrega do aviso, consulta autenticada e registro do sinal, sem marcar o saldo presencial como recebido. Não deixar falha de comunicação criar uma segunda cobrança.

### Rotas do piloto pontual (rascunho, não habilitadas)
As rotas separadas `/api/payments/sinal-piloto-real/:id` (titular para emissão, titular ou Admin para consulta) e `/api/payments/sinal-piloto-real/notificacao` (assinatura verificada) dependem do banco e escopo do piloto. CPF só no formulário autenticado, nunca no chat. A referência e o prazo são fixados no servidor; o valor não vem do formulário. Testes locais substituem o Mercado Pago por um provedor simulado. Não aplicar a sequência no banco real sem checar rollback, prévia do participante, agenda e ligação da tela privada.
