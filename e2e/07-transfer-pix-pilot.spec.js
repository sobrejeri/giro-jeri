import {test,expect} from '@playwright/test'
import {readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {createPrivateTransferPixPilotAccess} from '../packages/api/src/services/privateTransferPixPilotAccess.js'
import {issuePrivateTransferPixPilot,confirmPrivateTransferPixPilot} from '../packages/api/src/services/privateTransferPixPilotIssuance.js'
import {encodePrivatePixQr} from '../packages/api/src/services/parking/pilotPixQr.js'

test.use({serviceWorkers:'block',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})
const dir=process.env.PGLITE_FIXTURE_DIR
const root=join(process.cwd(),'supabase')
const buyer='70000000-0000-4000-8000-000000000001'
const other='70000000-0000-4000-8000-000000000003'
const op='81000000-0000-4000-8000-000000000001'
const d='81000000-0000-4000-8000-000000000013'
const v='81000000-0000-4000-8000-000000000015'
const quote='81000000-0000-4000-8000-000000000196'
const collector='500000'
const payer={id:buyer,email:'private-pilot@example.test',document_number:'01010101010'}
const user=id=>({id,user_type:'tourist',is_active:true})
const registrations = {
  read_private_transfer_pix_pilot_preview: ['uuid','uuid','text'],
  claim_private_transfer_pix_pilot:['uuid','uuid','text'],
  bind_transfer_pix_agenda:['uuid','uuid','text'],
  read_private_transfer_pix_pilot_attempt:['uuid','uuid'],
  settle_transfer_pix_agenda:['uuid','text','text','timestamptz'],
}

async function setup(){
  const req=createRequire(join(dir,'package.json'))
  const {PGlite}=req('@electric-sql/pglite')
  const {btree_gist}=req('@electric-sql/pglite/contrib/btree_gist')
  const database=await PGlite.create({extensions:{btree_gist}})
  const load=p=>database.exec(readFileSync(join(root,p),'utf8'))
  await load('tests/transfer-quote/schema.sql')
  for(const n of [150,151,152,154,155,156,157,158,159,160,161,162]){
    const p=readdirSync(join(root,'migrations')).find(f=>f.startsWith(n+'_'))
    await load('migrations/'+p)
  }
  await database.exec("SET turiva_transfers.fixture='on'; CREATE TABLE public.payments(booking_id uuid NOT NULL)")
  await load('tests/transfer-quote/seed.sql')
  await load('tests/transfer-quote/fleet.sql')
  await database.exec(`
    INSERT INTO public.system_settings VALUES
      ('transfer_quote_fleet_hold_enabled','true'),('private_transfer_pix_pilot_enabled','true');
    INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
      SELECT id,tstzrange('2099-01-08 11:00:00+00','2099-01-08 22:00:00+00','[)')
      FROM (VALUES('${d}'::uuid),('${v}'::uuid)) s(id);
    INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
       quoted_price,people_count,quoted_by_user_id) VALUES('${quote}','${buyer}','81000000-0000-4000-8000-000000000011',
       'quoted',clock_timestamp()+interval '1 day','2099-01-08','09:00',1,1,'${op}');
    INSERT INTO public.transfer_quote_fleet_candidates VALUES('${quote}','${d}','${v}');
  `)
  const acceptance=(await database.query('select public.accept_transfer_quote_with_hold($1::uuid,$2::uuid,$3::uuid,$4::uuid) a',
    [quote,buyer,d,v])).rows[0].a
  expect(acceptance.state).toBe('accepted')
  const booking=acceptance.booking_id
  const cutoff=new Date(Date.now()+45*60_000).toISOString()
  await database.query(`INSERT INTO public.transfer_private_pix_pilot(slot,booking_id,buyer_id,operator_id,collector_id,authorized_at,authorized_until)
     VALUES('r1-transfer-v1',$1::uuid,$2::uuid,$3::uuid,$4,clock_timestamp(),$5::timestamptz)`,[booking,buyer,op,collector,cutoff])
  return {database,booking,cutoff}
}

test('private transfer Pix: accept, issue once, recover QR, verify payment, never dispatch',async({page,context})=>{
  test.skip(!dir,'Requires the disposable PostgreSQL fixture; never uses a remote database')
  test.setTimeout(60_000)
  const {database,booking,cutoff}=await setup()
  try{
    const db={rpc:async(name,args)=>{
      if(!registrations[name])throw Error('Unexpected fixture RPC '+name)
      const cast=registrations[name].map((type,i)=>'$'+(i+1)+'::'+type).join(',')
      return {data:(await database.query('select public.'+name+'('+cast+') outcome',Object.values(args))).rows[0].outcome}
    },from:()=>({select:()=>({eq:(_k,v)=>({maybeSingle:async()=>({data:v===buyer?payer:null})})})})}
    let receipt, paid=false, posts=0, rechecks=0
    const reply=data=>({ok:true,json:async()=>data})
    const gateway=async(url,options)=>{
      if(url.endsWith('/users/me'))return reply({id:collector,site_id:'MLB',tags:[]})
      if(url.endsWith('/payment_methods'))return reply([{id:'pix',status:'active'}])
      if(options.method==='POST'){
        expect(++posts).toBe(1)
        const body=JSON.parse(options.body)
        expect(body.transaction_amount).toBe(1);expect(options.headers['X-Idempotency-Key']).toBeTruthy()
        receipt={id:123400,collector_id:collector,external_reference:body.external_reference,live_mode:true,
          payment_method_id:'pix',currency_id:'BRL',transaction_amount:1,transaction_amount_refunded:0,refunds:[],
          date_created:new Date().toISOString(),date_of_expiration:body.date_of_expiration,
          point_of_interaction:{transaction_data:{qr_code:'000201TURIVA-INTEGRATION-FIXTURE'}}}
        return reply(receipt)
      }
      rechecks++
      const updated=new Date().toISOString()
      return reply({...receipt,status:paid?'approved':'pending',status_detail:paid?'accredited':'pending_waiting_transfer',
        date_approved:paid?updated:null,date_last_updated:updated})
    }
    const env=()=>({TURIVA_TRANSFER_PIX_PRIVATE_PILOT:'true',TURIVA_TRANSFER_PIX_PILOT_ISSUE:'true',
      TURIVA_TRANSFER_PIX_PILOT_CHECK:'true',TURIVA_TRANSFER_PIX_PILOT_BOOKING_ID:booking,TURIVA_TRANSFER_PIX_PILOT_BUYER_ID:buyer,
      TURIVA_TRANSFER_PIX_PILOT_COLLECTOR_ID:collector,TURIVA_TRANSFER_PIX_PILOT_ENDS_AT:cutoff,MERCADO_PAGO_ACCESS_TOKEN:'APP_USR-fixture'})
    const deps={db,env,encodeQr:encodePrivatePixQr,issue:args=>issuePrivateTransferPixPilot({...args,fetchFn:gateway}),
      check:args=>confirmPrivateTransferPixPilot({...args,fetchFn:gateway})}
    const route='/piloto-transfer-pix/'+booking
    await context.route('https://**',r=>r.abort())
    await context.route(url=>['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async r=>{
      const req=r.request(), path=new URL(req.url()).pathname
      // Backend novo, com sinal externo desligado para esta reserva privada.
      if(path==='/api/bookings/'+booking+'/sinal-externo' && req.method()==='GET')
        return r.fulfill({json:{estado:'indisponivel'}})
      if(!path.startsWith('/api/private-transfer-pix/'))return r.fulfill({json:{}})
      const token=req.headers().authorization?.replace(/^Bearer /,'')
      if(!['fixture-buyer','fixture-other'].includes(token))return r.fulfill({status:401,json:{error:'Autenticação necessária'}})
      const who=token==='fixture-buyer'?buyer:other
      const [, , , bookingId, endpoint]=path.split('/')
      const res={code:200,headers:{},set(k,x){this.headers[k]=x;return this},status(c){this.code=c;return this},json(b){this.body=b;return this}}
      await createPrivateTransferPixPilotAccess(deps,endpoint||'preview')({
        params:{id:bookingId},body:req.method()==='POST'?req.postDataJSON():undefined,user:user(who),query:{},
      },res)
      return r.fulfill({status:res.code,headers:res.headers,json:res.body})
    })
    await page.goto(route)
    await expect(page).toHaveURL(/\/login/)
    await page.evaluate(({u})=>{localStorage.setItem('giro_user',JSON.stringify(u));localStorage.setItem('giro_token','fixture-other')},{u:user(other)})
    await page.goto(route)
    await expect(page.getByText('Este piloto privado está indisponível para esta conta.')).toBeVisible()
    expect(posts).toBe(0)

    await page.evaluate(({u})=>{localStorage.setItem('giro_user',JSON.stringify(u));localStorage.setItem('giro_token','fixture-buyer')},{u:user(buyer)})
    const directPath='/piloto-transfer-pix/?reserva='+booking
    await page.goto(directPath)
    await expect(page.getByRole('heading',{name:'Pix de teste do transfer'})).toBeVisible()
    expect(posts).toBe(0)
    await page.addInitScript(({id})=>{
      if(location.pathname==='/checkout/pagamento') history.replaceState({usr:{
        existing_booking_id:id,service_type:'transfer',booking_mode:'private',total_price:1,
      }},'')
    },{id:booking})
    await page.goto('/checkout/pagamento')
    await expect(page).toHaveURL(new RegExp('/piloto-transfer-pix/\\?reserva='+booking+'$'))
    await expect(page.getByRole('heading',{name:'Pix de teste do transfer'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Gerar Pix de R$ 1'})).toBeEnabled()
    expect(posts).toBe(0)
    await page.getByRole('button',{name:'Gerar Pix de R$ 1'}).click()
    await expect(page.getByRole('img',{name:'QR Code Pix de R$ 1'})).toBeVisible()
    await expect(page.getByLabel('Pix copia e cola')).toHaveValue('000201TURIVA-INTEGRATION-FIXTURE')
    expect(posts).toBe(1)
    await expect(page.getByRole('button',{name:'Gerar Pix de R$ 1'})).toHaveCount(0)

    await page.reload()
    await page.getByRole('button',{name:'Consultar Pix'}).click()
    await expect(page.getByRole('img',{name:'QR Code Pix de R$ 1'})).toBeVisible()
    expect(posts).toBe(1)
    paid=true
    await page.getByRole('button',{name:'Consultar Pix'}).click()
    await expect(page.getByText('Pix confirmado. Este teste não despacha um veículo.')).toBeVisible()
    await expect(page.getByRole('img',{name:'QR Code Pix de R$ 1'})).toHaveCount(0)
    expect(rechecks).toBeGreaterThanOrEqual(3)
    const stored=(await database.query(`SELECT v.state, a.released_at, a.assignment_id
      FROM public.transfer_fleet_pix_verifications v JOIN public.transfer_fleet_allocations a USING(booking_id)
      WHERE v.booking_id=$1::uuid`,[booking])).rows[0]
    expect(stored).toEqual({state:'verified_paid',released_at:null,assignment_id:null})
  }finally{await database.close()}
})
