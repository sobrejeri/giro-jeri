# Turiva: 20 verificações para o compartilhado sem lotação

Escopo inicial conservador: passeio compartilhado terrestre e avulso, com operação de frota fora do Turiva. O piloto antigo de lotação continua desligado. Esta preparação não autoriza produção comercial.

## Concluídas neste pacote de homologação

1. Confirmar os modais compartilhados ativos em consulta agregada: dois terrestres.
2. Unificar o campo de quantidade e os incrementos nas telas do comprador.
3. Habilitar digitação direta no detalhe, apenas em compartilhado.
4. Habilitar digitação direta na listagem e na ficha móvel.
5. Habilitar digitação direta na tela desktop.
6. Habilitar digitação direta nos editores de carrinho.
7. Reutilizar o mesmo campo no resumo do checkout.
8. Compilar as telas alteradas e manter os ramos de privativo e transfer.
9. Criar a política de marcação de saída única, com padrão desligado.
10. Testar data, região e horário exatos, além de vigência do catálogo e preço positivo.
11. Impedir a marcação automática de aéreo, restrições de veículos, grupos combinados e modalidades fora do escopo.
12. Testar elegibilidade do operador por município e preferência pelo modal terrestre, sem contar assentos.
13. Preparar marcador imutável só do servidor e sem alteração retroativa.
14. Testar 1, 100 e 201 passageiros com pagamento sintético e sem alterar a lotação.
15. Testar que atualização repetida e cancelamento não liberam lugares nunca debitados.
16. Testar comportamento legado de compartilhado anterior, privativo e transfer.

## Integração posterior à preparação

17. Solicitação avulsa, fila, aceite e destinatários conectados no código de homologação. A chave vem desligada. O recorte temporário usa saída e operador exatos e persiste na reserva; o navegador não pode marcar nem trocar o operador. Quando o recorte está aberto mas não pôde ser confirmado, não há gravação no fluxo novo. Carrinhos e combos mantêm o caminho anterior neste piloto.
18. PC e celular: os quatro ensaios passaram com navegador, servidor Express e PostgreSQL descartável juntos. Resumo e carrinho registraram 201 passageiros sem veículo; a solicitação avulsa apareceu somente para o operador do recorte e foi aceita pela interface. O carrinho manteve o fluxo anterior. Autenticação de teste, gateway ausente, avisos interceptados. Nenhuma cobrança, mensagem real ou despacho.
19. Pausa confirmada no modo sombra e no ensaio HTTP integrado. Um único aceite venceu, outro operador recebeu 403 e outra tentativa não duplicou. Após a pausa, uma nova solicitação não recebeu a marcação, e a reserva antiga conservou sua regra. Pagamento e cancelamento sintéticos não mexeram na lotação. Não reativar o piloto anterior.
20. Aguardando autorização específica para qualquer publicação. A branch oficial ainda está em `36e8d15f` (também é a referência de retorno desta entrega). Produção conferida em leitura: pilotos antigos desligados e a migração 167 ausente. Se autorizado, preparar pacote fechado, manter a nova automação desligada e verificar versão em site e API; não ativar o recorte comercial na mesma ação. Preservar dados e não restaurar capacidade retroativamente em pedidos já diferenciados.

Não usar essa migração no banco ativo como parte dos testes. O teste SQL usa uma base local descartável, o gatilho legado do repositório e dados sintéticos. Os testes da política no servidor não comprovam integração do roteamento com os avisos.


## Operar uma única saída de ensaio

Sem habilitar produção. Aplicar a migração somente na base descartável do ensaio.
O servidor requer `SHARED_TOUR_AGENDA_ENABLED=true` e um `SHARED_TOUR_AGENDA_SCOPE`
com `operatorId`, `opensAt` e `expiresAt` em UTC e `departure` com
`tourId`, `regionId`, `date` e `time`. Janela máxima de 30 minutos. Sem
configuração válida, não há marcação nova. Não configurar chaves de gateway
ou de mensageria. O pagamento não é parte do ensaio; usar somente estado
sintético para validar a transição. Fechar o recorte desabilita marcação
nova, sem apagar o vínculo dos pedidos existentes nem reabrir a lotação.
