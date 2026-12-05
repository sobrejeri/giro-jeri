import assert from 'node:assert/strict'
import test from 'node:test'
import { hostedParkingAuthCanary } from '../../../scripts/check-parking-hosted-auth.mjs'

const base = 'https://turiva-estacionamento-homologacao.onrender.com'
const id = n => '40000000-0000-4000-8000-' + String(n).padStart(12, '0')
const keys = ['BUYER_A', 'BUYER_B', 'OWNER_A', 'OWNER_B']
const users = keys.map((key, i) => ({
  id: id(i + 1), email: 'qa-parking-' + key.toLowerCase().replace('_', '-') + '@example.invalid',
  user_type: i < 2 ? 'tourist' : 'operator', is_active: true,
}))
const listings = [0, 1].map(i => ({
  id: id(i + 21), user_id: users[i].id, lot_id: id(i + 11), code: ['TEST-HML-A', 'TEST-HML-B'][i],
}))
const env = {
  TURIVA_HML_ORIGIN: base, TURIVA_HML_LOT_A_ID: id(11), TURIVA_HML_LOT_B_ID: id(12),
  ...Object.fromEntries(keys.flatMap((key, i) => [
    ['TURIVA_HML_' + key + '_EMAIL', users[i].email], ['TURIVA_HML_' + key + '_ID', users[i].id],
    ['TURIVA_HML_' + key + '_PASSWORD', 'local-password-' + i],
  ])),
}

function fixture(fault) {
  const calls = []
  return { calls, async fetchFn(url, options) {
    calls.push([url, options.method])
    assert.ok(url.startsWith(base + '/'))
    assert.equal(options.redirect, 'error')
    const p = new URL(url).pathname
    const i = Number(options.headers.authorization?.slice(-1))
    const reply = (body, status) => Response.json(body, { status })
    if (p === '/health') return reply({ status: 'ok', environment: fault === 'health' ? 'live' : 'parking-sandbox' }, 200)
    if (p === '/api/parking/pilot/fixture') return reply({}, fault === 'pilot' ? 200 : 404)
    if (p === '/api/auth/login') {
      assert.equal(options.method, 'POST')
      const body = JSON.parse(options.body)
      const n = users.findIndex(u => u.email === body.email)
      assert.equal(body.password, 'local-password-' + n)
      return reply({ user: users[n], token: 'token' + (fault === 'same-token' ? 0 : n) }, 200)
    }
    assert.equal(options.method, 'GET')
    if (p === '/api/parking/reservations' && Number.isNaN(i)) return reply({}, 401)
    if (p.endsWith('/lots')) return reply({ data: [{ id: listings[i % 2].lot_id }] }, 200)
    if (p.endsWith('/reservations')) return reply({ data: fault === 'list' ? listings : [listings[i % 2]] }, 200)
    const relevant = listings.find(x => p.endsWith('/' + x.id))
    if (relevant?.id === listings[i % 2].id || fault === 'cross-access') return reply(relevant, 200)
    return reply({}, 404)
  } }
}

test('hosted canary checks four distinct logins and both ownership directions', async () => {
  const f = fixture()
  const result = await hostedParkingAuthCanary({ env, fetchFn: f.fetchFn })
  assert.deepEqual(result, { authenticated: 4, lotIsolation: true, reservationIsolation: true })
  assert.equal(f.calls.filter(x => x[1] === 'POST').length, 4)
  assert.equal(f.calls.length, 21)
})

test('hosted canary sends no credentials to a different host, unavailable sandbox, or public surface', async () => {
  for (const invalid of ['https://turivabrasil.com', base + '.example.invalid', base + '/']) {
    const f = fixture()
    await assert.rejects(hostedParkingAuthCanary({ env: { ...env, TURIVA_HML_ORIGIN: invalid }, fetchFn: f.fetchFn }), /^Error: origin$/)
    assert.deepEqual(f.calls, [])
  }
  for (const [fault, err] of [['health', /readiness/], ['pilot', /boundaries/]]) {
    const f = fixture(fault)
    await assert.rejects(hostedParkingAuthCanary({ env, fetchFn: f.fetchFn }), err)
    assert.ok(f.calls.every(([, method]) => method === 'GET'))
  }
})

test('hosted canary fails closed on a reused session or cross-unit disclosure', async () => {
  for (const [fault, err] of [['same-token', /identity/], ['list', /list/], ['cross-access', /cross_access/]]) {
    const f = fixture(fault)
    await assert.rejects(hostedParkingAuthCanary({ env, fetchFn: f.fetchFn }), err)
  }
})
