// Express over a local HTTP socket; this fixture is never imported by the app.
// No environment URL, real account, payment adapter, or notification client.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import express from 'express'
import {createPrivateSharedTourAcceptance,createPrivateSharedTourRpcAcceptance} from '../../packages/api/src/services/privateSharedTourAcceptance.js'

export const sharedFixtures=['83000000-0000-4000-8000-000000000031','83000000-0000-4000-8000-000000000032']
export const sharedNames=['Passeio compartilhado A','Passeio compartilhado B']
const operatorIds=['81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002']
const firstWindow=['2099-02-28T12:00:00-03:00','2099-02-28T12:30:00-03:00']
const secondWindow=['2099-02-28T12:36:00-03:00','2099-02-28T13:06:00-03:00']
const reference=i=>'synthetic-shared-http-'+i

async function database(fixtureDir, useRpc) {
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
    if(useRpc){
      await db.exec('ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS order_group_id uuid')
      await load('migrations/165_private_shared_tour_acceptance.sql')
      await db.query('UPDATE public.tours SET is_active=false WHERE id=(SELECT service_id FROM public.bookings WHERE id=$1)',[sharedFixtures[0]])
      for(let i=0;i<sharedFixtures.length;i++){
        await db.query("UPDATE public.bookings SET acceptance_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",[sharedFixtures[i]])
        await db.query("INSERT INTO public.private_shared_tour_acceptance_scope(booking_id,operator_id,availability_id,enabled_until) VALUES($1,$2,'83000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour')",[sharedFixtures[i],operatorIds[i]])
      }
    }
    return db
  }catch(error){await db.close();throw error}
}

export async function createSharedTourHomologation(fixtureDir, {useRpc=false}={}) {
  const db=await database(fixtureDir,useRpc)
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
    req.user=sessions[i].user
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
    if (useRpc) b.private_shared_tour = true
    res.json({pending:b.status_commercial==='awaiting_acceptance'?[b]:[],mine:b.operator_id?[b]:[]})
  })
  const env=()=>({
    TURIVA_HOMOLOGATION_BOOKING_IDS:sharedFixtures.join(','),
    TURIVA_SHARED_TOUR_HOMOLOGATION_BOOKING_IDS:sharedFixtures.join(','),
    TURIVA_SHARED_TOUR_HOMOLOGATION:'true',
    TURIVA_SHARED_TOUR_HOMOLOGATION_PAIRS:sharedFixtures.map((id,i)=>id+':'+operatorIds[i]).join(','),
  })
  const acceptWithRpc=createPrivateSharedTourRpcAcceptance({
    env,
    db:{async rpc(name,args){
      if(name!=='accept_private_shared_tour_homologation') throw new Error('Unexpected routine')
      const data=await db.transaction(async tx=>{
        await tx.exec('SET LOCAL ROLE service_role')
        return (await tx.query('SELECT public.accept_private_shared_tour_homologation($1,$2) AS result',[args.p_booking_id,args.p_operator_id])).rows[0].result
      })
      attempts.push({i:sharedFixtures.indexOf(args.p_booking_id),outcome:data.state})
      return {data}
    }},
  })
  app.post('/api/operator/bookings/:id/accept',useRpc?acceptWithRpc:createPrivateSharedTourAcceptance({
    env,
    async accept(bookingId,operatorId){
      const i=sharedFixtures.indexOf(bookingId)
      const outcome=await db.transaction(async tx=>{
        const previous=(await tx.query('select exists(select 1 from public.shared_tour_test_checkout where settled_state=$1) as second',['released_unpaid'])).rows[0].second
        const [opened,deadline]=previous?secondWindow:firstWindow
        const result=(await tx.query('select public.rehearse_shared_tour_accept($1,$2,$3,$4) as state',[bookingId,reference(i),opened,deadline])).rows[0].state
        if(result==='accepted'){
          const updated=await tx.query('update public.bookings set operator_id=$1 where id=$2 and operator_id is null returning id',[operatorId,bookingId])
          if(updated.rows.length!==1)throw new Error('Booking did not acquire the fixture operator')
        }
        return result
      })
      attempts.push({i,outcome})
      return {state:outcome,booking:await getBooking(i)}
    },
  }))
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
