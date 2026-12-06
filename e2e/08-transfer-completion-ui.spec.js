import {test,expect} from '@playwright/test'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {fleetCompletionErrors,managedTransferComplete,managedTransferOwnerPin} from '../packages/api/src/services/transferFleetCompletion.js'

const dir=process.env.PGLITE_FIXTURE_DIR
test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})
const buyer='70000000-0000-4000-8000-000000000001'
const other='70000000-0000-4000-8000-000000000003'
const op='81000000-0000-4000-8000-000000000001'
const d='81000000-0000-4000-8000-000000000013'
const v='81000000-0000-4000-8000-000000000015'
const quote='81000000-0000-4000-8000-000000000192'
const booking='81000000-0000-4000-8000-000000000092'
const operatorUrl='http://127.0.0.1:5174/dashboard'
const path='/minhas-reservas/'+booking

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
  for(const n of [151,152,154,155]){
    const p=readdirSync(join(root,'migrations')).find(f=>f.startsWith(n+'_'))
    await load('migrations/'+p)
  }
  await load('tests/transfer-quote/fleet.sql')
  await db.exec(`
    INSERT INTO public.system_settings VALUES('transfer_fleet_dispatch_enabled','true');
    INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
    SELECT id,tstzrange('2099-01-09 11:00:00+00','2099-01-09 22:00:00+00','[)')
    FROM (VALUES('${d}'::uuid),('${v}'::uuid)) s(id);
    INSERT INTO public.bookings(id,booking_code,user_id,operator_id,service_type,service_id,booking_mode,
      service_date,service_time,people_count,total_amount,status_commercial,status_operational,payment_status)
    VALUES('${booking}','TEST-UI-TRANSFER','${buyer}','${op}','transfer','${quote}','private',
      '2099-01-09','09:00',1,149.50,'paid','awaiting_dispatch','approved');
    INSERT INTO public.transfer_quotes(id,user_id,route_id,status,booking_id)
    VALUES('${quote}','${buyer}','81000000-0000-4000-8000-000000000011','accepted','${booking}');
  `)
  const o=await db.query('select public.dispatch_paid_transfer_fleet($1,$2,$3,$4) as state',[booking,op,d,v])
  expect(o.rows[0].state).toBe('dispatched')
  return db
}

const users={buyer:{id:buyer,full_name:'Cliente de teste',user_type:'tourist',is_active:true},
  other:{id:other,full_name:'Outro cliente de teste',user_type:'tourist',is_active:true},
  operator:{id:op,full_name:'Operador de teste',user_type:'operator',operator_segment:'tours',is_active:true}}

test('tourist and operator screens share the same private completion PIN lifecycle',async({browser},info)=>{
  test.skip(!dir||process.env.PLAYWRIGHT_TRANSFER_OPERATOR!=='true','Requires two local apps and a disposable DB')
  test.setTimeout(60_000)
  const db=await setup()
  const contexts=[]
  const queries=[]
  const changes=[]
  const rpc={rpc:async(name,args)=>{
    const casts={read_managed_transfer_completion_pin:'$1::uuid,$2::uuid',complete_managed_transfer_pin:'$1::uuid,$2::uuid,$3::text'}
    if(!casts[name])throw Error('RPC outside fixture')
    return {data:(await db.query('select public.'+name+'('+casts[name]+') as result',Object.values(args))).rows[0].result}
  }}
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
    await tourist.goto(path,{waitUntil:'domcontentloaded'})
    const pinTitle=tourist.getByText('Código de conclusão',{exact:true})
    await expect(tourist.getByText('TEST-UI-TRANSFER',{exact:true}).first()).toBeVisible()
    await expect(pinTitle).toHaveCount(0)
    await operator.goto(operatorUrl,{waitUntil:'commit'})
    await operator.getByRole('button',{name:'Iniciar',exact:true}).click()
    await operator.getByRole('button',{name:'Iniciar corrida',exact:true}).click()
    await expect(operator.getByRole('button',{name:'Concluir',exact:true})).toBeVisible()
    await tourist.reload({waitUntil:'domcontentloaded'})
    await expect(pinTitle).toBeVisible()
    const digits=await pinTitle.locator('xpath=../..').locator('span.font-mono').allTextContents()
    const pin=digits.join('')
    expect(pin).toMatch(/^\d{4}$/)
    await stranger.goto(path,{waitUntil:'domcontentloaded'})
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
    expect(changes).toEqual(['start','pin_mismatch','completed'])
    const audit=(await db.query(`select b.status_operational,a.completion_secret is null as pin_removed,
      o.assignment_status from public.bookings b join public.transfer_fleet_allocations a on a.booking_id=b.id
      join public.operational_assignments o on o.id=a.assignment_id where b.id=$1::uuid`,[booking])).rows[0]
    expect(audit).toEqual({status_operational:'completed',pin_removed:true,assignment_status:'completed'})

  }finally{
    await Promise.all(contexts.map(c=>c.close()))
    await db.close()
  }
})
