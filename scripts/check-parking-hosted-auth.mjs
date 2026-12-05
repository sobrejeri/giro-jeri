// Read-only hosted parking canary; sign-in is the only POST.
import { pathToFileURL } from 'node:url'

const origin = 'https://turiva-estacionamento-homologacao.onrender.com'
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const roles = [
  ['BUYER_A', 'tourist', 'qa-parking-buyer-a'],
  ['BUYER_B', 'tourist', 'qa-parking-buyer-b'],
  ['OWNER_A', 'operator', 'qa-parking-owner-a'],
  ['OWNER_B', 'operator', 'qa-parking-owner-b'],
]
const deny = (stage) => { throw new Error(stage) }

function configuration(env) {
  if (env.TURIVA_HML_ORIGIN !== origin) deny('origin')
  const accounts = roles.map(([key, role, prefix]) => {
    const email = env['TURIVA_HML_' + key + '_EMAIL']
    const password = env['TURIVA_HML_' + key + '_PASSWORD']
    const id = env['TURIVA_HML_' + key + '_ID']
    if (typeof email !== 'string' || !email.startsWith(prefix + '@') ||
        !/^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) ||
        typeof password !== 'string' || !password.trim() ||
        typeof id !== 'string' || !uuid.test(id)) deny('fixtures')
    return { role, email, password, id }
  })
  if (new Set(accounts.map(a => a.id)).size !== accounts.length) deny('fixtures')
  const lots = ['A', 'B'].map(key => env['TURIVA_HML_LOT_' + key + '_ID'])
  if (lots.some(id => typeof id !== 'string' || !uuid.test(id)) || new Set(lots).size !== 2) deny('fixtures')
  return { accounts, lots }
}

export async function hostedParkingAuthCanary({ env, fetchFn }) {
  const { accounts, lots } = configuration(env)
  const call = async (path, { method = 'GET', token, data, status = 200, stage, json = true }) => {
    try {
      const r = await fetchFn(origin + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: {
          accept: 'application/json',
          ...(token && { authorization: 'Bearer ' + token }),
          ...(data && { 'content-type': 'application/json' }),
        },
        ...(data && { body: JSON.stringify(data) }),
      })
      if (r.status !== status || r.redirected) deny(stage)
      return json ? await r.json() : null
    } catch { deny(stage) }
  }
  const health = await call('/health', { stage: 'readiness' })
  if (health?.status !== 'ok' || health?.environment !== 'parking-sandbox') deny('readiness')
  for (const path of ['/api/parking/pilot/fixture', '/api/parking/reservations']) {
    await call(path, { stage: 'boundaries', status: path.includes('/pilot/') ? 404 : 401, json: false })
  }

  const tokens = []
  for (const account of accounts) {
    const logged = await call('/api/auth/login', { method: 'POST', data: { email: account.email, password: account.password }, stage: 'login' })
    if (logged?.user?.id !== account.id || logged?.user?.user_type !== account.role ||
        logged?.user?.email !== account.email || logged?.user?.is_active !== true ||
        typeof logged?.token !== 'string' || !logged.token || tokens.includes(logged.token)) deny('identity')
    tokens.push(logged.token)
  }
  const lists = []
  for (const [i, token] of tokens.entries()) {
    const branch = i % 2
    if (i >= 2) {
      const mine = await call('/api/parking/partner/lots', { token, stage: 'lots' })
      if (mine?.data?.length !== 1 || mine.data[0]?.id !== lots[branch]) deny('lots')
    }
    const route = i < 2 ? '/api/parking/reservations' : '/api/parking/partner/reservations'
    const rows = await call(route, { token, stage: 'list' })
    const entry = rows?.data?.[0]
    if (!Array.isArray(rows?.data) || rows.data.length !== 1 ||
        entry?.code !== ['TEST-HML-A', 'TEST-HML-B'][branch] ||
        entry?.lot_id !== lots[branch] || typeof entry?.id !== 'string' || !uuid.test(entry.id)) deny('list')
    lists.push(entry.id)
  }
  if (lists[0] === lists[1] || lists[0] !== lists[2] || lists[1] !== lists[3]) deny('list')
  for (const [i, token] of tokens.entries()) {
    const branch = i % 2
    const route = '/api/parking/reservations/'
    const row = await call(route + lists[branch], { token, stage: 'detail' })
    if (row?.id !== lists[branch] || row?.lot_id !== lots[branch] || row?.user_id !== accounts[branch].id) deny('detail')
    await call(route + lists[1 - branch], { token, stage: 'cross_access', status: 404, json: false })
  }
  return { authenticated: tokens.length, lotIsolation: true, reservationIsolation: true }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = await hostedParkingAuthCanary({ env: process.env, fetchFn: fetch })
    console.log(JSON.stringify(result))
  } catch (error) {
    // Only static labels are safe to print; never print request or response bodies.
    const allowed = ['origin','fixtures','readiness','boundaries','login','identity','lots','list','detail','cross_access']
    console.error('Homologação não concluída: ' + (allowed.includes(error?.message) ? error.message : 'unknown'))
    process.exitCode = 1
  }
}
