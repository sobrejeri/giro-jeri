# Piloto restrito de WhatsApp para motorista

O adaptador em homologação usa o mesmo provedor já configurado no Turiva, sem alterar o remetente de contas existente. Referências: [status da instância](https://developer.z-api.io/instance/status) e [envio de texto](https://developer.z-api.io/message/send-text). Os testes substituem a rede por respostas fictícias.

- A checagem autenticada de status não envia mensagem. Os valores das credenciais continuam no servidor.
- O disparo de teste exige autorização e um único número exato, ambos configurados fora do corpo de uma requisição. O teste de entrega real deve usar um número controlado pelo titular. A mensagem informa claramente que é teste, vale três minutos e não pede resposta.
- Uma aceitação do provedor não prova entrega. Resposta incerta não gera reenvio automático. O guardião de uma tentativa é local ao processo de ensaio; para um teste remoto é necessário registrar a autorização e o consumo em estado persistente, ou executar manualmente um único processo restrito. Nenhuma rota comercial é criada por este commit.
- Sem revelar credenciais, o próximo passo é checar a conexão na instância já configurada e combinar o destinatário do teste. Depois do envio autorizado, o titular confirma o recebimento no celular sem compartilhar o código no chat.
