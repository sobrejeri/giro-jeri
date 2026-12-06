import test from 'node:test'
import assert from 'node:assert/strict'
import { confirmPrivateParkingPix } from '../src/services/parking/pilotPixConfirmation.js'

const base = '40000000-0000-4000-8000-00000000000'
const config = { enabled: true, reservationId: base+'1', lotId: base+'2', buyerId: base+'3', operatorId: base+'4', collectorId: '123456' }
const token = 'APP_USR-fixture'
const receipt = {
  reservation_id: config.reservationId, collector_id: '123456', amount_cents: 100, currency: 'BRL', payment_id: '1234',
}
const payment = {
  id: 1234, collector_id: 123456, external_reference: 'turiva-parking-pilot-v1:' + config.reservationId,
  transaction_amount: 1, currency_id: 'BRL', live_mode: true, payment_method_id: 'pix',
  transaction_amount_refunded: 0, refunds: [], status: 'approved', status_detail: 'accredited',
}

function fixture({ official = payment, slot = receipt, http = 200 } = {}) {
  const calls = []
  const confirmed = new Set()
  const db = { from: table => {
    assert.equal(table, 'parking_private_pix_pilot')
    const filters = {}
    const q = {
      select: () => q,
      eq: (field, expected) => { filters[field] = expected; return q },
      maybeSingle: async () => {
        assert.deepEqual(filters, { slot: 'r1-v1', reservation_id: config.reservationId })
        return { data: slot }
      },
    }
    return q
  }, rpc: async (name, args) => {
    assert.equal(name, 'parking_confirm_private_pix')
    assert.deepEqual(args, { p_reservation_id: config.reservationId, p_buyer_id: config.buyerId,
      p_lot_id: config.lotId, p_operator_id: config.operatorId, p_collector_id: '123456', p_payment_id: '1234' })
    if (confirmed.has(args.p_reservation_id)) return { data: 'already_confirmed' }
    confirmed.add(args.p_reservation_id)
    return { data: 'confirmed' }
  } }
  const verify = (extra = {}) => confirmPrivateParkingPix({
    db, config, token, buyer: { id: config.buyerId, user_type: 'tourist', is_active: true },
    fetchFn: async (url, options) => {
      calls.push(url)
      assert.equal(url, 'https://api.mercadopago.com/v1/payments/1234')
      assert.equal(options.method, 'GET')
      assert.equal(options.headers.Authorization, 'Bearer '+token)
      return Response.json(official, { status: http })
    }, ...extra,
  })
  return { verify, confirmed, calls }
}

test('só confirma a reserva do recibo oficial e a repetição não confirma outra', async () => {
  const f = fixture()
  assert.deepEqual(await f.verify(), { state: 'confirmed' })
  assert.deepEqual(await f.verify(), { state: 'confirmed' })
  assert.deepEqual([...f.confirmed], [config.reservationId])
  assert.equal(f.calls.length, 2)
})

test('não consulta recibos de outra pessoa e não usa corpo fornecido pelo cliente', async () => {
  const f = fixture()
  assert.deepEqual(await f.verify({ buyer: { id: config.operatorId }, payment }), { state: 'unavailable' })
  assert.deepEqual(await f.verify({ config: { ...config, enabled: false }, payment }), { state: 'unavailable' })
  assert.deepEqual(f.calls, [])
  assert.equal(f.confirmed.size, 0)
})

test('pendência, falta de registro, divergência ou falha de consulta não confirmam', async () => {
  for (const [options, state] of [
    [{ slot: null }, 'not_issued'],
    [{ official: { ...payment, status: 'pending', status_detail: 'pending_waiting_transfer' } }, 'awaiting_payment'],
    [{ http: 503 }, 'manual_review'],
    [{ slot: { ...receipt, payment_id: null } }, 'manual_review'],
    [{ official: { ...payment, collector_id: 123457 } }, 'manual_review'],
    [{ official: { ...payment, external_reference: 'another-reservation' } }, 'manual_review'],
    [{ official: { ...payment, transaction_amount: 2 } }, 'manual_review'],
  ]) {
    const f = fixture(options)
    assert.deepEqual(await f.verify(), { state })
    assert.equal(f.confirmed.size, 0)
  }
})
