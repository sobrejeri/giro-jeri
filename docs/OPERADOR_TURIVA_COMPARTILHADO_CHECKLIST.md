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

## Ainda abertas

17. Ligar o marcador nos pontos de entrada autorizados e alinhar a fila, aceite e notificações com a política. A regra existe como código testável separado; não é regra ativa da API. Não usar dados enviados pelo cliente para marcar a reserva.
18. Teste parcial concluído: PC e celular passaram do checkout avulso à aba Novas do operador com API simulada, para 201 passageiros. Nenhuma cobrança, mensagem ou despacho. Ainda validar carrinho no navegador e todas as conexões juntas com servidor e banco isolados.
19. Homologar a pausa e o modo sombra para uma saída, região e operador explicitamente autorizados, com janela curta e revisão humana. Não reativar o piloto anterior.
20. Antes de qualquer publicação, revisar evidências e obter autorização específica. Confirmar a versão de retorno dos serviços e preservar reservas e recibos. Pausa bloqueia novas entradas; não muda retroativamente a regra de reservas já marcadas.

Não usar essa migração no banco ativo como parte dos testes. O teste SQL usa uma base local descartável, o gatilho legado do repositório e dados sintéticos. Os testes da política no servidor não comprovam integração do roteamento com os avisos.
