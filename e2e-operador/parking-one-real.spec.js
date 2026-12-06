import { test, expect } from '@playwright/test'
import { actors, sites, parkingLifecycleFixture } from '../e2e/helpers/parking-lifecycle-fixture.mjs'

test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } })

test('uma diária de carro mostra R$ 1,00 e os dois gateways simulados recebem o mesmo valor', async ({ page }) => {
  const rig = await parkingLifecycleFixture({ testRate: 1, testVehicle: 'carro' })
  try {
    await page.addInitScript(({ user, token }) => {
      localStorage.setItem('giro_user', JSON.stringify(user))
      localStorage.setItem('giro_token', token)
      localStorage.setItem('giro_lang', 'pt')
    }, { user: actors.customer, token: rig.apiToken('customer') })
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: actors.customer } })
      if (!url.pathname.startsWith('/api/parking/')) return route.fulfill({ json: {} })
      const reply = await rig.request(url.pathname + url.search, { actor: 'customer' })
      return route.fulfill({ status: reply.status, contentType: 'application/json', body: await reply.text() })
    })
    const start_at = new Date(Date.now() + 3600000).toISOString()
    const end_at = new Date(Date.parse(start_at) + 24 * 3600000).toISOString()
    async function createAccepted(lot, actor, owner) {
      const response = await rig.request('/api/parking/reservations', {
        actor, method: 'POST', body: { lot_id: lot.id, vehicle_type: 'carro', plate: 'TST0A00', start_at, end_at }
      })
      expect(response.status).toBe(201)
      const { id } = await response.json()
      expect((await rig.request('/api/parking/reservations/' + id + '/accept', { actor: owner, method: 'POST', body: {} })).status).toBe(200)
      return id
    }
    const card = await createAccepted(sites.a, 'customer', 'ownerA')
    await page.goto('http://localhost:5173/estacionamento/' + card + '/pagar')
    await expect(page.getByRole('heading', { name: 'Pagamento', exact: true })).toBeVisible()
    await expect(page.getByText(/^R\$\s*1,00$/).first()).toBeVisible()
    expect(rig.gateway).toHaveLength(0)

    expect((await rig.pay(card)).status).toBe(200)
    expect(rig.gateway).toHaveLength(1)
    expect(rig.gateway[0]?.amount).toBe(100)

    const pix = await createAccepted(sites.b, 'outsider', 'ownerB')
    expect((await rig.request('/api/parking/reservations/' + pix + '/pay-pix', { actor: 'outsider', method: 'POST', body: {} })).status).toBe(200)
    expect(rig.pixGateway).toHaveLength(1)
    expect(rig.pixGateway[0]?.transaction_amount).toBe(1)
    expect(rig.rejectedNetwork).toEqual([])
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
    await rig.close()
  }
})
