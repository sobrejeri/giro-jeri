# Publicação do piloto Pix privado de R$ 1,00

Esta versão reúne somente a API já publicada no Render, os três arquivos do Admin já publicados no Pages e a exceção do Pix privado. Não incorpora o PR #126 inteiro, não altera gateways ou o checkout padrão, e desativa analytics na tela que coleta o CPF do teste.

- Publicar primeiro com `TURIVA_SINAL_REAL_MODO` não configurado. A API deve recusar os acessos do piloto e as rotas existentes devem responder normalmente. O frontend não tem link público para o piloto.
- Antes de armar: migrar 175, 177, 184 e 185 na ordem, com 180 já presente; criar uma reserva fictícia de transfer e seus recursos de agenda exclusivos. Preservar contas, preços e histórico existentes. Não reutilizar rota de cobrança legada.
- A configuração só deve ser armada para a reserva, o Admin e o titular confirmados; usar a credencial de Mercado Pago já configurada e verificar titularidade por GET de uma cobrança real anterior. Não copiar chaves para o chat.
- Nunca repetir emissão após timeout ou falha ao mapear resposta. Conferir a tentativa e a referência no provedor. Se a janela terminar com Pix inconclusivo, não despachar nem liberar a vaga sem conciliar. Não gerar estorno automático.
- Volta segura: desarmar as variáveis antes de substituir código, arquivar evidências em uma tabela isolada, voltar API e Pages aos respectivos commits anteriores. Não remover tabelas se já houver histórico do piloto. Não apagar ou reescrever linhas do checkout atual.

A emissão só arma para ID incluído também em `TURIVA_HOMOLOGATION_BOOKING_IDS`, preservando os bloqueios do checkout legado. Usar recursos de frota fictícios e exclusivos. A tentativa privada bloqueia alterações automáticas de sua vaga até revisão; não colocar um motorista ou veículo operacional no piloto.
