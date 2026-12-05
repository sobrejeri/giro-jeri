import test from 'node:test'
import assert from 'node:assert/strict'
import { privateParkingPixReference, reconcilePrivateParkingPix } from '../src/services/parking/pilotPixReconciliation.js'

const attempt = Object.freeze({
  reservationId: 'b3267646-f262-4fd0-9046-f4c51488ae39',
  collectorId: '617281091',
  paymentId: '9007199254740993',
  amountCents: 100,
  provider: 'mercadopago',
  currency: 'BRL',
})
const payment = Object.freeze({
  id: attempt.paymentId,
  collector_id: 617281091,
  external_reference: privateParkingPixReference(attempt.reservationId),
  live_mode: true,
  payment_method_id: 'pix',
  currency_id: 'BRL',
  transaction_amount: '1.00',
  transaction_amount_refunded: 0,
  refunds: Object.freeze([]),
  status: 'approved',
  status_detail: 'accredited',
})

test('piloto Pix: só confirma a cobrança acreditada com todos os vínculos; ainda não altera a reserva', () => {
  assert.equal(reconcilePrivateParkingPix({ attempt, payment }), 'verified_paid')
  assert.equal(reconcilePrivateParkingPix({ attempt, payment: { ...payment, transaction_amount: 1 } }), 'verified_paid')
  assert.equal(reconcilePrivateParkingPix({ attempt, payment: { ...payment, status: 'pending', status_detail: 'pending_waiting_transfer' } }), 'awaiting_payment')
})

for (const [key, value] of [
  ['id', Number(attempt.paymentId)],
  ['id', '2234'],
  ['collector_id', 617281092],
  ['external_reference', 'turiva-parking-pilot-v1:outra-reserva'],
  ['live_mode', false],
  ['payment_method_id', 'visa'],
  ['currency_id', 'USD'],
  ['transaction_amount', '1.0001'],
  ['transaction_amount', 0.99],
  ['transaction_amount', 1.01],
  ['transaction_amount_refunded', 0.01],
  ['refunds', [{ id: 1 }]],
  ['refunds', undefined],
  ['status', 'charged_back'],
  ['status_detail', 'partially_refunded'],
]) {
  test('piloto Pix: bloquear dado divergente do provedor (' + key + ': ' + JSON.stringify(value) + ')', () => {
    assert.equal(reconcilePrivateParkingPix({ attempt, payment: { ...payment, [key]: value } }), 'manual_review')
  })
}

for (const [key, value] of [
  ['collectorId', undefined],
  ['paymentId', 9007199254740992],
  ['amountCents', 101],
  ['currency', 'USD'],
  ['provider', 'pagarme'],
  ['reservationId', 'bad-id'],
]) {
  test('piloto Pix: bloquear tentativa local incompleta ou divergente (' + key + ')', () => {
    assert.equal(reconcilePrivateParkingPix({ attempt: { ...attempt, [key]: value }, payment }), 'manual_review')
  })
}

test('piloto Pix: resposta vazia não comprova pagamento', () => {
  assert.equal(reconcilePrivateParkingPix({ attempt, payment: null }), 'manual_review')
})
