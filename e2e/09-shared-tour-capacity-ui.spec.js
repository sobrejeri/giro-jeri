import {test,expect} from '@playwright/test'
import {createSharedTourCapacityPreview} from '../packages/api/src/services/sharedTourCapacityPreview.js'

test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})
const id=n=>'87000000-0000-4000-8000-'+String(n).padStart(12,'0')
const user={id:id(1),full_name:'Operador teste',user_type:'operator',operator_segment:'tours',is_active:true}
test('Novas consulta a lotação sem aceitar nem bloquear a reserva',async({page})=>{
  test.skip(process.env.PLAYWRIGHT_TRANSFER_OPERATOR!=='true','Requires isolated operator app')
  const base={service_type:'tour',booking_mode:'shared',service_date:'2099-03-01',service_time:'09:00:00',
    schedule_id:id(10),region_id:id(11),service_id:id(12),people_count:2,total_amount:70,status_commercial:'awaiting_acceptance',
    payment_status:'pending',operator_id:null,created_at:'2099-02-26T11:00:00-03:00',acceptance_expires_at:'2099-02-28T12:00:00-03:00'}
  const items=[
    {...base,id:id(2),booking_code:'QA-COM-LOTACAO',service_name:'Passeio com lotação',shared_capacity_preview:true},
    {...base,id:id(3),booking_code:'QA-SEM-LOTACAO',service_name:'Passeio sem lotação',service_date:'2099-03-02',shared_capacity_preview:true},
    {...base,id:id(4),booking_code:'QA-CONSULTA-DESLIGADA',service_name:'Passeio sem consulta'},
  ]
  const changes=[]
  const preview=createSharedTourCapacityPreview({
    env:()=>({TURIVA_SHARED_TOUR_CAPACITY_PREVIEW:'true'}),
    now:()=>Date.parse('2099-02-28T11:00:00-03:00'),
    mayAccept:async()=>true,
    db:{from(table){
      const predicates={}
      const q={select:()=>q,eq:(k,v)=>{predicates[k]=v;return q},maybeSingle:async()=>{
        if(table==='bookings')return {data:items.find(b=>b.id===predicates.id)}
        if(table==='tour_schedules')return {data:{is_active:true,tours:{is_active:true},region_id:base.region_id,
          departure_time:base.service_time,active_weekdays:[0,1,2,3,4,5,6]}}
        if(table==='services_availability')return {data:predicates.avail_date===base.service_date
          ?{total_capacity:8,used_capacity:6,is_blocked:false}:null}
        throw new Error('Unexpected table')
      }}
      return q
    }},
  })
  await page.addInitScript(u=>{
    localStorage.setItem('giro_coop_user',JSON.stringify(u))
    localStorage.setItem('giro_coop_token','capacity-fixture')
  },user)
  await page.route('https://**',r=>r.abort())
  await page.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async route=>{
    const request=route.request(),path=new URL(request.url()).pathname
    const json=(data,status=200)=>route.fulfill({json:data,status})
    if(request.method()!=='GET'){changes.push(path);return json({error:'Unexpected mutation'},409)}
    if(request.headers().authorization!=='Bearer capacity-fixture') return json({error:'Not signed in'},401)
    if(path==='/api/auth/me'||path==='/api/operator/profile')return json({user,...user})
    if(path==='/api/operator/bookings')return json({pending:items,mine:[]})
    if(path==='/api/admin/operational')return json({columns:{},cancelled:[]})
    const match=/^\/api\/operator\/bookings\/([^/]+)\/shared-capacity$/.exec(path)
    if(match){
      let status=200
      return preview({params:{id:match[1]},user},{set(){},status(n){status=n;return this},json(data){return json(data,status)}})
    }
    return json([])
  })
  await page.goto('http://127.0.0.1:5174/dashboard?tab=novas',{waitUntil:'domcontentloaded'})
  await expect(page.getByText('Passeio sem consulta',{exact:true})).toBeVisible()
  const popup=page.getByRole('alert')
  await expect(popup.getByRole('heading',{name:'Passeio com lotação'})).toBeVisible()
  await popup.getByRole('button',{name:'Consultar lotação'}).click()
  await expect(popup.getByText('Nenhuma vaga foi bloqueada',{exact:false})).toBeVisible()
  for(const item of items){
    await expect(popup.getByRole('heading',{name:item.service_name})).toBeVisible()
    await popup.getByRole('button',{name:'Recusar',exact:true}).click()
  }
  await expect(popup).toHaveCount(0)
  const consult=page.getByRole('button',{name:'Consultar lotação'})
  await expect(consult).toHaveCount(2)
  const check=async (booking,expected)=>{
    const request=page.waitForResponse(r=>r.url().endsWith('/'+booking+'/shared-capacity'))
    await page.getByText(items.find(b=>b.id===booking).service_name,{exact:true})
      .locator('xpath=..').getByRole('button',{name:'Consultar lotação'}).click()
    await request
    await expect(page.getByText(expected,{exact:false})).toBeVisible()
  }
  await check(id(2),'Nenhuma vaga foi bloqueada')
  await check(id(3),'Sem lotação registrada para esta saída')
  await expect(page.getByRole('button',{name:'Aceitar',exact:true})).toHaveCount(3)
  expect(changes).toEqual([])
})
