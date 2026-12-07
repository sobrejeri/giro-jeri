# Turiva · piloto privado de revisão de transfer

O responsável autenticado revisa uma única reserva de transfer privativo já marcada como teste. A análise mostra data, hora, número de passageiros e estado, sem contato, CPF, endereço, PIN ou dados bancários. O banco valida a conta, a reserva e a versão dos dados. A aprovação ou rejeição é uma **recomendação auditada**, não um aceite. Revisão não cobra, notifica, confirma, despacha ou conclui serviços.

- GET /api/private-transfer-review/v1/transfers/:bookingId/review busca o estado e a revisão atual.
- POST no mesmo caminho registra {"decision":"approve" ou "reject","revision":"token retornado pelo GET"}. Resposta 409 indica versão desatualizada ou decisão já registrada. Em caso de resposta incerta, fazer GET para reconciliar sem repetir automaticamente.
- Somente a conta administrativa inscrita na janela e confirmada pela sessão do Supabase pode registrar decisão. O cliente e o operador da reserva não assumem esse papel.
- A janela do banco tem no máximo 30 minutos, vinculada ao escopo da reserva privada. A rota da API está desligada por padrão. O RPC só funciona com a sessão autenticada e dentro dessa janela. A flag do fluxo operacional de transfer é independente.
- A migração 173 não depende das migrações de ensaio. **Não publicar este branch inteiro no ambiente comercial.**

## Execução e encerramento

1. Reservar um transfer privativo de teste sem cobrança e sem clientes reais. Conferir o registro ativo de escopo privado, o estado aguardando aceite, a ausência de pagamentos e a conta revisora.
2. Em ambiente autorizado, instalar apenas a migração 173 e a rota. Verificar que, sem janela de banco e sem habilitar o recurso da API, a revisão continua fechada.
3. Abrir a janela limitada para a conta indicada e conferir o bloqueio de outro login. O revisor humano faz uma aprovação ou rejeição. Conferir uma única decisão e a reserva inalterada.
4. Pausar a janela no banco e verificar o bloqueio; desarmar a flag da API; encerrar a reserva fictícia pelo fluxo apropriado quando autorizado. Não reativar piloto de pagamento ou aceite automático.
5. Registrar o resultado como piloto de **revisão**, não como operação comercial ou aprovação financeira. O relatório comercial ainda depende de fonte confiável dos eventos operacionais e dos pagamentos.

A execução no GitHub usa HTTP e banco descartável com sessões de teste. Não usa JWT real, gateway, contatos ou banco de produção.
