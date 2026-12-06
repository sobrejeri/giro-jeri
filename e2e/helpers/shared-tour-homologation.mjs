// Express over a local HTTP socket; this fixture is never imported by the app.
// No environment URL, real account, payment adapter, or notification client.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import express from 'express'

export const sharedFixtures=['83000000-0000-4000-8000-000000000031','83000000-0000-4000-8000-000000000032']
export const sharedNames=['Passeio compartilhado A','Passeio compartilhado B']
const operatorIds=['81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002']
const firstWindow=['2099-02-28T12:00:00-03:00','2099-02-28T12:30:00-03:00']
const secondWindow=['2099-02-28T12:36:00-03:00','2099-02-28T13:06:00-03:00']
const reference=i=>'synthetic-shared-http-'+i

async function database(fixtureDir) {
  if(!fixtureDir)throw new Error('A disposable fixture library is required')
  const require=createRequire(join(fixtureDir,'package.json'))
  const {PGlite}=require('@electric-sql/pglite')
  const db=await PGlite.create()
  try{
    const load=p=>db.exec(readFileSync(join(process.cwd(),'supabase',p),'utf8'))
    await load('tests/transfer-quote/schema.sql')
    await db.exec("SET turiva_transfers.fixture='on'")
    await load('tests/transfer-quote/seed.sql')
    await db.query("INSERT INTO public.users(id,user_type,is_active) SELECT unnest($1::uuid[]),'operator',true",[operatorIds])
    for(const p of ['tests/tour-quote/fixture.sql','tests/shared-tour-capacity/fixture.sql',
      'tests/shared-tour-capacity/hold.sql','tests/shared-tour-capacity/lifecycle.sql']) await load(p)
    await db.exec("INSERT INTO public.system_settings VALUES('shared_tour_capacity_rehearsal_enabled','true'); SET turiva_shared_tour.fixture='on'")
    return db
  }catch(error){await db.close();throw error}
}

export async function createSharedTourHomologation(fixtureDir) {
  const db=await database(fixtureDir)
  const sessions=operatorIds.map((id,i)=>({token:randomUUID(),user:{
    id,full_name:'Operador de teste '+i,user_type:'operator',operator_segment:'tours',is_active:true,
  }}))
  const attempts=[]
  const getBooking=async(i,client=db)=>{
    const b=(await client.query(`select id,booking_code,service_type,booking_mode,service_date,service_time,
      schedule_id,people_count,total_amount,status_commercial,status_operational,payment_status,operator_id
      from public.bookings where id=$1`,[sharedFixtures[i]])).rows[0]
    const date=b.service_date instanceof Date?b.service_date.toISOString().slice(0,10):String(b.service_date).slice(0,10)
    return {...b,service_date:date,service_name:sharedNames[i],created_at:'2099-02-28T11:10:00-03:00',
      acceptance_expires_at:'2099-02-28T12:00:00-03:00'}
  }
  const app=express()
  app.disable('x-powered-by')
  app.use('/api',(req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    res.set('X-Turiva-Scope','fixture-only')
    const i=sessions.findIndex(s=>req.get('authorization')==='Bearer '+s.token)
    if(i<0)return res.status(401).json({error:'Sessão de homologação inválida.'})
    req.fixtureOperator=i
    next()
  })
  app.use(express.json({limit:'1kb'}))
  app.get(['/api/auth/me','/api/operator/profile'],(req,res)=>{
    const {user}=sessions[req.fixtureOperator]
    res.json({user,...user})
  })
  app.get('/api/admin/operational',(_req,res)=>res.json({columns:{},cancelled:[]}))
  app.get('/api/operator/bookings',async(req,res)=>{
    const b=await getBooking(req.fixtureOperator)
    res.json({pending:b.status_commercial==='awaiting_acceptance'?[b]:[],mine:b.operator_id?[b]:[]})
  })
  app.post('/api/operator/bookings/:id/accept',async(req,res)=>{
    const i=req.fixtureOperator
    if(req.params.id!==sharedFixtures[i])return res.status(404).json({error:'Solicitação fora desta sessão.'})
    if(!req.body || typeof req.body!=='object' || Array.isArray(req.body) || Object.keys(req.body).length)
      return res.status(400).json({error:'O aceite não recebe valores ou dados de pagamento.'})

    const outcome=await db.transaction(async tx=>{
      const previous=(await tx.query('select exists(select 1 from public.shared_tour_test_checkout where settled_state=$1) as second',['released_unpaid'])).rows[0].second
      const [opened,deadline]=previous?secondWindow:firstWindow
      const result=(await tx.query('select public.rehearse_shared_tour_accept($1,$2,$3,$4) as state',[sharedFixtures[i],reference(i),opened,deadline])).rows[0].state
      if(result==='accepted'){
        const updated=await tx.query('update public.bookings set operator_id=$1 where id=$2 and operator_id is null returning id',[sessions[i].user.id,sharedFixtures[i]])
        if(updated.rows.length!==1)throw new Error('Booking did not acquire the fixture operator')
      }
      return result
    })
    attempts.push({i,outcome})
    if(outcome==='capacity_exceeded')return res.status(409).json({error:'Sem vaga para este grupo nesta saída.'})
    if(!['accepted','already_accepted'].includes(outcome))return res.status(409).json({error:'Solicitação encaminhada para revisão.'})
    res.json({ok:true,booking:await getBooking(i)})
  })
  app.use('/api',(req,res)=>req.method==='GET'?res.json([]):res.status(405).json({error:'Operação não oferecida no ensaio.'}))
  app.use((error,_req,res,_next)=>{
    res.status(error.status===400||error.status===413?error.status:500).json({error:'Solicitação inválida no ensaio.'})
  })
  const server=createServer({requestTimeout:5000},app)
  try{
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
  }catch(error){await db.close();throw error}
  return {
    origin:'http://127.0.0.1:'+server.address().port, db, sessions, attempts, getBooking,
    async recordUnpaid(i) {
      return db.transaction(async tx=>{
        await tx.query("insert into public.shared_tour_test_gateway_receipt values($1,7000,'verified_unpaid',$2,null)",[reference(i),secondWindow[0]])
        return (await tx.query('select public.rehearse_shared_tour_reconcile($1,$2,$3) as state',
          [sharedFixtures[i],reference(i),secondWindow[0]])).rows[0].state
      })
    },
    async close(){
      const closed=once(server,'close')
      server.close()
      server.closeAllConnections()
      await closed
      await db.close()
    },
  }
}
