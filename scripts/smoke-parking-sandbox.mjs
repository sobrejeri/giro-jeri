// Smoke the same commands and static assets that Render would run, with no real services.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const ref = 'abcdefghijklmnopqrst'
const host = 'https://turiva-hml.example.invalid'
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  SystemRoot: process.env.SystemRoot,
  NODE_ENV: 'production',
  DOTENV_CONFIG_PATH: fileURLToPath(new URL('./parking-sandbox-fixture-does-not-exist', import.meta.url)),
  TURIVA_PARKING_SANDBOX: 'true',
  TURIVA_PARKING_SANDBOX_READ_ONLY: 'true',
  TURIVA_SANDBOX_APP_ORIGIN: host,
  TURIVA_SANDBOX_API_ORIGIN: host,
  TURIVA_SANDBOX_SUPABASE_REF: ref,
  SUPABASE_URL: 'https://' + ref + '.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_fixture',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture',
  API_BASE_URL: host,
  // Verify that the packager discards inherited client configuration.
  VITE_API_URL: 'https://must-not-be-in-the-sandbox.example.invalid',
}
for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k]

const build = spawnSync(process.execPath, ['scripts/build-parking-sandbox.mjs'], { cwd: root, env, stdio: 'inherit' })
if (build.error) throw build.error
assert.equal(build.status, 0)

// New process and clean environment: test only the public entrypoint, not an injected Express app.
const run = async (dbAvailable) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    globalThis.fetch = async (input, init) => {
      const url = new URL(input)
      if (url.origin !== process.env.SUPABASE_URL || init.method !== 'HEAD')
        throw new Error('Unexpected external request blocked by the smoke test')
      return new Response(null, { status: ${dbAvailable} ? 200 : 400 })
    }
    await import('./scripts/start-parking-sandbox.mjs')
  `, '--', '--local'], { cwd: root, env: { ...env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] })
  const exited = new Promise(resolve => child.once('close', resolve))
  try {
    let timeout
    const port = await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Sandbox did not start')), 10_000)
      child.once('error', reject)
      child.once('exit', code => reject(new Error('Sandbox exited: ' + code)))
      let output = ''
      child.stdout.on('data', chunk => {
        output += chunk.toString()
        const match = output.match(/Homologação de estacionamento iniciada na porta (\d+)\n/)
        if (match) resolve(Number(match[1]))
      })
    }).finally(() => { clearTimeout(timeout); child.stdout.resume() })
    const request = (path, init) => fetch('http://127.0.0.1:' + port + path, { ...init, signal: AbortSignal.timeout(4000) })
    const health = await request('/health')
    assert.equal(health.status, dbAvailable ? 200 : 503)
    assert.deepEqual(await health.json(), { status: dbAvailable ? 'ok' : 'not_ready', environment: 'parking-sandbox' })
    if (!dbAvailable) return

    const landing = await request('/')
    assert.equal(landing.status, 200)
    assert.match(landing.headers.get('x-robots-tag'), /noindex/)
    const home = await landing.text()
    assert.match(home, /href="\/estacionamento"/)
    assert.match(home, /href="\/operador\/"/)
    assert.match(await (await request('/robots.txt')).text(), /Disallow: \//)

    for (const [route, prefix] of [['/estacionamento', '/assets/'], ['/operador/estacionamento/meu-local', '/operador/assets/']]) {
      const page = await request(route)
      assert.equal(page.status, 200)
      assert.match(page.headers.get('x-robots-tag'), /noindex/)
      const html = await page.text()
      const js = html.match(/<script\b[^>]*type="module"[^>]*src="([^"]+\.js)"/)?.[1]
      assert.ok(js?.startsWith(prefix), 'Bundle path must belong to the matching interface')
      const bundle = await request(js)
      assert.equal(bundle.status, 200)
      const code = await bundle.text()
      assert.ok(code.length > 1000)
      assert.doesNotMatch(code, /must-not-be-in-the-sandbox|sk_test_fixture|sb_secret_fixture/)
    }
    assert.equal((await request('/api/parking/reservations')).status, 401)
    const denied = { error: 'Rota indisponível neste ambiente de teste.' }
    for (const [path, method] of [
      ['/api/admin/payouts', 'POST'],
      ['/api/payments/intent', 'POST'],
      ['/api/payments/webhook', 'POST'],
      ['/api/parking/reservations', 'POST'],
      ['/api/parking/reservations/fixture/pay-pix', 'POST'],
      ['/api/parking/reservations/fixture/pix-status', 'GET'],
      ['/api/auth/register', 'POST'],
      ['/api/parking/pilot/fixture', 'GET'],
      ['/api/parking/pilot/fixture/pix-receiver', 'GET'],
    ]) {
      const r = await request(path, { method })
      assert.equal(r.status, 404, path)
      assert.deepEqual(await r.json(), denied, path)
    }
  } finally {
    child.kill()
    await exited
  }
}

await run(true)
await run(false)
console.log('PASS: packaged sandbox serves both builds and refuses readiness without the test schema.')
