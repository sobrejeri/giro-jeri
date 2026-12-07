# Turiva: 20 verificações em paralelo após a publicação

Versão pública verificada: `ea0c43ea4b46585d2286b9827f190d65a192f122`. Não autoriza operação comercial.

| # | Frente | Resultado |
|---|---|---|
| 1 | Site PC | Formulário público do Litoral Leste Tradicional aceitou 201 pessoas e mostrou R$ 16.080, sem enviar solicitação. |
| 2 | Validação do campo | PC público rejeitou zero e manteve o controle de privativo anterior. |
| 3 | Site celular | Compilação publicada inclui o campo de digitação. O fluxo mobile passou no navegador isolado anterior; não afirme teste mobile ao vivo nesta revisão. |
| 4 | Carrinho/checkout | Funções e código publicados preservam a quantidade e não exigem veículo no compartilhado; privativo mantém a regra. Testes isolados. |
| 5 | GitHub Pages | Builds, sitemap, artefato e publicação executados com sucesso no run 47738004425. |
| 6 | Render | Deploy ativo corresponde ao mesmo commit; autodeploy desativado. |
| 7 | Site, Operador e Admin | HTML e arquivos JavaScript devolveram 200; sitemap também. |
| 8 | API | Saúde e catálogo 200; fila sem autenticação respondeu 401. |
| 9 | Migração | Marcador novo tem padrão falso e restrições válidas. |
| 10 | Imutabilidade | Marcador, operador designado e horário da saída protegidos; reservas legadas sem alteração retroativa. |
| 11 | Reservas | Zero no recorte novo e zero pagamentos vinculados a ele. |
| 12 | Contadores | Nenhuma capacidade fora dos limites. O hold histórico de QA está expirado, com reserva cancelada e passeio inativo. |
| 13 | Controle desligado | O novo recorte é desligado por padrão. Pausar o recorte não fecha o checkout normal. |
| 14 | Operador | Aceite confere operador escolhido, município, modal terrestre e conta ativa. |
| 15 | Comprador do piloto | A versão pública ainda não restringe o recorte a um comprador. Correção preparada e testada na branch de homologação. |
| 16 | Despacho do piloto | Revisão de código e banco confirmou a necessidade de trava adicional. Correção preparada e testada na branch de homologação. Nenhum despacho foi executado em produção. |
| 17 | Retorno | Parelha anterior `36e8d15f`: Render `dep-dcauvme7bikc73dsio30`, Pages `47716383870`; conferir retenção dos artefatos no momento do retorno. |
| 18 | Compatibilidade de banco | Reversão de código preserva migração aditiva e trilha; se houver pedidos marcados, preferir pausa e correção sem reclassificação retroativa. |
| 19 | Contingência | Se houver marcação ou efeito inesperado, parar a ampliação, guardar apenas as evidências necessárias e avisar supervisão. Não reenviar, cobrar ou cancelar automaticamente. |
| 20 | Cobertura operacional | Confirmada checagem diária somente leitura. Sem worker/cron específico do operador; não anunciar cobertura 24/7. |

## Proteções adicionais em homologação

- Uma saída, um operador e um comprador explicitamente indicados por configuração do servidor.
- As contas fora do recorte continuam no caminho anterior. Se pausado, o teste da conta e saída selecionadas para sem cair no checkout comercial. No recorte privado, notificações de criação e aceite são suprimidas; checkout, ordem de serviço e despacho real ficam indisponíveis.
- A migração 168 impede gravar ou transferir um pagamento ou uma atribuição para uma reserva privada, inclusive por outra origem da API; esse bloqueio não vale para reservas normais. A pausa no banco fica desligada por padrão para novas marcações e é revalidada também na gravação. Não publicar nem aplicar na base ativa sem autorização.
- Antes de operação comercial: validar a proteção publicada em piloto privado com conta e saída escolhidas; o piloto não reutiliza Pix ou cartão reais. Depois separar a política comercial, exigir prova de confirmação do gateway antes de despacho, e homologar execução, pausa, trilha de auditoria e escalonamento. Não usar a chave do piloto como autorização de atendimento real.
