import assert from 'node:assert/strict'
import test from 'node:test'
import { issuePrivateParkingPix } from '../src/services/parking/pilotPixIssuance.js'

const base = '40000000-0000-4000-8000-00000000000'
const config = { enabled: true, reservationId: base+'1', lotId: base+'2', buyerId: base+'3', operatorId: base+'4', collectorId: '123456', authorizationEnds: Date.parse('2027-01-01T13:00:00Z') }
const now = () => Date.parse('2027-01-01T12:00:00.000Z')
const token = 'APP_USR-private-fixture'
const qr = '000201fixture-not-payable'
const ref = 'turiva-parking-pilot-v1:' + config.reservationId
const chargeKey = '60000000-0000-4000-8000-000000000005'

function rig({ create, patch = {}, save = true } = {}) {
  let key
  const calls = []
  const rpc = []
  const db = { rpc: async (name, params) => {
    rpc.push({ name, params })
    if (name === 'parking_claim_private_pix') {
      if (key) return { data: { result: 'already_claimed' } }
      key = chargeKey
      return { data: { result: 'claimed', idempotency_key: key, expires_at: '2027-01-01T12:35:00.000Z' } }
    }
    assert.equal(name, 'parking_record_private_pix')
    return { data: save }
  } }
  const fetchFn = async (url, request) => {
    assert.equal(new URL(url).origin, 'https://api.mercadopago.com')
    assert.equal(request.headers.Authorization || request.headers.authorization, 'Bearer '+token)
    assert.equal(request.redirect, 'error')
    calls.push({ url, request })
    if (url.endsWith('/users/me')) return Response.json({ id: 123456, site_id: 'MLB' })
    if (url.endsWith('/payment_methods')) return Response.json([{ id: 'pix', status: 'active' }])
    if (url.endsWith('/v1/payments') && request.method === 'POST') {
      return create ? create() : Response.json({ id: 111, external_reference: ref }, { status: 201 })
    }
    assert.equal(url, 'https://api.mercadopago.com/v1/payments/111')
    return Response.json({
      id: 111, external_reference: ref, collector_id: 123456, live_mode: true, payment_method_id: 'pix',
      currency_id: 'BRL', transaction_amount: 1, transaction_amount_refunded: 0, refunds: [],
      status: 'pending', status_detail: 'pending_waiting_transfer',
      date_of_expiration: '2027-01-01T12:35:00.000Z',
      point_of_interaction: { transaction_data: { qr_code: qr } }, ...patch,
    })
  }
  const issue = (override = {}) => issuePrivateParkingPix({
    db, config, token, fetchFn, now, buyer: { id: config.buyerId, user_type: 'tourist', is_active: true },
    payer: { userId: config.buyerId, email: 'buyer@example.invalid', document: '12345678901' }, ...override,
  })
  return { issue, calls, rpc, posts: () => calls.filter(c => c.request.method === 'POST') }
}

test('piloto desligado ou ator fora do teste não consulta nem cobra', async () => {
  const f = rig()
  for (const override of [{ config: { ...config, enabled: false } }, { buyer: { id: config.operatorId } },
    { payer: { userId: config.operatorId } }, { config: { ...config, collectorId: 'bad' } },
    { token: 'TEST-do-not-send' }]) {
    assert.deepEqual(await f.issue(override), { state: 'unavailable' })
  }
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.rpc, [])
})

test('duas chamadas só emitem um Pix de R$1, usam a conta da plataforma e registram apenas o ID', async () => {
  const f = rig()
  const [issued, retry] = await Promise.all([f.issue(), f.issue()])
  assert.deepEqual(issued, { state: 'awaiting_payment', pixCode: qr, expiresAt: '2027-01-01T12:35:00.000Z' })
  assert.deepEqual(retry, { state: 'manual_review' })
  assert.equal(f.posts().length, 1)
  const [{ request }] = f.posts()
  assert.equal(request.headers['X-Idempotency-Key'], chargeKey)
  const body = JSON.parse(request.body)
  assert.equal(body.transaction_amount, 1)
  assert.equal(body.external_reference, ref)
  assert.equal(body.payment_method_id, 'pix')
  assert.equal(body.application_fee, undefined)
  assert.equal(body.split, undefined)
  assert.equal(body.notification_url, 'https://giro-jeri-api.onrender.com/api/parking/pilot/pix-notifications')
  assert.deepEqual(f.rpc.find(a => a.name === 'parking_record_private_pix')?.params, {
    p_reservation_id: config.reservationId, p_idempotency_key: chargeKey, p_payment_id: '111',
  })
})

test('resposta perdida nunca emite outro Pix; divergências não retornam QR', async () => {
  const lost = rig({ create: () => { throw new TypeError('lost response') } })
  assert.deepEqual(await lost.issue(), { state: 'manual_review' })
  assert.deepEqual(await lost.issue(), { state: 'manual_review' })
  assert.equal(lost.posts().length, 1)
  for (const f of [
    rig({ patch: { collector_id: 456789 } }), rig({ patch: { transaction_amount: 2 } }),
    rig({ patch: { date_of_expiration: '2027-01-01T11:30:00.000Z' } }), rig({ save: false }),
  ]) assert.deepEqual(await f.issue(), { state: 'manual_review' })
})
