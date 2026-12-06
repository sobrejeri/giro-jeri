import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'

const ref = 'abcdefghijklmnopqrst'
const origin = 'https://' + ref + '.supabase.co'
const home = 'https://turiva-qa.example.invalid'
const env = {
  TURIVA_PARKING_SANDBOX: 'true',
  TURIVA_PARKING_SANDBOX_READ_ONLY: 'true',
  TURIVA_PARKING_PRIVATE_PILOT: 'false',
  TURIVA_SANDBOX_SUPABASE_REF: ref,
  TURIVA_SANDBOX_APP_ORIGIN: home,
  TURIVA_SANDBOX_API_ORIGIN: home,
  TURISTA_URL: home,
  COOP_URL: home,
  API_BASE_URL: home,
  MP_ACCESS_TOKEN: '',
  MERCADO_PAGO_WEBHOOK_SECRET: '',
  MERCADO_PAGO_ACCESS_TOKEN: '',
  PAGARME_PUBLIC_KEY: '',
  PAGARME_API_KEY: '',
  SUPABASE_URL: origin,
  SUPABASE_ANON_KEY: 'sb_publishable_session_fixture',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_session_fixture',
}
const id = n => '30000000-0000-4000-8000-' + String(n).padStart(12, '0')
const accounts = [
  ['turista-a', 'tourist'], ['turista-b', 'tourist'],
  ['operador-a', 'operator'], ['operador-b', 'operator'], ['inativo', 'operator'],
].map(([name, user_type], i) => ({
  id: id(i + 1), auth_id: id(i + 11), full_name: 'Teste ' + name,
  email: name + '@example.invalid', user_type, is_active: name !== 'inativo',
  email_verified: true, phone_verified: true, phone_e164: null,
}))
const [buyerA, buyerB, ownerA, ownerB] = accounts
const lots = [
  { id: id(21), name: 'Pátio A', owner_user_id: ownerA.id },
  { id: id(22), name: 'Pátio B', owner_user_id: ownerB.id },
]
const reservations = [
  { id: id(31), code: 'TEST-A', user_id: buyerA.id, lot_id: lots[0].id, status: 'awaiting_partner' },
  { id: id(32), code: 'TEST-B', user_id: buyerB.id, lot_id: lots[1].id, status: 'awaiting_partner' },
]
const tokens = new Map(accounts.map(u => ['fixture-access-' + u.auth_id, u]))
const authUser = u => ({ id: u.auth_id, email: u.email, aud: 'authenticated' })
const authError = () => Response.json({ message: 'Credencial inválida' }, { status: 401 })

test('sandbox: login e APIs reais separam turistas, pátios e sessões com Supabase simulado', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  Object.assign(process.env, env)
  const nativeFetch = globalThis.fetch
  const unexpected = []
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    const token = req.headers.get('authorization')?.replace(/^Bearer /, '')
    if (url.origin === origin && url.pathname === '/auth/v1/token' && req.method === 'POST') {
      const body = await req.json()
      const user = accounts.find(u => u.email === body.email && body.password === 'fixture-senha-local')
      if (!user) return authError()
      return Response.json({ user: authUser(user), access_token: 'fixture-access-' + user.auth_id,
        refresh_token: 'fixture-refresh-' + user.auth_id, token_type: 'bearer', expires_in: 3600 })
    }
    if (url.origin === origin && url.pathname === '/auth/v1/user' && req.method === 'GET') {
      const user = tokens.get(token)
      return user ? Response.json(authUser(user)) : authError()
    }
    const tables = { '/rest/v1/users': accounts, '/rest/v1/parking_lots': lots, '/rest/v1/parking_reservations': reservations }
    if (url.origin !== origin || req.method !== 'GET' || !Object.hasOwn(tables, url.pathname)) {
      unexpected.push(req.method + ' ' + url.origin + url.pathname)
      throw new Error('This test does not allow other network traffic')
    }
    let rows = tables[url.pathname]
    for (const [key, value] of url.searchParams) {
      if (value.startsWith('eq.')) rows = rows.filter(row => String(row[key]) === value.slice(3))
      if (value.startsWith('in.(')) {
        const ids = value.slice(4, -1).split(',')
        rows = rows.filter(row => ids.includes(String(row[key])))
      }
    }
    return Response.json(req.headers.get('accept')?.includes('object+json') ? rows[0] ?? null : rows)
  }
  let server
  try {
    const { default: app } = await import('../src/index.js')
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const call = async (path, token, body) => {
      const response = await nativeFetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
        method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(3000),
        headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: 'Bearer ' + token }) },
        body: body ? JSON.stringify(body) : undefined,
      })
      return [response.status, await response.json()]
    }
    const signIn = (user, password = 'fixture-senha-local') => call('/auth/login', null, { email: user.email, password })
    const sessions = []
    for (const user of accounts.slice(0, 4)) {
      const [status, body] = await signIn(user)
      assert.equal(status, 200, 'sessão de teste: ' + user.user_type)
      assert.equal(body.user.id, user.id)
      assert.equal(body.user.user_type, user.user_type)
      sessions.push(body.token)
    }
    const [ta, tb, oa, ob] = sessions
    assert.equal(new Set(sessions).size, 4)
    const [inactiveStatus, inactiveBody] = await signIn(accounts[4])
    assert.equal(inactiveStatus, 403)
    assert.equal(inactiveBody.token, undefined)
    assert.equal((await signIn(buyerA, 'fixture-senha-incorreta'))[0], 401)
    assert.equal((await call('/parking/reservations', 'fixture-expirado'))[0], 401)

    for (const [token, route, expected] of [
      [ta, '/parking/reservations', ['TEST-A']], [tb, '/parking/reservations', ['TEST-B']],
      [oa, '/parking/partner/reservations', ['TEST-A']], [ob, '/parking/partner/reservations', ['TEST-B']],
      [ta, '/parking/partner/reservations', []],
    ]) {
      const [status, { data }] = await call(route, token)
      assert.equal(status, 200)
      assert.deepEqual(data.map(r => r.code), expected)
    }
    const [configStatus, config] = await call('/settings/public')
    assert.equal(configStatus, 200)
    assert.deepEqual(config, { payment_method_pix: 'false', payment_method_credit: 'false',
      payment_method_debit: 'false', payment_card_acquirers: '', parking_read_only: true })
    const detail = '/parking/reservations/' + reservations[0].id
    for (const denied of [detail + '/accept', detail + '/pay-pix', detail + '/pay', '/payments/webhook',
      '/parking/reservations', '/parking/partner/entry']) {
      assert.equal((await call(denied, oa, {}))[0], 404, denied)
    }
    assert.equal((await call(detail + '/pix-status', ta))[0], 404)
    assert.equal((await call(detail, ta))[0], 200)
    assert.equal((await call(detail, oa))[0], 200)
    assert.equal((await call(detail, tb))[0], 404)
    assert.equal((await call(detail, ob))[0], 404)
    assert.deepEqual(unexpected, [])
  } finally {
    if (server) await new Promise(resolve => server.close(resolve))
    globalThis.fetch = nativeFetch
    for (const [k, value] of Object.entries(previous)) value === undefined ? delete process.env[k] : process.env[k] = value
  }
})
