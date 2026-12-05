import test from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateParkingPreview } from '../src/services/parking/privatePilot.js'

const lot = '00000000-0000-4000-8000-000000000001'
const operator = '00000000-0000-4000-8000-000000000002'
const buyer = '00000000-0000-4000-8000-000000000003'
const env = { TURIVA_PARKING_PRIVATE_PILOT: 'true', TURIVA_PILOT_LOT_ID: lot,
  TURIVA_PILOT_OPERATOR_ID: operator, TURIVA_PILOT_BUYER_ID: buyer }
const customer = { id: buyer, user_type: 'tourist', is_active: true }

async function sample({ context = env, user = customer, lotId = lot, row = {}, fare = {} } = {}) {
  let reads = 0, quotes = 0
  const db = { from(table) {
    assert.equal(table, 'parking_lots')
    reads++
    return { select() { return { eq(field, id) {
      assert.equal(field, 'id')
      assert.equal(id, lot)
      return { async maybeSingle() { return { data: {
        id: lot, name: '[TESTE DOT] Unidade B', capacity: 0,
        is_active: false, owner_user_id: operator, ...row
      } } } }
    } } } }
  } }
  const preview = createPrivateParkingPreview({ db, env: context, quote: async input => {
    quotes++
    assert.equal(input.vehicleType, 'carro')
    assert.equal(input.endMs - input.startMs, 24 * 60 * 60 * 1000)
    return { diarias: 1, totalCents: 100, surcharge: 0,
      policy_snapshot: { unit: 'daily', hours_per_unit: 24 }, ...fare }
  } })
  const res = { statusCode: 200, set(k, v) { this.headers = { [k]: v }; return this },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this } }
  await preview({ user, params: { id: lotId } }, res, err => { throw err })
  return { status: res.statusCode, headers: res.headers, body: res.body, reads, quotes }
}

test('the pilot reveals only the agreed amount to the two test actors and never opens payment', async () => {
  for (const actor of [customer, { id: operator, user_type: 'operator', is_active: true }]) {
    const r = await sample({ user: actor })
    assert.equal(r.status, 200)
    assert.equal(r.quotes, 1)
    assert.deepEqual(r.headers, { 'Cache-Control': 'private, no-store' })
    assert.deepEqual(r.body, { pilot: true, vehicle: 'carro', units: 1, amount_cents: 100, currency: 'BRL', checkout_ready: false })
  }
})

test('wrong account, role, environment, or unit cannot trigger a database read', async () => {
  for (const setup of [
    { context: {} }, { context: { ...env, TURIVA_PILOT_OPERATOR_ID: buyer } },
    { user: { ...customer, is_active: false } }, { user: { ...customer, user_type: 'admin' } },
    { user: { ...customer, id: lot } }, { lotId: operator },
  ]) {
    const r = await sample(setup)
    assert.equal(r.status, 404)
    assert.equal(r.reads, 0)
  }
})

test('published lots, different owners, an available space or a price change fail closed', async () => {
  for (const row of [{ is_active: true }, { owner_user_id: buyer }, { capacity: 1 }, { name: 'Commercial lot' }]) {
    const r = await sample({ row })
    assert.equal(r.status, 404)
    assert.equal(r.quotes, 0)
  }
  for (const fare of [{ totalCents: 101 }, { surcharge: 0.01 }, { diarias: 2 }]) {
    const r = await sample({ fare })
    assert.equal(r.status, 409)
  }
})

test('real routes keep the unit off the list and prevent the preview from creating a reservation', async () => {
  const { parkingLifecycleFixture, sites } = await import('../../../e2e/helpers/parking-lifecycle-fixture.mjs')
  const f = await parkingLifecycleFixture({ testRate: 1, testVehicle: 'carro', privatePilot: true })
  try {
    const base = '/api/parking/'
    const pilot = base + 'pilot/' + sites.b.id
    assert.equal((await f.request(pilot)).status, 401)
    assert.equal((await f.request(pilot, { actor: 'outsider' })).status, 404)
    const preview = await f.request(pilot, { actor: 'customer' })
    assert.equal(preview.status, 200)
    assert.deepEqual(await preview.json(), {
      pilot: true, vehicle: 'carro', units: 1, amount_cents: 100, currency: 'BRL', checkout_ready: false
    })
    const list = await (await f.request(base + 'lots', { actor: 'customer' })).json()
    assert.ok(!list.data.some(l => l.id === sites.b.id))
    assert.equal((await f.request(base + 'lots/' + sites.b.id, { actor: 'customer' })).status, 404)
    const start = Date.now() + 3_600_000
    const create = await f.request(base + 'reservations', { actor: 'customer', method: 'POST', body: {
      lot_id: sites.b.id, vehicle_type: 'carro', start_at: new Date(start).toISOString(),
      end_at: new Date(start + 24 * 3_600_000).toISOString(),
    } })
    assert.equal(create.status, 404)
    assert.deepEqual(f.reservations, [])
    assert.deepEqual(f.gateway, [])
    assert.deepEqual(f.pixGateway, [])
    assert.deepEqual(f.rejectedNetwork, [])
  } finally { await f.close() }
})
