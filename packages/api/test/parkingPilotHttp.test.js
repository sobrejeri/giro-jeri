import test from 'node:test'
import assert from 'node:assert/strict'
import { isPrivatePixCommercialNotice } from '../src/services/parking/pilotPixAccess.js'
import { parkingLifecycleFixture, sites } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

test('Fluxo HTTP privado: autenticação, Pix único, aviso inerte e confirmação autenticada', async () => {
  let status = { status: 'pending', status_detail: 'pending_waiting_transfer' }
  const f = await parkingLifecycleFixture({ testRate: 1, testVehicle: 'carro',
    privatePilot: true, pilotReceiver: true, privatePixStatus: () => status })
  try {
    const base = '/api/parking/pilot/' + sites.b.id + '/pix'
    const post = (path, actor, body = {}) => f.request(path, { actor, method: 'POST', body })
    assert.equal((await post(base)).status, 401)
    for (const role of ['ownerB', 'outsider', 'staff']) assert.equal((await post(base, role)).status, 404)
    assert.equal((await post(base.replace(sites.b.id, sites.a.id), 'customer')).status, 404)
    assert.equal((await post(base, 'customer', { value: 2 })).status, 400)
    const authorizedUntil = process.env.TURIVA_PILOT_PIX_AUTHORIZED_UNTIL
    try {
      process.env.TURIVA_PILOT_PIX_AUTHORIZED_UNTIL = new Date(Date.now() - 1000).toISOString()
      assert.equal((await post(base, 'customer')).status, 404)
    } finally { process.env.TURIVA_PILOT_PIX_AUTHORIZED_UNTIL = authorizedUntil }
    assert.deepEqual(f.pilotSlots, [])
    assert.deepEqual(f.pixGateway, [])
    const check = () => post(base + '/check', 'customer')
    assert.deepEqual(await (await check()).json(), { state: 'not_issued' })
    const issued = await post(base, 'customer')
    assert.equal(issued.status, 200)
    assert.equal(issued.headers.get('Cache-Control'), 'private, no-store')
    assert.equal((await issued.json()).state, 'awaiting_payment')
    assert.equal((await post(base, 'customer')).status, 409)
    assert.equal(f.pixGateway.length, 1)
    assert.equal(f.pixGateway[0].transaction_amount, 1)
    assert.equal(f.pixGateway[0].notification_url, 'https://giro-jeri-api.onrender.com/api/parking/pilot/pix-notifications')
    const notice = await post('/api/parking/pilot/pix-notifications', undefined, { data: { id: 777 }, status: 'approved' })
    assert.equal(notice.status, 200)
    assert.equal(f.pilotSlots[0].confirmed, undefined)
    assert.deepEqual(await (await check()).json(), { state: 'awaiting_payment' })
    status = { status: 'approved', status_detail: 'accredited', transaction_amount: 2 }
    assert.equal((await check()).status, 409)
    assert.equal(f.pilotSlots[0].confirmed, undefined)
    status = { status: 'approved', status_detail: 'accredited' }
    process.env.TURIVA_PARKING_PRIVATE_PIX_ISSUE = 'false'
    process.env.TURIVA_PILOT_PIX_AUTHORIZED_UNTIL = new Date(Date.now() - 1000).toISOString()
    assert.equal((await post(base, 'customer')).status, 404)
    assert.deepEqual(await (await check()).json(), { state: 'confirmed' })
    assert.deepEqual(await (await check()).json(), { state: 'confirmed' })
    assert.equal(f.pilotSlots[0].confirmed, true)
    assert.equal(f.pilotSlots.length, 1)
    for (const rows of [f.attempts, f.notices, f.stays, f.rejectedNetwork]) assert.deepEqual(rows, [])
  } finally { await f.close() }
})


test('fallback comercial identifica apenas um aviso privado comprovado', async () => {
  const reservationId = '00000000-0000-4000-8000-0000000000f1'
  const slot = { reservation_id: reservationId, collector_id: '123456', payment_id: '777' }
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: slot }) }
  const db = { from: () => query }
  const silent = async () => assert.fail('não deve consultar provedor com recibo já vinculado')
  assert.equal(await isPrivatePixCommercialNotice({ db, paymentId: '777', lookup: silent }), true)
  assert.equal(await isPrivatePixCommercialNotice({ db, paymentId: '888', lookup: silent }), false)
  slot.payment_id = null
  const official = { id: 777, external_reference: 'turiva-parking-pilot-v1:' + reservationId,
    collector_id: 123456, live_mode: true, payment_method_id: 'pix' }
  const classify = payment => isPrivatePixCommercialNotice({ db, paymentId: '777', lookup: async () => payment })
  assert.equal(await classify(official), true)
  assert.equal(await classify({ ...official, external_reference: 'booking' }), false)
  assert.equal(await classify(null), false)
})
