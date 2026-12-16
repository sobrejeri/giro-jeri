import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'somente-testes'
const { referenciaExterna } = await import('../src/routes/fechamentoWhatsapp.js')
const { notifyClientRideStarted, notifyDriverRideStarted } = await import('../src/services/whatsapp.js')

test('normaliza referência de crédito sem confundir Pix com cartão', () => {
  const pix = 'E' + '1'.repeat(31)
  assert.equal(referenciaExterna('pix_externo', ' ' + pix.toLowerCase() + ' '), pix)
  assert.equal(referenciaExterna('cartao_externo_1x', 'NSU: 012345'), 'NSU:012345')
  assert.equal(referenciaExterna('cartao_externo_1x', '012345'), 'NSU:012345')
  assert.equal(referenciaExterna('pix_externo', '012345'), null)
  assert.equal(referenciaExterna('cartao_externo_1x', pix), null)
  assert.equal(referenciaExterna('pix_externo', 'comprovante anexado'), null)
  assert.equal(referenciaExterna('boleto', '012345'), null)
})

test('reserva com sinal já baixado permanece inelegível no checkout existente e agrupado', () => {
  const js = readFileSync(new URL('../src/routes/payments.js', import.meta.url), 'utf8')
  assert.match(js, /const PODE_PAGAR = \['awaiting_payment', 'payment_failed'\]/)
  assert.match(js, /const payable = all\.filter\(\(b\) => PODE_PAGAR\.includes\(b.status_commercial\)\)/)
  assert.match(js, /if \(!PODE_PAGAR\.includes\(existing.status_commercial\)\) \{/)
})

test('embarque confirmado avisa cliente e motorista, sem dizer que ainda vão buscar', async t => {
  const variaveis = ['ZAPI_INSTANCE_ID','ZAPI_INSTANCE_TOKEN','ZAPI_CLIENT_TOKEN']
  const antes = variaveis.map(k => process.env[k])
  variaveis.forEach(k => { process.env[k] = 'fixture' })
  t.after(() => variaveis.forEach((k,i) => antes[i] === undefined ? delete process.env[k] : (process.env[k] = antes[i])))
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, opt) => {
    assert.match(url, /\/send-text$/)
    requests.push(JSON.parse(opt.body))
    return { ok: true }
  })
  const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => ({
    data: { phone: '5588999990001', driver_phone: '5588999990002', full_name: 'Cliente Teste' },
  }) }) }) }) }
  const booking = { id: '98760000-0000-4000-8000-000000000001', user_id: 'cliente', service_type: 'transfer',
    booking_code: 'TESTE-EMBARQUE', origin_text: 'Origem fictícia', pickup_latitude: -2.8, pickup_longitude: -40.4 }
  await notifyClientRideStarted(db, booking)
  await notifyDriverRideStarted(db, booking, { embarqueConfirmado: true })
  assert.deepEqual(requests.map(r => r.phone), ['5588999990001','5588999990002'])
  for (const { message } of requests) {
    assert.match(message, /embarque confirmado/i)
    assert.match(message, /TESTE-EMBARQUE/)
    assert.doesNotMatch(message, /a caminho|siga para/i)
  }
})
