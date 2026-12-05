import { test, expect } from '@playwright/test'
import { actors, sites, parkingLifecycleFixture } from '../e2e/helpers/parking-lifecycle-fixture.mjs'

test.use({ launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} })

test('entrada e saída pelas telas de turista e operador com cobrança e PIN fictícios',async ({page:operator,context})=>{
  const rig=await parkingLifecycleFixture()
  const client=await context.newPage()
  const actorFor=Object.keys(actors).reduce((m,k)=>({...m,['Bearer '+rig.apiToken(k)]:k}),{})
  await context.route('**/*',async route=>{
    const req=route.request()
    const url=new URL(req.url())
    if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (!url.pathname.startsWith('/api/parking/')) {
      const who=actorFor[req.headers().authorization]
      return route.fulfill({json:url.pathname==='/api/auth/me'&&who ? {user:actors[who]}:{data:[]}})
    }
    const resp=await rig.request(url.pathname+url.search,{actor:actorFor[req.headers().authorization],
      method:req.method(),body:req.postDataJSON()??undefined})
    return route.fulfill({status:resp.status,contentType:'application/json',body:await resp.text()})
  })
  await client.addInitScript(({user,token})=>{
    localStorage.setItem('giro_user',JSON.stringify(user))
    localStorage.setItem('giro_token',token)
    localStorage.setItem('giro_lang','pt')
  },{user:actors.customer,token:rig.apiToken('customer')})
  await operator.addInitScript(({user,token})=>{
    localStorage.setItem('giro_coop_user',JSON.stringify(user))
    localStorage.setItem('giro_coop_token',token)
  },{user:{...actors.ownerA,operator_segment:'parking'},token:rig.apiToken('ownerA')})

  try {
    const start_at=new Date(Date.now()-3600000).toISOString()
    const end_at=new Date(Date.now()+23*3600000).toISOString()
    const created=await rig.request('/api/parking/reservations',{actor:'customer',method:'POST',
      body:{lot_id:sites.a.id,start_at,end_at,vehicle_type:'moto',plate:'TST0A00'}})
    expect(created.status).toBe(201)
    const {id}=await created.json()
    const detailPath='http://localhost:5173/estacionamento/reserva/'+id
    await client.goto(detailPath)
    await expect(client.getByText('Aguardando o estacionamento',{exact:true}).first()).toBeVisible()

    // The gateway and database are simulated; the authenticated Express routes are real.
    expect((await rig.request('/api/parking/reservations/'+id+'/accept',{actor:'ownerA',method:'POST',body:{}})).status).toBe(200)
    expect((await rig.pay(id)).status).toBe(200)
    await client.reload()
    await expect(client.getByText(/Reserva confirmada/)).toBeVisible()

    await operator.goto('/estacionamento/patio')
    await operator.getByRole('button',{name:'Dar entrada',exact:true}).click()
    await expect.poll(()=>rig.reservations[0]?.status).toBe('in_lot')
    await client.reload()
    await expect(client.getByText('Veículo no pátio',{exact:true})).toBeVisible()
    await client.getByRole('button',{name:'Pedir retirada',exact:true}).click()
    await expect(client.getByRole('heading',{name:'PIN de retirada'})).toBeVisible()
    const pin=(await client.getByText(/^\d{6}$/).innerText()).trim()
    expect(rig.withdrawals[0]?.pin_hash).not.toBe(pin)

    await operator.getByRole('button',{name:'Retirada',exact:true}).click()
    await operator.getByRole('button',{name:'Liberar saída',exact:true}).and(operator.locator('button:enabled')).click()
    const input=operator.getByPlaceholder('PIN (6 dígitos)',{exact:true})
    await input.fill(pin==='000000'?'111111':'000000')
    await operator.getByRole('button',{name:'Confirmar saída',exact:true}).click()
    await expect(operator.getByText(/PIN inválido/)).toBeVisible()
    expect(rig.reservations[0]?.status).toBe('withdrawal_requested')
    await input.fill(pin)
    await operator.getByRole('button',{name:'Confirmar saída',exact:true}).click()
    await expect.poll(()=>rig.reservations[0]?.status).toBe('completed')
    expect(rig.withdrawals[0]?.status).toBe('consumed')
    expect(rig.stays[0]?.exited_at).toBeTruthy()

    await expect(client.getByText('Estadia concluída',{exact:true})).toBeVisible({timeout:15000})
    await expect(client.getByRole('heading',{name:'PIN de retirada'})).toHaveCount(0)
    await expect(client.getByRole('button',{name:'Pedir retirada',exact:true})).toHaveCount(0)
    expect(rig.gateway).toHaveLength(1)
    expect(rig.pixGateway).toHaveLength(0)
    expect(rig.rejectedNetwork).toEqual([])
  } finally { await client.close(); await rig.close() }
})
