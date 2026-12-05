import { test, expect, devices } from '@playwright/test'

const lots = [
  { id: '00000000-0000-4000-8000-0000000000a1', name: 'Vagas Teste A', spots: { carro: 4, moto: 0 }, prices: { carro: 55, moto: 20 } },
  { id: '00000000-0000-4000-8000-0000000000b2', name: 'Vagas Teste B', spots: { carro: 0, moto: 2 }, prices: { carro: 65, moto: 35 } },
].map(lot => ({
  ...lot, photos: [], region_name: 'Jericoacoara', opening_hours: { is_24h: true },
  tariffs: Object.entries(lot.prices).map(([vehicle_type, price_per_unit]) => ({ vehicle_type, price_per_unit })),
}))

async function mockParking(page) {
  const quoted = []
  const unexpectedWrites = []
  await page.clock.setFixedTime(new Date('2026-12-05T15:00:00Z'))
  await page.addInitScript(() => { localStorage.setItem('i18nextLng','pt') })
  await page.route('https://**', route => route.abort())
  await page.route(url => ['127.0.0.1','localhost'].includes(url.hostname) && url.pathname.startsWith('/api/'), route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/parking/lots') return route.fulfill({ json: { data: lots } })
    const lot = lots.find(x => path === '/api/parking/lots/' + x.id)
    if (lot) return route.fulfill({ json: lot })
    if (path === '/api/parking/quote' && request.method()==='POST') {
      const body=request.postDataJSON()
      const selected=lots.find(x=>x.id===body.lot_id)
      if (!selected || !(body.vehicle_type in selected.spots)) return route.fulfill({ status:422, json:{} })
      quoted.push(body)
      const n=selected.spots[body.vehicle_type]
      return route.fulfill({ json:{ diarias:1, total:selected.prices[body.vehicle_type], surcharge:0,
        disponibilidade:{ disponivel:n, tem_vaga:n>0 }, capacity_scope:'vehicle_type' } })
    }
    if (request.method() !== 'GET') {
      unexpectedWrites.push(path)
      return route.fulfill({status:403,json:{error:'No writes in fixtures'}})
    }
    return route.fulfill({ json:[] })
  })
  return { quoted, unexpectedWrites }
}

test.use({serviceWorkers:'block',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})

for (const [name,device] of [['celular',devices['Pixel 5']],['desktop',devices['Desktop Chrome']]]) {
  const desktop=name==='desktop'
  test.describe('Estacionamento no '+name,()=>{
    test.use({viewport:device.viewport,isMobile:device.isMobile,hasTouch:device.hasTouch,userAgent:device.userAgent})
    async function selectLot(page,lot) {
      await page.goto('/estacionamento/')
      if (desktop) await page.getByRole('heading',{name:lot.name,exact:true}).click()
      else await page.getByRole('button',{name:new RegExp(lot.name)}).click()
      await page.getByText('Moto',{exact:false}).first().waitFor()
    }
    async function dates(page) {
      await page.getByRole('button',{name:'Entrada',exact:true}).click()
      await page.getByRole('button',{name:'10',exact:true}).click()
      await page.getByRole('button',{name:'Saída',exact:true}).click()
      await page.getByRole('button',{name:'11',exact:true}).click()
    }
    async function addMoto(page) {
      await page.getByRole('button',{name:'+',exact:true}).nth(1).click()
      await page.getByPlaceholder(/Placa/).fill('TST0A00')
    }

    test('não oferece moto sem estoque mesmo quando há vaga de carro',async ({page})=>{
      const {quoted,unexpectedWrites}=await mockParking(page)
      await selectLot(page,lots[0])
      await dates(page)
      await addMoto(page)
      await expect(page.getByText(/1 veículo\(s\)/)).toBeVisible()
      await expect(page.getByRole('button',{name:/Adicionar ao carrinho/})).toBeDisabled()
      expect(quoted.filter(p=>p.vehicle_type==='moto')).toEqual([expect.objectContaining({lot_id:lots[0].id})])
      expect(unexpectedWrites).toEqual([])
    })

    test('usa vaga e tarifa de moto da unidade B e preserva o ID no carrinho',async ({page})=>{
      const {quoted,unexpectedWrites}=await mockParking(page)
      await selectLot(page,lots[1])
      await dates(page)
      await addMoto(page)
      const add=page.getByRole('button',{name:/Adicionar ao carrinho/})
      await expect(add).toBeEnabled()
      await expect(add).toContainText('R$ 35,00')
      await add.click()
      await expect(page).toHaveURL(/\/carrinho\/?$/)
      await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('turiva_cart_v1')||'[]'))).toEqual([
        expect.objectContaining({lot_id:lots[1].id,total:35,parking_vehicles:[{vehicle_type:'moto',plate:'TST0A00'}]}),
      ])
      expect(quoted.filter(p=>p.vehicle_type==='moto')).toEqual([expect.objectContaining({lot_id:lots[1].id})])
      expect(unexpectedWrites).toEqual([])
    })
  })
}
