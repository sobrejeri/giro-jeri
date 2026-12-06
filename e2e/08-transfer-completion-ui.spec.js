import {test,expect} from '@playwright/test'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {fleetCompletionErrors,managedTransferComplete,managedTransferOwnerPin} from '../packages/api/src/services/transferFleetCompletion.js'

import {createTransferFleetDispatch,createTransferFleetDispatchOption} from '../packages/api/src/services/transferFleetDispatch.js'

const dir=process.env.PGLITE_FIXTURE_DIR
test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})
const buyer='70000000-0000-4000-8000-000000000001'
const other='70000000-0000-4000-8000-000000000003'
const op='81000000-0000-4000-8000-000000000001'
const d='81000000-0000-4000-8000-000000000013'
const v='81000000-0000-4000-8000-000000000015'
const quote='81000000-0000-4000-8000-000000000192'
let booking
const operatorUrl='http://127.0.0.1:5174/dashboard'
const bookingPath=()=>'/minhas-reservas/'+booking

async function setup(){
  const root=join(process.cwd(),'supabase')
  const req=createRequire(join(dir,'package.json'))
  const {PGlite}=req('@electric-sql/pglite')
  const {btree_gist}=req('@electric-sql/pglite/contrib/btree_gist')
  const db=await PGlite.create({extensions:{btree_gist}})
  const load=p=>db.exec(readFileSync(join(root,p),'utf8'))
  await load('tests/transfer-quote/schema.sql')
  await db.exec("SET turiva_transfers.fixture='on'")
  await load('tests/transfer-quote/seed.sql')
  for(const n of [150,151,152,154,155,156,157,158,159,160,163]){
    const p=readdirSync(join(root,'migrations')).find(f=>f.startsWith(n+'_'))
    await load('migrations/'+p)
  }
  await load('tests/transfer-quote/fleet.sql')
  await db.exec(`
    INSERT INTO public.system_settings VALUES('transfer_fleet_dispatch_enabled','true'),
      ('transfer_quote_fleet_hold_enabled','true'),('transfer_fleet_pix_window_test_enabled','true'),
      ('transfer_fleet_pix_test_collector_id','500000')
    ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value;
    INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
    SELECT id,tstzrange('2099-01-09 11:00:00+00','2099-01-09 22:00:00+00','[)')
    FROM (VALUES('${d}'::uuid),('${v}'::uuid)) s(id);
    UPDATE public.users SET full_name='Motorista de teste'
    WHERE id=(SELECT driver_user_id FROM public.transfer_fleet_resources WHERE id='${d}');
    INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
      quoted_price,people_count,quoted_by_user_id)
    VALUES('${quote}','${buyer}','81000000-0000-4000-8000-000000000011','quoted',clock_timestamp()+interval '1 day',
      '2099-01-09','09:00',149.50,1,'${op}');
    INSERT INTO public.transfer_quote_fleet_candidates VALUES('${quote}','${d}','${v}');
  `)
  booking=(await db.query("select public.accept_transfer_quote_with_hold($1,$2,$3,$4)->>'booking_id' as id",[quote,buyer,d,v])).rows[0].id
  expect(booking).toBeTruthy()
  const key=(await db.query("select public.plan_transfer_fleet_pix_window($1,$2)->>'request_key' as key",[booking,buyer])).rows[0].key
  expect(key).toBeTruthy()
  expect((await db.query("select public.arm_transfer_pix_agenda($1,$2) as state",[booking,buyer])).rows[0].state).toBe('armed')
  expect((await db.query("select public.bind_transfer_pix_agenda($1,$2,'555026') as state",[booking,key])).rows[0].state).toBe('bound')
  await db.query("update public.bookings set booking_code='TEST-UI-TRANSFER',status_commercial='paid',payment_status='approved',status_operational='awaiting_dispatch' where id=$1",[booking])
  return db
}

const users={buyer:{id:buyer,full_name:'Cliente de teste',user_type:'tourist',is_active:true},
  other:{id:other,full_name:'Outro cliente de teste',user_type:'tourist',is_active:true},
  operator:{id:op,full_name:'Operador de teste',user_type:'operator',operator_segment:'tours',is_active:true}}

