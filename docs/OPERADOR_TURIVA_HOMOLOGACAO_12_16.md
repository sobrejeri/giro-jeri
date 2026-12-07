# TURIVA · homologação das etapas 12 a 16

Este pacote não habilita operação comercial. Não publicar este branch na API comercial. As migrações 170/171 estão propostas para revisão; a 169 de comprovante/dispatch permanece em homologação separada e não pode ser substituída por contagem de status local.

| Etapa | Evidência de homologação | O que ainda impede atuar com clientes |
| --- | --- | --- |
| 12 — integração | API de contagens sem PII; identidade exclusiva sem acesso administrativo; pausa e expiração; GET testado com migração e PostgreSQL descartável. Prévia agregada do banco real sem alteração. A prova Render usa dados sintéticos no serviço isolado. | Conectar a API comercial com permissões restritas, aprovar janela de implantação e confirmar a consulta no banco desse serviço. |
| 13 — segurança | Pausa padrão OFF, registro durável e chave de idempotência do ensaio. Repetição e rollback validados em PostgreSQL isolado. Uma leitura já em trânsito pode terminar sem efeito externo. | Verificar concorrência entre duas conexões e integrar a pausa, a versão do recurso, a auditoria e o claim à mesma transação de cada ação real. |
| 14 — autonomia | Política em modo sombra com identidade, reserva, região, permissões e revisão humana. Sem writer nem mensagens. Compartilhado não exige lotação fixa, assento ou frota para agendar; o operador organiza a logística fora da plataforma. | Vincular identidade de serviço, permissões e dados autoritativos à API de operação; validar revisão humana e trilha de aprovações. |
| 15 — piloto supervisionado | Bateria isolada de passeios, transfers e partes do estacionamento: aceite único, evidência de pagamento, atribuição e PIN. Nenhum pagamento ou cliente real. | Rodar o cenário integrado completo, incluindo estacionamento concorrente, e validar o procedimento de intervenção. |
| 16 — relatórios | Relatório em português por janela diária de Fortaleza. Zero não é falta de dados. Evidência oficial e registros locais aparecem separados, sem dados pessoais. | Conectar a fonte agregada autorizada, validar escopo/fechamento e entrega ao responsável antes de programar relatórios automáticos. |

A primeira janela de produção, se autorizada após esses itens, deve ser supervisionada, com uma modalidade, alcance limitado e critério de pausa. Não liberar lote de ações, mensagens ou pagamentos em conjunto só porque a leitura das filas funciona.
