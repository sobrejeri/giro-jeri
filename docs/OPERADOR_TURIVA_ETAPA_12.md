# Etapa 12 · integração de observação do operador Turiva

## Entrega inicial
A API de observação agrega as filas de passeios, transfers e estacionamento para os próximos 14 dias, no fuso de Fortaleza. O retorno separa aguardo de aceite, aguardo de pagamento e itens de revisão de despacho ou chegada. A fila de despacho é uma leitura de estados locais, **não** uma prova de pagamento nem autorização para despachar. As reservas marcadas nos pilotos de homologação ficam de fora; números remanescentes ainda podem conter testes antigos não marcados. Combos aparecem na modalidade dos componentes, sem deduplicar por pedido.

A leitura é do servidor, sem clicar no painel. O banco devolve apenas contagens e a hora da fotografia. Não sai nome, telefone, PIN, identificador da reserva, cobrança ou valor financeiro. Não há webhook, aceite, despacho, envio de mensagem ou escrita no banco. Um contador de passeio compartilhado não consulta capacidade, veículo ou motorista.

## Identidade e pausa
- Identidade técnica exclusiva `turiva-operator-ia-observer`, sem conta de painel, usuário operador, senha de admin ou acesso direto ao Supabase.
- Rota: `GET /api/operator-observer/v1/queue-summary`. Rejeita outros métodos e filtros. Respostas privadas, sem cache, com limite local de frequência.
- Antes de qualquer prova no Render, ambas as travas precisam permanecer fechadas por padrão. A configuração de API tem `TURIVA_OPERATOR_OBSERVER_ENABLED`; o banco tem `turiva_operator_observer_enabled`, ausente equivale a pausado. A migração 170 não cria uma regra ativa.
- Quando houver autorização para a verificação privada, gerar em ambiente de segredo um bearer no formato `turiva_obs_` mais 32 bytes aleatórios em base64url; o servidor guarda somente SHA-256 em `TURIVA_OPERATOR_OBSERVER_SHA256` e um vencimento UTC de até 24h em `TURIVA_OPERATOR_OBSERVER_EXPIRES_AT`. Não colocar token em URL, chat ou logs. A rotação invalida a versão antiga; o banco pode pausar sem reiniciar a API.
- O audit log da consulta registra somente identidade técnica, tipo de consulta e horário; não gera registro financeiro nem captura os valores retornados.

## Homologação e passagem seguinte
1. O teste da API local e PostgreSQL descartável cobre acesso negado a roles comuns, pausa, validade da credencial, exclusão de pilotos, recusa de métodos de escrita e projeção estrita.
2. Prévia de produção em 07/12, 00h40 Fortaleza, somente com consulta agregada: zero itens nas filas cobertas para as três modalidades. Isso não certifica disponibilidade real nem ausência de solicitações fora da janela.
3. Antes de ligar a leitura por API no Render, publicar a mudança com as travas fechadas; num recorte temporário aprovado, comparar uma leitura por API aos agregados do banco, conferir suspensão, expiração e ausência de efeitos externos, e desarmar o recorte. Não repetir cobranças anteriores.
4. O acompanhamento diário agregado existente pode continuar até a homologação da leitura por API. Não duplicar a programação nem prometer baixa latência ou cobertura 24/7; autenticação automática, volume e frequência serão avaliados antes de uma mudança de agenda.
5. Cotações, aceites, mensagens e despachos continuam fora desta fase. Cada capacidade de escrita futura terá permissões próprias, testes e autorização específica.
