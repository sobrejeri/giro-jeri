import { expect, test } from '@playwright/test'

const rota = {
  id: 'trecho-teste', origin_name: 'Jericoacoara', destination_name: 'Aeroporto de Jericoacoara (Cruz)',
  transfer_id: 'terrestre', quote_only: true, default_price: 0,
}

test('rota definida mostra a etiqueta, exige veículo e leva os adicionais na cotação', async ({ page }) => {
  const pedidos = []
  const veiculo = { id: 'van', name: 'Van compatível', seat_capacity: 12, is_transport: true }
  const extra = { id: 'guia', name: 'Guia turístico', is_transport: false, is_transfer_allowed: true }
  await page.clock.setFixedTime(new Date('2026-12-16T15:00:00.000Z'))
  await page.addInitScript(() => {
    localStorage.setItem('giro_lang', 'pt')
    localStorage.setItem('giro_token', 'token-ficticio')
  })
  await page.route(url => url.hostname !== '127.0.0.1', r => r.abort())
  await page.route(url => url.hostname === '127.0.0.1' && url.pathname.startsWith('/api/'), r => {
    const p = new URL(r.request().url()).pathname
    if (p === '/api/transfers/routes') return r.fulfill({ json: [rota] })
    if (p === '/api/transfers/routes/trecho-teste/vehicles') return r.fulfill({ json: [veiculo] })
    if (p === '/api/vehicles') return r.fulfill({ json: [extra] })
    if (p === '/api/transfers/quotes' && r.request().method() === 'POST') {
      pedidos.push(r.request().postDataJSON())
      return r.fulfill({ status: 201, json: { id: 'cotacao-ficticia' } })
    }
    return r.fulfill({ json: [] })
  })
  await page.goto('/transfers?rota=trecho-teste')
  await expect(page.locator('.t2026-quote-tag:visible')).toContainText(/Jericoacoara.*→/)
  await expect(page.locator('.t2026-quote-tag:visible')).toContainText(/Aeroporto/)
  const inputsRota = page.locator('input[placeholder="Buscar endereço, hotel, ponto..."]:visible')
  expect(await inputsRota.count()).toBe(0)
  const submit = page.getByRole('button', { name: 'Solicitar cotação', exact: true })
  await expect(submit).toBeDisabled()
  await page.getByRole('region', {name: 'Veículos desejados'}).locator('summary').click()
  await page.getByRole('button', { name: /Van compatível/ }).click()
  await page.getByRole('button', { name: /Guia turístico/ }).click()
  await page.locator('input[type=time]:visible').fill('20:00')
  await expect(submit).toBeEnabled()
  const volta = page.getByRole('region', {name: 'Ida ou ida e volta'})
  await volta.getByRole('checkbox', { name: 'Incluir volta' }).check()
  await expect(volta.getByText('Aeroporto de Jericoacoara (Cruz) → Jericoacoara', { exact: true })).toBeVisible()
  await expect(submit).toBeDisabled()
  await volta.getByLabel('Data da volta').fill('2026-12-16')
  await volta.getByLabel('Horário da volta').fill('19:00')
  await expect(submit).toBeDisabled()
  await volta.getByLabel('Data da volta').fill('2026-12-17')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect.poll(() => pedidos.length).toBe(1)
  expect(pedidos[0]).toMatchObject({ route_id: rota.id, origin_place_name: rota.origin_name, destination_place_name: rota.destination_name })
  expect(pedidos[0].special_notes).toContain('Veículos desejados: Van compatível')
  expect(pedidos[0].special_notes).toContain('Serviços adicionais: Guia turístico')
  expect(pedidos[0].special_notes).toContain('Aeroporto de Jericoacoara (Cruz) → Jericoacoara, 17/12/2026 às 19:00')
  await page.getByRole('button', { name: 'Translado personalizado', exact: true }).click()
  await expect(page.locator('.t2026-quote-tag:visible')).toHaveCount(0)
  await expect(page.getByRole('region', {name: 'Veículos desejados'})).toHaveCount(0)
  await expect(inputsRota).toHaveCount(2)
})
