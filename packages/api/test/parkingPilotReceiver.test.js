import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPilotPixReceiver } from '../src/services/parking/pilotPixReceiver.js'

const good = { id: 123456, site_id: 'MLB', email: 'private-fixture@example.invalid' }
async function check({ collector = '123456', token = 'APP_USR-fixture', user = good, methods = [{ id: 'pix', status: 'active' }], http = 200 } = {}) {
  const calls = []
  const result = await checkPilotPixReceiver({ token, expectedCollector: collector, fetchFn: async (url, options) => {
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.authorization, 'Bearer ' + token)
    assert.ok(options.signal instanceof AbortSignal)
    calls.push(url)
    return Response.json(url.endsWith('/users/me') ? user : methods, { status: http })
  } })
  return { result, calls }
}

test('checks the platform receiver and enabled Pix without issuing a charge or returning account data', async () => {
  const r = await check()
  assert.deepEqual(r.result, { verified: true })
  assert.deepEqual(r.calls, ['https://api.mercadopago.com/users/me', 'https://api.mercadopago.com/v1/payment_methods'])
})

test('checks do not contact the provider on missing configuration or sandbox tokens', async () => {
  for (const args of [{ collector: null }, { token: 'TEST-fixture' }, { token: '' }]) {
    assert.deepEqual(await check(args), { result: { verified: false, reason: 'not_configured' }, calls: [] })
  }
})

test('wrong account, country, test account, unavailable provider and inactive Pix fail closed', async () => {
  for (const user of [{ ...good, id: 654321 }, { ...good, site_id: 'MLA' },
    { ...good, tags: ['test_user'] }, { ...good, id: 9007199254740992 }]) {
    const r = await check({ user })
    assert.deepEqual(r.result, { verified: false, reason: 'unexpected_account' })
    assert.equal(r.calls.length, 1)
  }
  assert.deepEqual((await check({ http: 403 })).result, { verified: false, reason: 'provider_unavailable' })
  assert.deepEqual((await check({ methods: [{ id: 'pix', status: 'inactive' }] })).result, { verified: false, reason: 'pix_not_active' })
})

test('the real route calls the read-only preflight only for the admin and named test unit', async () => {
  const { parkingLifecycleFixture, sites } = await import('../../../e2e/helpers/parking-lifecycle-fixture.mjs')
  const f = await parkingLifecycleFixture({ privatePilot: true, pilotReceiver: true, testRate: 1, testVehicle: 'carro' })
  try {
    const route = id => '/api/parking/pilot/' + id + '/pix-receiver'
    assert.equal((await f.request(route(sites.b.id))).status, 401)
    assert.equal((await f.request(route(sites.b.id), { actor: 'customer' })).status, 403)
    assert.equal((await f.request(route(sites.a.id), { actor: 'staff' })).status, 404)
    assert.deepEqual(f.mockReceiverCalls, [])
    const r = await f.request(route(sites.b.id), { actor: 'staff' })
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('Cache-Control'), 'private, no-store')
    assert.deepEqual(await r.json(), { verified: true, checkout_ready: false })
    assert.deepEqual(f.mockReceiverCalls, ['/users/me', '/v1/payment_methods'])
    assert.deepEqual(f.attempts, [])
    assert.deepEqual(f.pixGateway, [])
    assert.deepEqual(f.rejectedNetwork, [])
  } finally { await f.close() }
})
