# Homologação do Pix privado de transfer

Escopo: uma reserva técnica de transfer, R$ 1,00, conta de teste autorizada,
recebedor da plataforma, sem despacho físico. Não altera o Pix do estacionamento
nem habilita o checkout comercial. O cliente não recebe convite ou QR até a
publicação e abertura de uma janela privada autorizada.

## Repetir sem cobrança

1. `bash scripts/test-transfer-quote-db.sh` em ambiente PostgreSQL disponível
   (a automação do GitHub usa contêiner sem rede).
2. `npm test --workspace=packages/api` com variáveis locais de teste, sem
   credenciais produtivas. `npm run build --workspace=packages/turista`.
3. `e2e/07-transfer-pix-pilot.spec.js`: Chromium, banco PostgreSQL descartável
   (PGlite 0.6.1 indicado por `PGLITE_FIXTURE_DIR`), provedor simulado e
   chamadas externas bloqueadas. O teste inclui conta anônima, conta diferente,
   reserva aceita, visualização sem emissão, QR/copia e cola, recarga da página,
   tentativa única, confirmação e ausência de despacho.

## Antes de publicar um piloto real

- Preparar o pacote sobre o HEAD atual da produção, preservando as outras
  funcionalidades e sem arrastar alterações de estacionamento não revisadas.
  Conferir a sequência de migrações contra o histórico do banco antes de aplicar.
- Publicar com os três controles de acesso/emissão/conferência desligados.
  Confirmar que o checkout comum continua intacto e que a página privada não
  autoriza nem emite Pix para uma conta diferente.
- Abrir só uma reserva técnica de R$ 1,00, com uma conta e janela autorizadas,
  agenda dedicada de teste e recebedor validado contra o Mercado Pago. Ajustar
  configuração no ambiente, nunca enviar chaves, dados pessoais ou códigos em
  registros de deploy. Abrir apenas o piloto; não habilitar aceites comerciais.
- A emissão é ato explícito do comprador autenticado. Se a resposta inicial
  falhar, não gerar outro Pix: consultar o provedor e a tentativa protegida.
  Depois do pagamento voluntário, comparar a consulta oficial com o resultado
  privado e a trava da agenda. A evidência do piloto não é registro financeiro
  comercial e não dispara despacho.
- Fechar novas emissões depois da tentativa. Manter a conferência privada apenas
  enquanto o pagamento estiver pendente. Não soltar vaga pendente/inconclusiva
  na mão; revisar a situação com o provedor. A reversão operacional começa por
  desligar emissão, sem apagar o identificador ou a evidência do recebimento.

## Depois do Pix

O ensaio `fleet-post-payment-lifecycle.sql` usa uma nova cotação fictícia
em um banco descartável; não despacha a reserva de R$ 1 do piloto. Esse
ensaio verifica que a confirmação do gateway corresponde à tentativa
correta, uma única atribuição sai para o operador certo, o PIN só aparece
para o comprador depois de iniciar e o encerramento grava reserva, ordem
e registro de auditoria juntos. Alterar o status diretamente não pula o
PIN. A aprovação deste ensaio não ativa despacho comercial nem representa
uma viagem de verdade.
