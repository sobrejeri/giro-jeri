# Turiva: ensaio do embarque com banco descartável

O teste usa PGlite (PostgreSQL em processo), uma reserva fictícia e as duas telas locais. Não usa o Supabase comercial nem o WhatsApp. Rodar:

```sh
npm install --prefix /tmp/turiva-pg-deps @electric-sql/pglite@0.3.16 qrcode@1.5.4 jsqr@1.4.0
TURIVA_REHEARSAL_DEPS=/tmp/turiva-pg-deps node --test scripts/turiva-pickup-db-rehearsal.test.mjs scripts/turiva-pickup-db-http.test.mjs
```

O servidor confirma a atribuição, pagamento e validade. O consumo do código, a mudança para **Em andamento** e o registro de auditoria acontecem na mesma transação. Se a auditoria falhar, nada é gravado. O papel de navegador não acessa a tabela de códigos nem executa a função. A chegada usa outra ação; ela não conclui a corrida antes do embarque.

O teste envia duas chamadas HTTP simultâneas, com um único sucesso. O banco descartável é uma instância em processo, portanto não comprova concorrência entre conexões independentes do Supabase. O serviço local usa identidades de teste fixas. Antes de publicar faltam verificação real do WhatsApp, autorização do motorista na API, teste de concorrência multi-sessão e teste em um celular físico.

## Verificação com PostgreSQL nativo e sessões independentes

Além das chamadas HTTP em processo, o teste nativo sobe um servidor descartável local. Uma sessão observa a segunda esperando a trava da primeira. Se a primeira confirma, a segunda não reutiliza o QR. Se a primeira desfaz a transação, a segunda pode registrar o único embarque. Em ambos os casos o estado final é Em andamento com um evento. Testado em PostgreSQL 17.12, sem Supabase comercial.

```sh
npm install --prefix /tmp/turiva-native-deps embedded-postgres@17.12.0-beta.19 pg@8.16.3
TURIVA_REHEARSAL_DEPS=/tmp/turiva-native-deps node --test scripts/turiva-pickup-native-race.test.mjs
```
