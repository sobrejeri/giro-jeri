import {test,expect} from '@playwright/test'
import {createSharedTourHomologation,sharedFixtures,sharedNames} from './helpers/shared-tour-homologation.mjs'

const fixtureDir=process.env.PGLITE_FIXTURE_DIR
test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})

test('the operator inbox and alert accept through HTTP over the disposable shared-tour database',async({browser},info)=>{
  test.skip(!fixtureDir||process.env.PLAYWRIGHT_TRANSFER_OPERATOR!=='true','Requires isolated operator app and disposable DB')
  test.setTimeout(55_000)
  const rig=await createSharedTourHomologation(fixtureDir)
  const {db,attempts}=rig
  const contexts=[]
  const endpoint=i=>'/api/operator/bookings/'+sharedFixtures[i]+'/accept'
  const request=(path,{token,body={},method='POST'}={})=>fetch(rig.origin+path,{
    method,headers:{...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},
    ...(method==='POST'?{body:JSON.stringify(body)}:{}),redirect:'error',
  })
  async function operatorPage(i){
    const {user,token}=rig.sessions[i]
    const context=await browser.newContext({...info.project.use,serviceWorkers:'block'})
    contexts.push(context)
    await context.addInitScript(({user,token})=>{
      localStorage.setItem('giro_coop_user',JSON.stringify(user))
      localStorage.setItem('giro_coop_token',token)
    },{user,token})
    await context.route('https://**',route=>route.abort())
    await context.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async route=>{
      const req=route.request(),path=new URL(req.url())
      // Only rewrite the app origin to the dedicated loopback Express server.
      // Do not implement route decisions in the browser interception.
      const reply=await fetch(rig.origin+path.pathname+path.search,{
        method:req.method(),headers:{authorization:req.headers().authorization||'','content-type':'application/json'},
        ...(req.method()==='POST'?{body:req.postData()}:{}),redirect:'error',
      })
      return route.fulfill({status:reply.status,contentType:'application/json',body:await reply.text()})
    })
    const page=await context.newPage()
    await page.goto('http://127.0.0.1:5174/dashboard?tab=novas',{waitUntil:'domcontentloaded'})
    const popup=page.getByRole('alert')
    await expect(popup.getByRole('heading',{name:sharedNames[i]})).toBeVisible()
    if(i===0){
      await popup.getByRole('button',{name:'Recusar',exact:true}).click()
      await expect(popup).toHaveCount(0)
    }
    return page
  }
  try {
    const missing=await request(endpoint(0))
    expect(missing.status).toBe(401)
    expect(missing.headers.get('X-Turiva-Scope')).toBe('fixture-only')
    expect((await request(endpoint(1),{token:rig.sessions[0].token})).status).toBe(404)
    expect((await request(endpoint(0),{token:rig.sessions[0].token,body:{amount:1}})).status).toBe(400)
    expect(attempts).toEqual([])

    const pages=await Promise.all([operatorPage(0),operatorPage(1)])
    await Promise.all([
      pages[0].getByRole('button',{name:'Aceitar',exact:true}).click(),
      pages[1].getByRole('alert').getByRole('button',{name:'Aceitar',exact:true}).click(),
    ])
    await expect.poll(()=>attempts.length).toBe(2)
    expect(attempts.map(x=>x.outcome).sort()).toEqual(['accepted','capacity_exceeded'])
    const win=attempts.find(x=>x.outcome==='accepted').i, lose=1-win
    await expect(pages[win].getByText(win===0?'Reserva aceita! Aguardando o cliente pagar.'
      :'Solicitação aceita! Aguardando o cliente pagar.',{exact:true})).toBeVisible()
    await expect(pages[lose].getByText('Sem vaga para este grupo nesta saída.',{exact:true})).toBeVisible()
    expect((await rig.getBooking(win)).status_commercial).toBe('awaiting_payment')
    expect((await rig.getBooking(win)).operator_id).toBe(rig.sessions[win].user.id)
    expect((await rig.getBooking(lose)).status_commercial).toBe('awaiting_acceptance')
    const orders=await db.query('select amount_cents::int from public.shared_tour_test_checkout')
    expect(orders.rows).toEqual([{amount_cents:7000}])
    expect((await db.query('select count(*)::int as n from public.shared_tour_test_gateway_receipt')).rows[0].n).toBe(0)
    expect((await request(endpoint(win),{token:rig.sessions[win].token})).status).toBe(200)
    expect(attempts.at(-1).outcome).toBe('already_accepted')
    expect((await db.query('select count(*)::int as n from public.shared_tour_test_checkout')).rows[0].n).toBe(1)

    expect(await rig.recordUnpaid(win)).toBe('released_unpaid')
    await pages[lose].getByRole('button',{name:'Aceitar',exact:true}).click()
    await expect(pages[lose].getByText('Reserva aceita! Aguardando o cliente pagar.',{exact:true})).toBeVisible()
    expect((await rig.getBooking(win)).status_commercial).toBe('cancelled')
    expect((await rig.getBooking(lose)).operator_id).toBe(rig.sessions[lose].user.id)
    expect((await rig.getBooking(lose)).status_commercial).toBe('awaiting_payment')
    expect((await db.query('select count(*)::int as n from public.shared_tour_capacity_holds where released_at is null')).rows[0].n).toBe(1)
    expect((await db.query('select count(*)::int as n from public.operational_assignments')).rows[0].n).toBe(0)
  }finally{
    await Promise.all(contexts.map(c=>c.close()))
    await rig.close()
  }
})
