import assert from 'node:assert/strict'
import test from 'node:test'
import QRCode from 'qrcode'
import { encodePrivatePixQr } from '../src/services/parking/pilotPixQr.js'

test('o QR exibido é a codificação local do mesmo Pix Copia e Cola', async () => {
  const fixture = '000201-TURIVA-FIXTURE-SEM-VALOR-TESTE'
  const expected = await QRCode.toBuffer(fixture, {
    type: 'png', errorCorrectionLevel: 'M', margin: 4, width: 420,
  })
  const rendered = Buffer.from(await encodePrivatePixQr(fixture), 'base64')
  assert.deepEqual(rendered, expected)
  assert.equal(rendered.subarray(1, 4).toString(), 'PNG')
  assert.equal(await encodePrivatePixQr(null), null)
  assert.equal(await encodePrivatePixQr('x'.repeat(1025)), null)
})
