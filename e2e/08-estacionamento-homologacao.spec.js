import { test, expect } from '@playwright/test'
import { actors, sites, parkingLifecycleFixture } from './helpers/parking-lifecycle-fixture.mjs'

test.use({serviceWorkers:'block',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})

test('carrinho, aceite por unidade e pagamento de teste sem acesso a serviços externos', async ({page})=>{
  const fixture=await parkingLifecycleFixture()
  const date=new Date(Date.now()+5*86_400_000).toISOString()
  const end=new Date(Date.parse(date)+24*3_600_000).toISOString()
  await page.addInitScript(({customer,token,site,date,end})=>{
    localStorage.setItem('giro_user',JSON.stringify(customer))
    localStorage.setItem('giro_token',token)
    localStorage.setItem('giro_lang','pt')
    localStorage.setItem('turiva_cart_v1',JSON.stringify([{
      id:'park-'+site.id+'-'+date+'-'+end,kind:'parking',lot_id:site.id,name:site.name,lot_name:site.name,
      region_name:'Teste',start_at:date,end_at:end,diarias:1,total:35,vehicle_type:'moto',
      plate:'TST0A00',parking_vehicles:[{vehicle_type:'moto',plate:'TST0A00'}]
    }]))
  },{customer:actors.customer,token:fixture.apiToken('customer'),site:sites.a,date,end})
  await page.route('https://**',route=>route.abort())
  await page.route(url=>['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async route=>{
    const req=route.request()
    const path=new URL(req.url()).pathname
    if (!path.startsWith('/api/parking/')) return route.fulfill({json:[]})
    const actor=req.headers().authorization===('Bearer '+fixture.apiToken('customer'))?'customer':undefined
    const r=await fixture.request(path,{actor,method:req.method(),body:req.postDataJSON()??undefined})
    return route.fulfill({status:r.status,contentType:'application/json',body:await r.text()})
  })
  try {
    await page.goto('/carrinho/')
    await expect(page.getByText(sites.a.name,{exact:true}).first()).toBeVisible()
    await page.getByRole('button',{name:/Solicitar tudo/}).click()
    await expect(page).toHaveURL(/\/minhas-reservas\/?$/)
    expect(fixture.reservations).toHaveLength(1)
    const [r]=fixture.reservations
    expect(r).toMatchObject({lot_id:sites.a.id,user_id:actors.customer.id,total_amount:35,status:'awaiting_partner'})
    const accept=(actor)=>fixture.request('/api/parking/reservations/'+r.id+'/accept',{actor,method:'POST',body:{}})
    expect((await fixture.pay(r.id)).status).toBe(409)
    expect((await accept('ownerB')).status).toBe(403)
    expect(fixture.gateway).toHaveLength(0)
    expect((await accept('ownerA')).status).toBe(200)
    expect((await accept('ownerA')).status).toBe(409)
    expect((await fixture.pay(r.id,'outsider')).status).toBe(404)
    expect(fixture.gateway).toHaveLength(0)
    expect(await (await fixture.pay(r.id)).json()).toMatchObject({ok:true,confirmed:true})
    expect(r.status).toBe('confirmed')
    expect(r.payment_status).toBe('paid')
    expect(await (await fixture.pay(r.id)).json()).toMatchObject({ok:true,already:true})
    expect(fixture.gateway).toEqual([{amount:3500,code:r.code,installments:1}])
    expect(fixture.attempts).toHaveLength(1)
    expect(fixture.rejectedNetwork).toEqual([])
  } finally { await fixture.close() }
})

test('recarregar e reenviar após perda da resposta não duplica nenhum veículo', async ({page})=>{
  const fixture=await parkingLifecycleFixture()
  const start=new Date(Date.now()+5*86_400_000).toISOString()
  const end=new Date(Date.parse(start)+86_400_000).toISOString()
  await page.addInitScript(({customer,token,site,start,end})=>{
    localStorage.setItem('giro_user',JSON.stringify(customer))
    localStorage.setItem('giro_token',token)
    localStorage.setItem('giro_lang','pt')
    if (localStorage.getItem('turiva-park-retry-fixture')) return
    localStorage.setItem('turiva-park-retry-fixture','1')
    localStorage.setItem('turiva_cart_v1',JSON.stringify([{
      id:'park-'+site.id+'-'+start+'-'+end,kind:'parking',lot_id:site.id,name:site.name,lot_name:site.name,
      region_name:'Teste',start_at:start,end_at:end,diarias:1,total:70,vehicle_type:'moto',
      parking_vehicles:[{vehicle_type:'moto',plate:'TST0A00'},{vehicle_type:'moto',plate:'TST0B00'}]
    }]))
  },{customer:actors.customer,token:fixture.apiToken('customer'),site:sites.a,start,end})
  const answers=[]
  await page.route('https://**',route=>route.abort())
  await page.route(url=>['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async route=>{
    const req=route.request()
    const path=new URL(req.url()).pathname
    if (!path.startsWith('/api/parking/')) return route.fulfill({json:[]})
    const actor=req.headers().authorization===('Bearer '+fixture.apiToken('customer'))?'customer':undefined
    const r=await fixture.request(path,{actor,method:req.method(),body:req.postDataJSON()??undefined})
    const responseBody=await r.text()
    if (req.method()==='POST' && path==='/api/parking/reservations') {
      answers.push(r.status)
      if (answers.length===2 && r.status===201) return route.abort('connectionreset')
    }
    return route.fulfill({status:r.status,contentType:'application/json',body:responseBody})
  })
  try {
    await page.goto('/carrinho/')
    await page.getByRole('button',{name:/Solicitar tudo/}).click()
    await expect(page.getByText(/Não foi possível enviar:/).first()).toBeVisible()
    expect(answers).toEqual([201,201])
    expect(fixture.reservations).toHaveLength(2)
    const ids=fixture.reservations.map(row=>row.id)
    await page.reload()
    await page.getByRole('button',{name:/Solicitar tudo/}).click()
    await expect(page).toHaveURL(/\/minhas-reservas\/?$/)
    expect(answers).toEqual([201,201,200,200])
    expect(fixture.reservations.map(row=>row.id)).toEqual(ids)
    expect(fixture.gateway).toHaveLength(0)
    expect(fixture.rejectedNetwork).toEqual([])
  } finally { await fixture.close() }
})
