# Ensaio local das telas de embarque do Turiva

Este ensaio em loopback usa uma única corrida fictícia, paga e despachada. As identidades são fixas e o estado existe somente na memória do processo. Não instale essas rotas na aplicação comercial.

- Cliente: gera um QR real de dois minutos e vê o código alternativo.
- Motorista: pode escanear pela câmera, importar uma imagem do QR para o ensaio ou digitar o código. O embarque marca **Em andamento**. A chegada exige botão separado.
- O teste do navegador usa viewport de iPhone em Chromium. A leitura automatizada importa uma captura do QR do cliente e também injeta um vídeo simulado para testar o botão de câmera. Isso não valida a câmera física nem o Safari em um iPhone.

Para reproduzir em ambiente descartável:

```sh
npm install --prefix /tmp/turiva-qr-deps qrcode@1.5.4 jsqr@1.4.0 playwright@1.56.1
node /tmp/turiva-qr-deps/node_modules/playwright/cli.js install chromium --only-shell
TURIVA_REHEARSAL_DEPS=/tmp/turiva-qr-deps node --test scripts/turiva-pickup-ui-rehearsal.test.mjs
```

Faltam instalar as telas na aplicação, confirmar a câmera em dispositivo real, integrar sessão de motorista verificada e persistir estado/consumo do código transacionalmente. Nada neste ensaio envia mensagens, cria reservas reais ou cobra.
