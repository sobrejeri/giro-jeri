# Turiva: corridas do motorista sem conta permanente

Protótipo de homologação, sem rota publicada, sem envio de WhatsApp e sem consulta a registros reais.

1. O operador identifica o motorista e vincula o telefone ao despacho. O motorista digita o número no Turiva e confirma a posse com um código enviado ao WhatsApp. Antes da confirmação, a resposta não revela se o número ou alguma corrida existe.
2. Após confirmação, o servidor resolve o vínculo ativo do número, cria uma sessão curta e lista somente transfers privativos pagos, em andamento, atribuídos àquele motorista e ainda aguardando o PIN. Mudança de telefone ou atribuição invalida o acesso anterior. Número compartilhado ou vínculo ambíguo exige conferência humana.
3. O motorista toca na corrida, confirma que é a correta e digita os quatro dígitos fornecidos pelo cliente no fim da viagem. Esse PIN é diferente do código de confirmação do WhatsApp. Se inválido, a corrida permanece pendente; se aprovado, só a corrida selecionada sai da lista. Não colocar PIN em mensagem, URL, lista ou log.

O primeiro ensaio usa somente dados fictícios. O filtro não cria sessões a partir de parâmetros enviados pelo navegador e não substitui a verificação real do número. Para integrar, faltam: envio do código via WhatsApp Business com controles de tentativas e reenvio; vínculo de despacho confirmado pelo operador; rota de listagem autenticada; finalização transacional reservada ao motorista atribuído e com PIN obrigatório, validada no banco; tela móvel e testes integrados. O endpoint do operador atual não deve ser disponibilizado ao motorista. Manter o fluxo manual disponível.
