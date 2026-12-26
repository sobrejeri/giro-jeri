import { expect, test } from '@playwright/test'

const rota = {
  id: 'trecho-teste', origin_name: 'Jericoacoara', destination_name: 'Aeroporto de Jericoacoara (Cruz)',
  transfer_id: 'terrestre', quote_only: true, default_price: 0,
}

test('rota definida mostra a etiqueta, exige veículo e leva os adicionais na cotação', async ({ page }) => {
  const pedidos = []
  const caminhos = []
  const livre = { id:'hilux', name:'Hilux terrestre', modal:'terrestre', is_transport:true, is_transfer_allowed:true }
  const aereo = { ...livre, id:'heli', name:'Helicóptero', modal:'aereo' }
  const consultasFrota = []
  const veiculo = { id: 'van', name: 'Van compatível', seat_capacity: 12, is_transport: true }
  const extra = { id: 'guia', name: 'Guia turístico', is_transport: false, is_transfer_allowed: true }
  await page.clock.setFixedTime(new Date('2026-12-16T15:00:00.000Z'))
  await page.addInitScript(() => {
    localStorage.setItem('giro_lang', 'pt')
    localStorage.setItem('giro_token', 'token-ficticio')
    localStorage.setItem('giro_region', JSON.stringify({id:'regiao-sem-frota',name:'Região sem frota'}))
    localStorage.setItem('giro_region_manual', '1')
  })
  await page.route(url => url.hostname !== '127.0.0.1', r => r.abort())
  await page.route(url => url.hostname === '127.0.0.1' && url.pathname.startsWith('/api/'), r => {
    const p = new URL(r.request().url()).pathname
    if (p === '/api/transfers/routes') return r.fulfill({ json: [rota] })
    if (p === '/api/transfers/routes/trecho-teste/vehicles') {
      const regiao = new URL(r.request().url()).searchParams.get('region_id')
      consultasFrota.push(regiao)
      return r.fulfill({ json: regiao ? [] : [veiculo] })
    }
    if (p === '/api/vehicles') return r.fulfill({ json: [livre, aereo, extra, {...extra, id:'oculto', name:'Guia desabilitado', is_transfer_allowed:false}] })
    if (['/api/transfers/quotes', '/api/transfers/quotes/round-trip'].includes(p) && r.request().method() === 'POST') {
      caminhos.push(p)
      pedidos.push(r.request().postDataJSON())
      return r.fulfill({ status: 201, json: pedidos.at(-1).chave_grupo ? { group_id:'grupo-ficticio', ida:{id:'ida',estado:'pending_quote'}, volta:{id:'volta',estado:'pending_quote'} } : { id:'cotacao-ficticia' } })
    }
    return r.fulfill({ json: [] })
  })
  await page.goto('/transfers?rota=trecho-teste')
  await expect(page.locator('.t2026-quote-tag:visible')).toContainText(/Jericoacoara.*→/)
  await expect(page.locator('.t2026-quote-tag:visible')).toContainText(/Aeroporto/)
  const inputsRota = page.locator('input[placeholder="Buscar endereço, hotel, ponto..."]:visible')
  expect(await inputsRota.count()).toBe(0)
  const submit = page.getByRole('button', { name: /^(Solicitar cotação|Escolha um veículo ou serviço|Escolha o veículo|Escolha data e horário da volta)$/ })
  await expect(submit).toBeDisabled()
  await page.getByRole('region', {name: 'Veículos desejados'}).locator('summary').click()
  await page.getByRole('button', { name: /Van compatível/ }).click()
  expect(consultasFrota).toEqual(['regiao-sem-frota', null])
  await expect(page.getByRole('button', { name: /Guia desabilitado/ })).toHaveCount(0)
  await page.getByRole('button', { name: /Guia turístico/ }).click()
  await page.getByRole('region', { name:'Serviços adicionais' }).getByLabel('Pedir um serviço adicional').fill('Cadeirinha')
  await page.locator('input[type=time]:visible').fill('20:00')
  await expect(submit).toBeEnabled()
  const ida = page.getByRole('button', {name: /Escolher data da ida|16 de dez/i})
  await ida.click()
  await page.getByRole('button', {name:'18',exact:true}).click()
  const volta = page.getByRole('region', {name: 'Ida ou ida e volta'})
  await expect(volta).toBeVisible()
  expect((await volta.boundingBox()).y).toBeGreaterThan((await ida.or(page.getByRole('button', { name: /18 de dez/i })).boundingBox()).y)
  await volta.getByRole('checkbox', { name: 'Incluir volta' }).check()
  await expect(volta.getByText('Aeroporto de Jericoacoara (Cruz) → Jericoacoara', { exact: true })).toBeVisible()
  await expect(submit).toBeDisabled()
  await volta.getByRole('button', { name: 'Escolher data da volta' }).click()
  await expect(page.getByRole('button', { name:'17', exact:true })).toBeDisabled()
  await expect(page.getByRole('button', { name:'18', exact:true })).toBeEnabled()
  await page.getByRole('button', { name:'18', exact:true }).click()
  await expect(volta.getByRole('button', { name:'Escolher data da volta' })).toContainText('18/12/2026')
  await volta.getByLabel('Horário da volta').fill('19:00')
  await expect(submit).toBeDisabled()
  await volta.getByRole('button', { name: 'Escolher data da volta' }).click()
  await page.getByRole('button', { name:'19', exact:true }).click()
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect.poll(() => pedidos.length).toBe(1)
  expect(pedidos[0]).toMatchObject({ route_id: rota.id, origin_place_name: rota.origin_name, destination_place_name: rota.destination_name })
  expect(pedidos[0].special_notes).toContain('Veículos desejados: Van compatível')
  expect(pedidos[0].special_notes).toContain('Serviços adicionais: Guia turístico')
  expect(pedidos[0].special_notes).toContain('Serviço opcional solicitado (sujeito a confirmação): Cadeirinha')
  expect(pedidos[0]).toMatchObject({volta_data:'19/12/2026'.split('/').reverse().join('-'),volta_hora:'19:00'})
  expect(caminhos[0]).toBe('/api/transfers/quotes/round-trip')
  expect(pedidos[0].chave_grupo).toMatch(/^[0-9a-f-]{36}$/i)
  await page.getByRole('button', { name: 'Translado personalizado', exact: true }).click()
  await expect(page.locator('.t2026-quote-tag:visible')).toHaveCount(0)
  await expect(inputsRota).toHaveCount(2)
  const veiculosLivres = page.getByRole('region', {name:'Veículos desejados'})
  await veiculosLivres.locator('summary').click()
  await expect(veiculosLivres.getByRole('button', {name:/Helicóptero/})).toHaveCount(0)
  await veiculosLivres.getByRole('button', {name:/Hilux terrestre/}).click()
  await inputsRota.nth(0).fill('Pousada em Jericoacoara')
  await inputsRota.nth(1).fill('Praia do Preá')
  await page.getByRole('region', {name:'Serviços adicionais'}).getByLabel('Pedir um serviço adicional').fill('Bagagem extra')
  await page.locator('input[type=time]:visible').fill('20:00')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect.poll(() => pedidos.length).toBe(2)
  expect(pedidos[1]).toMatchObject({origin_place_name:'Pousada em Jericoacoara',destination_place_name:'Praia do Preá'})
  expect(pedidos[1].route_id).toBeUndefined()
  expect(pedidos[1].special_notes).toContain('Veículos desejados: Hilux terrestre')
  expect(pedidos[1].special_notes).toContain('Bagagem extra')
  expect(pedidos[1].special_notes).not.toContain('Cadeirinha')
})
