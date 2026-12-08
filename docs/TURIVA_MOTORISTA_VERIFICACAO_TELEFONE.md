# Turiva: verificação temporária do motorista

Ensaio de homologação em memória com um entregador fictício, sem acesso ao WhatsApp, sem dados reais e sem publicar endpoint.

- A resposta de solicitação não revela se um número está cadastrado. O código de seis dígitos vai apenas ao número com um único vínculo ativo; tem três minutos de validade e é de uso único. Reenvio invalida o anterior. Há intervalo mínimo de um minuto, até três emissões por quinze minutos e cinco tentativas por código no ensaio.
- O código validado dá uma sessão opaca de dez minutos. A consulta volta a verificar o vínculo do telefone e limita as corridas ao motorista e operador associados. Número alterado ou vínculo ambíguo exige nova conferência. Esse código de acesso é separado do QR exibido pelo passageiro no embarque.
- Para uso real, ainda faltam verificar a conexão comercial existente e aprovar o primeiro envio de teste, persistência compartilhada dos limites e credenciais, autenticação e revogação no backend, e teste em celular. Não enviar senha, token ou código de autenticação no chat. As políticas da Meta para [modelos de mensagem](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/) devem ser verificadas durante a configuração.

O repositório já contém um provedor Z-API e um remetente de OTP para o fluxo de contas. Antes de propor outro provedor, verificar se essa conexão está ativa e adequada para a operação. O ensaio não verifica credenciais nem chama o provedor. Se reutilizar o remetente existente, ajustar o texto do prazo para os três minutos do motorista sem alterar o fluxo de contas e tratar indisponibilidade como falha, não como entrega. Não reaproveitar tokens de conta para o motorista.
