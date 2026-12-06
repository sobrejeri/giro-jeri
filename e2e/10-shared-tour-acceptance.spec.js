import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'

const fixtureDir=process.env.PGLITE_FIXTURE_DIR
test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})
const ids=['83000000-0000-4000-8000-000000000031','83000000-0000-4000-8000-000000000032']
const names=['Passeio compartilhado A','Passeio compartilhado B']
const operators=['81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002']
const opened='2099-02-28T12:00:00-03:00',deadline='2099-02-28T12:30:00-03:00',later='2099-02-28T12:36:00-03:00'
const reference=i=>'synthetic-shared-browser-'+i

async function database(){
  const require=createRequire(join(fixtureDir,'package.json'))
  const {PGlite}=require('@electric-sql/pglite')
  const db=await PGlite.create()
  const load=p=>db.exec(readFileSync(join(process.cwd(),'supabase',p),'utf8'))
  await load('tests/transfer-quote/schema.sql')
  await db.exec("SET turiva_transfers.fixture='on'")
  await load('tests/transfer-quote/seed.sql')
  await db.query("INSERT INTO public.users(id,user_type,is_active) SELECT unnest($1::uuid[]),'operator',true",[operators])
  for(const p of ['tests/tour-quote/fixture.sql','tests/shared-tour-capacity/fixture.sql',
    'tests/shared-tour-capacity/hold.sql','tests/shared-tour-capacity/lifecycle.sql']) await load(p)
  await db.exec("INSERT INTO public.system_settings VALUES('shared_tour_capacity_rehearsal_enabled','true'); SET turiva_shared_tour.fixture='on'")
  return db
}

test('two operators use the real inbox; only one last seat reaches awaiting payment',async({browser},info)=>{
  test.skip(!fixtureDir||process.env.PLAYWRIGHT_TRANSFER_OPERATOR!=='true','Requires isolated operator app and disposable DB')
  test.setTimeout(55_000)
  const db=await database()
  const sessions=[]
  const attempts=[]
  const firstRound=[]
  let resolveFirstWrite
  const firstWrite=new Promise(resolve=>{resolveFirstWrite=resolve})
  const getBooking=async i=>{
    const b=(await db.query('select * from public.bookings where id=$1',[ids[i]])).rows[0]
    b.service_date=b.service_date instanceof Date?b.service_date.toISOString().slice(0,10):String(b.service_date).slice(0,10)
    return {...b,service_name:names[i],created_at:'2099-02-28T11:10:00-03:00',acceptance_expires_at:'2099-02-28T12:00:00-03:00'}
  }
  async function operatorPage(i){
    const u={id:operators[i],full_name:'Operador de teste '+i,user_type:'operator',operator_segment:'tours',is_active:true}
    const token='operator-only-fixture-'+i
    const context=await browser.newContext({...info.project.use,serviceWorkers:'block'})
    sessions.push(context)
    await context.addInitScript(({u,token})=>{
      localStorage.setItem('giro_coop_user',JSON.stringify(u))
      localStorage.setItem('giro_coop_token',token)
    },{u,token})
    await context.route('https://**',route=>route.abort())
    await context.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async route=>{
      const req=route.request(),path=new URL(req.url()).pathname
      const json=(data,status=200)=>route.fulfill({json:data,status})
      if(req.headers().authorization!=='Bearer '+token)return json({error:'Not signed in'},401)
      if(path==='/api/auth/me'||path==='/api/operator/profile')return json({user:u,...u})
      if(path==='/api/admin/operational')return json({columns:{},cancelled:[]})
      if(path==='/api/operator/bookings'&&req.method()==='GET'){
        const b=await getBooking(i)
        return json({pending:b.status_commercial==='awaiting_acceptance'?[b]:[],mine:[]})
      }
      if(path==='/api/operator/bookings/'+ids[i]+'/accept'&&req.method()==='POST'){
        // Test transport only. The SQL fixture, not API interception, decides
        // capacity and the booking state. No external gateway can be reached.
        if(firstRound.length<2)await new Promise(resolve=>{
          firstRound.push(resolve)
          if(firstRound.length===2)for(const ready of firstRound)ready()
        })
        // Make the popup the losing caller deterministically. The separate
        // native PostgreSQL CI test covers simultaneous writes on the row.
        if(i===1 && !attempts.length)await firstWrite
        const start=attempts.some(x=>x.i===i)?later:opened
        const end=start===later?'2099-02-28T13:06:00-03:00':deadline
        const outcome=(await db.query('select public.rehearse_shared_tour_accept($1,$2,$3,$4) as state',[ids[i],reference(i),start,end])).rows[0].state
        attempts.push({i,outcome})
        if(i===0)resolveFirstWrite()
        if(outcome==='capacity_exceeded')return json({error:'Sem vaga para este grupo nesta saída.'},409)
        if(outcome!=='accepted')return json({error:'Solicitação encaminhada para revisão.'},409)
        return json({ok:true,booking:await getBooking(i)})
      }
      if(req.method()!=='GET')return json({error:'Unexpected fixture mutation'},405)
      return json([])
    })
    const page=await context.newPage()
    await page.goto('http://127.0.0.1:5174/dashboard?tab=novas',{waitUntil:'domcontentloaded'})
    const popup=page.getByRole('alert')
    await expect(popup.getByRole('heading',{name:names[i]})).toBeVisible()
    if(i===0){
      await popup.getByRole('button',{name:'Recusar',exact:true}).click()
      await expect(popup).toHaveCount(0)
    }
    return page
  }
  try{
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
    expect((await getBooking(win)).status_commercial).toBe('awaiting_payment')
    expect((await getBooking(lose)).status_commercial).toBe('awaiting_acceptance')
    expect((await db.query('select count(*)::int as n from public.shared_tour_test_checkout')).rows[0].n).toBe(1)
    expect((await db.query('select count(*)::int as n from public.shared_tour_test_gateway_receipt')).rows[0].n).toBe(0)

    // Once the isolated verifier records expiry without payment, the operator
    // who lost the first attempt can retry through the same UI.
    await db.query("insert into public.shared_tour_test_gateway_receipt values($1,7000,'verified_unpaid',$2,null)",[reference(win),later])
    const released=await db.query('select public.rehearse_shared_tour_reconcile($1,$2,$3) as state',[ids[win],reference(win),later])
    expect(released.rows[0].state).toBe('released_unpaid')
    await pages[lose].getByRole('button',{name:'Aceitar',exact:true}).click()
    await expect(pages[lose].getByText('Reserva aceita! Aguardando o cliente pagar.',{exact:true})).toBeVisible()
    expect((await getBooking(win)).status_commercial).toBe('cancelled')
    expect((await getBooking(lose)).status_commercial).toBe('awaiting_payment')
    expect((await db.query('select count(*)::int as n from public.shared_tour_capacity_holds where released_at is null')).rows[0].n).toBe(1)
    expect((await db.query('select count(*)::int as n from public.operational_assignments')).rows[0].n).toBe(0)
  }finally{
    await Promise.all(sessions.map(x=>x.close()))
    await db.close()
  }
})
