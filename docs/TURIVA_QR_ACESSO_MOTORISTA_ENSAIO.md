# Sessão do motorista ligada ao ensaio de embarque

O modo `TURIVA_REHEARSAL_DRIVER_AUTH=1` do servidor de demonstração só aceita conexões locais. Ele usa um número fictício e entrega o código exclusivamente ao processo de teste por IPC. O navegador não recebe código de verificação na resposta HTTP, nem a chave de sessão em JSON; o ensaio usa cookie HttpOnly e SameSite. Não use a configuração de loopback como configuração de produção.

Teste de integração: solicitação, código errado, código correto, tentativa de reaproveitar código ou falsificar sessão, listagem restrita, QR, bloqueio de alteração de origem diferente e chegada separada. O banco PGlite é descartável. Em produção faltam sessão persistente e cookie seguro, uso da Z-API com aprovação específica para o novo envio, e validação física no celular.