test('operator dispatches the paid calendar pair then completes with the tourist PIN',async({browser},info)=>{
  test.skip(!dir||process.env.PLAYWRIGHT_TRANSFER_OPERATOR!=='true','Requires two local apps and a disposable DB')
  test.setTimeout(60_000)
  const db=await setup()
  const contexts=[]
  const queries=[]
  const changes=[]
  const rpc={rpc:async(name,args)=>{
    const casts={read_transfer_fleet_dispatch_option:'$1::uuid,$2::uuid',dispatch_paid_transfer_fleet:'$1::uuid,$2::uuid,$3::uuid,$4::uuid',read_managed_transfer_completion_pin:'$1::uuid,$2::uuid',complete_managed_transfer_pin:'$1::uuid,$2::uuid,$3::text'}
    if(!casts[name])throw Error('RPC outside fixture')
    return {data:(await db.query('select public.'+name+'('+casts[name]+') as result',Object.values(args))).rows[0].result}
  }}
  const env=()=>({TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED:'true'})
  const getOption=createTransferFleetDispatchOption({db:rpc,env})
  const confirmDispatch=createTransferFleetDispatch({db:rpc,env})
  const bookingFor=async u=>{
    const x=(await db.query('select * from public.bookings where id=$1::uuid',[booking])).rows[0]
    delete x.completion_pin
    // PostgREST sends DATE as YYYY-MM-DD, unlike the embedded DB driver.
    x.service_date=x.service_date instanceof Date ? x.service_date.toISOString().slice(0,10) : String(x.service_date).slice(0,10)
    const os=(await db.query('select id,booking_id,real_vehicle_text,assignment_status from public.operational_assignments where booking_id=$1::uuid',[booking])).rows
    if(u.user_type==='tourist'){
      const pin=await managedTransferOwnerPin(rpc,booking,u.id)
      if(pin.pin)x.completion_pin=pin.pin
    }
    return {...x,users:{full_name:users.buyer.full_name},operational_assignments:os}
  }
  async function session(name){
    const u=users[name]
    const context=await browser.newContext({...info.project.use,serviceWorkers:'block',baseURL:info.project.use.baseURL})
    contexts.push(context)
    await context.addInitScript(({u,name})=>{
      const prefix=name==='operator'?'giro_coop_':'giro_'
      localStorage.setItem(prefix+'user',JSON.stringify(u))
      localStorage.setItem(prefix+'token','fixture-'+name)
    },{u,name})
    await context.route('https://**',r=>r.abort())
    await context.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async r=>{
      const p=new URL(r.request().url()).pathname
      const identity=r.request().headers().authorization==='Bearer fixture-'+name?u:null
      const json=(value,status=200)=>r.fulfill({status,json:value})
      if(!identity)return json({error:'Autenticação necessária'},401)
      if(p==='/api/auth/me'||p==='/api/operator/profile')return json({user:u,...u})
      if(p==='/api/bookings/'+booking){
        if(u.id!==buyer)return json({error:'Reserva não encontrada'},404)
        const x=await bookingFor(u);queries.push([name,Boolean(x.completion_pin)])
        return json(x)
      }
      if(p==='/api/admin/operational'){
        if(u.id!==op)return json({error:'Sem permissão'},403)
        const x=await bookingFor(u);queries.push([name,Boolean(x.completion_pin)])
        return json({columns:{technical:[x]},cancelled:[]})
      }
      if(p==='/api/admin/operational/'+booking+'/fleet-dispatch'){
        const post=r.request().method()==='POST'
        let status=200
        if(post)changes.push('dispatch')
        return (post?confirmDispatch:getOption)({user:identity,params:{id:booking},body:post?r.request().postDataJSON():null},{
          set(){},status(code){status=code;return this},json(value){return json(value,status)}
        })
      }
      if(p==='/api/admin/operational/'+booking+'/assign'||p.includes('/os-')){
        changes.push('unexpected_legacy_write')
        return json({error:'Legacy write forbidden in fixture'},409)
      }
      if(p==='/api/operator/bookings/'+booking+'/start'){
        if(u.id!==op)return json({error:'Sem permissão'},403)
        changes.push('start')
        await db.query("update public.bookings set status_operational='in_progress' where id=$1::uuid and operator_id=$2::uuid",[booking,u.id])
        return json({ok:true})
      }
      if(p==='/api/operator/bookings/'+booking+'/complete'){
        if(u.id!==op)return json({error:'Sem permissão'},403)
        const result=await managedTransferComplete(rpc,booking,u.id,r.request().postDataJSON()?.pin??null)
        changes.push(result)
        if(fleetCompletionErrors[result]){
          const [status,error]=fleetCompletionErrors[result]
          return json({error},status)
        }
        return json({ok:true})
      }
      if(/executores|quotes|regions|vehicles|bookings/.test(p))return json([])
      return json({})
    })
    const page=await context.newPage()
    page.setDefaultTimeout(12500)
    page.setDefaultNavigationTimeout(12000)
    return page
  }
  try{
    const tourist=await session('buyer'), operator=await session('operator'), stranger=await session('other')
    await tourist.goto(bookingPath(),{waitUntil:'domcontentloaded'})
    const pinTitle=tourist.getByText('Código de conclusão',{exact:true})
    await expect(tourist.getByText('TEST-UI-TRANSFER',{exact:true}).first()).toBeVisible()
    await expect(pinTitle).toHaveCount(0)
    await operator.goto(operatorUrl,{waitUntil:'commit'})
    await operator.getByRole('button',{name:'Despachar',exact:true}).click()
    await expect(operator.getByText('Esta reserva precisa de revisão antes do despacho.')).toBeVisible()
    await expect(operator.getByRole('button',{name:'Confirmar despacho'})).toHaveCount(0)
    expect(changes).toEqual([])
    const paid=await db.query("select public.settle_transfer_pix_agenda($1,'555026','verified_paid',clock_timestamp()) as state",[booking])
    expect(paid.rows[0].state).toBe('verified_paid')
    await operator.getByRole('button',{name:'Consultar novamente'}).click()
    await expect(operator.getByText('Motorista de teste',{exact:true})).toBeVisible()
    await expect(operator.getByText(/lugares/)).toBeVisible()
    await operator.getByRole('button',{name:'Confirmar despacho'}).click()
    await operator.getByRole('button',{name:'Iniciar',exact:true}).click()
    await operator.getByRole('button',{name:'Iniciar corrida',exact:true}).click()
    await expect(operator.getByRole('button',{name:'Concluir',exact:true})).toBeVisible()
    await tourist.reload({waitUntil:'domcontentloaded'})
    await expect(pinTitle).toBeVisible()
    const digits=await pinTitle.locator('xpath=../..').locator('span.font-mono').allTextContents()
    const pin=digits.join('')
    expect(pin).toMatch(/^\d{4}$/)
    await stranger.goto(bookingPath(),{waitUntil:'domcontentloaded'})
    await expect(stranger.getByText('Reserva não encontrada',{exact:false}).first()).toBeVisible()
    await expect(stranger.getByText('Código de conclusão',{exact:true})).toHaveCount(0)
    await operator.getByRole('button',{name:'Concluir',exact:true}).click()
    const codeField=operator.getByPlaceholder('0000')
    const confirm=operator.getByRole('button',{name:'Confirmar e concluir'})
    await expect(codeField).toHaveValue('')
    await expect(confirm).toBeDisabled()
    await codeField.fill(pin==='1000'?'1001':'1000')
    await confirm.click()
    await expect(operator.getByText('PIN incorreto. Confirme o código com o cliente.')).toBeVisible()
    await codeField.fill(pin)
    await confirm.click()
    await expect(operator.getByText('Corrida concluída!',{exact:false})).toBeVisible()
    await tourist.reload({waitUntil:'domcontentloaded'})
    await expect(tourist.getByText('Finalizada',{exact:false}).first()).toBeVisible()
    await expect(pinTitle).toHaveCount(0)
    expect(queries.some(([role,has])=>role==='buyer'&&has)).toBe(true)
    expect(queries.filter(([role,has])=>role!=='buyer'&&has)).toEqual([])
    expect(changes).toEqual(['dispatch','start','pin_mismatch','completed'])
    const audit=(await db.query(`select b.status_operational,a.completion_secret is null as pin_removed,
      o.assignment_status from public.bookings b join public.transfer_fleet_allocations a on a.booking_id=b.id
      join public.operational_assignments o on o.id=a.assignment_id where b.id=$1::uuid`,[booking])).rows[0]
    expect(audit).toEqual({status_operational:'completed',pin_removed:true,assignment_status:'completed'})

  }finally{
    await Promise.all(contexts.map(c=>c.close()))
    await db.close()
  }
})
