import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import express from 'express'
import {createTurivaOperatorObserverRouter} from '../../packages/api/src/routes/turivaOperatorObserver.js'

const require=createRequire(process.env.PGLITE_FIXTURE_DIR?join(process.env.PGLITE_FIXTURE_DIR,'package.json'):import.meta.url)
const {PGlite}=require('@electric-sql/pglite')
const migration=new URL('../../supabase/migrations/170_turiva_operator_observer_queue.sql',import.meta.url)
const token='turiva_obs_'+'a'.repeat(43)
const path='/api/operator-observer/v1/queue-summary'
const fixtureEnv=()=>({TURIVA_OPERATOR_OBSERVER_ENABLED:'true',
  TURIVA_OPERATOR_OBSERVER_EXPIRES_AT:new Date(Date.now()+10*60_000).toISOString(),
  TURIVA_OPERATOR_OBSERVER_SHA256:createHash('sha256').update(token).digest('hex')})

async function harness(t,rpc,env=fixtureEnv()){
  const app=express(),audits=[]
  const db={async rpc(n){assert.equal(n,'turiva_operator_observer_queue_v1');return rpc()}}
  app.use('/api/operator-observer',createTurivaOperatorObserverRouter({db,env:()=>env,audit:(tag,message)=>audits.push({tag,...JSON.parse(message)})}))
  const srv=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))})
  t.after(()=>new Promise(resolve=>{srv.close(resolve);srv.closeAllConnections()}))
  const request=async({method='GET',suffix='',credential=token}={})=>{
    const headers=credential?{authorization:'Bearer '+credential}:{}
    const r=await fetch('http://127.0.0.1:'+srv.address().port+path+suffix,{method,headers})
    return {status:r.status,headers:r.headers,body:method==='HEAD'?null:await r.json()}
  }
  return {request,audits,env}
}

async function fixtureDb(t){
  const db=await PGlite.create()
  t.after(()=>db.close())
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE system_settings(setting_key text PRIMARY KEY,setting_value text);
    CREATE TABLE bookings(id int PRIMARY KEY, service_type text,status_commercial text,payment_status text,
      status_operational text,service_date date,service_time time,shared_tour_agenda_only boolean NOT NULL DEFAULT false,
      confidential_text text DEFAULT 'DO-NOT-SERIALIZE');
    CREATE TABLE private_shared_tour_acceptance_scope(booking_id int PRIMARY KEY);
    CREATE TABLE private_transfer_operation_scope(booking_id int PRIMARY KEY);
    CREATE TABLE transfer_private_pix_pilot(booking_id int PRIMARY KEY);
    CREATE TABLE parking_lots(id int PRIMARY KEY,is_active boolean);
    CREATE TABLE parking_reservations(id int PRIMARY KEY,lot_id int,status text,payment_status text,start_at timestamptz,
      acceptance_expires_at timestamptz,payment_deadline_at timestamptz,policy_snapshot jsonb NOT NULL);
    INSERT INTO bookings(id,service_type,status_commercial,payment_status,status_operational,service_date,service_time,shared_tour_agenda_only)
    SELECT id,modality,commerce,payment,op,((now() AT TIME ZONE 'America/Fortaleza')+make_interval(days=>delta))::date,
      (now() AT TIME ZONE 'America/Fortaleza')::time,private
    FROM (VALUES (1,'tour','awaiting_acceptance','pending','new',1,false),
      (2,'transfer','awaiting_payment','pending','assigned',2,false),
      (3,'tour','paid','approved','awaiting_dispatch',2,false),
      (4,'transfer','paid','pending','awaiting_dispatch',1,false),
      (5,'tour','paid','approved','awaiting_dispatch',2,true),
      (6,'tour','awaiting_acceptance','pending','new',2,false),
      (7,'transfer','paid','approved','awaiting_dispatch',2,false),
      (8,'transfer','paid','approved','awaiting_dispatch',2,false),
      (9,'tour','awaiting_acceptance','pending','new',15,false),
      (10,'tour','awaiting_acceptance','pending','new',-1,false)) v(id,modality,commerce,payment,op,delta,private);
    INSERT INTO private_shared_tour_acceptance_scope VALUES (6);
    INSERT INTO private_transfer_operation_scope VALUES (7);
    INSERT INTO transfer_private_pix_pilot VALUES (8);
    INSERT INTO parking_lots VALUES (1,true),(2,false);
    INSERT INTO parking_reservations VALUES
      (1,1,'awaiting_partner','none',now()+interval '1 day',null,null,'{}'),
      (2,1,'accepted_awaiting_payment','pending',now()+interval '2 days',null,now()-interval '1 second','{}'),
      (3,1,'confirmed','paid',now()+interval '2 days',null,null,'{}'),
      (4,1,'confirmed','paid',now()+interval '2 days',null,null,'{"turiva_private_pilot":"fixture"}'),
      (5,2,'confirmed','paid',now()+interval '2 days',null,null,'{}');`)
  await db.exec(readFileSync(migration,'utf8'))
  return db
}

test('loopback GET against PostgreSQL: pause, role isolation, counts and private exclusions',async t=>{
  const db=await fixtureDb(t)
  await db.exec('SET ROLE authenticated')
  await assert.rejects(db.query('SELECT public.turiva_operator_observer_queue_v1()'),{code:'42501'})
  await db.exec('RESET ROLE')
  const query='SELECT public.turiva_operator_observer_queue_v1() AS snapshot'
  const app=await harness(t,async()=>({data:(await db.query(query)).rows[0].snapshot,error:null}))
  assert.equal((await app.request()).status,404)
  await db.exec("INSERT INTO system_settings VALUES ('turiva_operator_observer_enabled','true'); SET ROLE service_role")
  await assert.rejects(db.query('SELECT * FROM public.bookings'),{code:'42501'})
  const result=await app.request()
  assert.equal(result.status,200)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(result.body.dispatchAuthority,false)
  assert.deepEqual(result.body.queues,{
    tour:{awaiting_acceptance:1,awaiting_payment:0,awaiting_dispatch_review:1},
    transfer:{awaiting_acceptance:0,awaiting_payment:1,awaiting_dispatch_review:0},
    parking:{awaiting_acceptance:1,awaiting_payment:0,awaiting_arrival_review:1},
  })
  assert.doesNotMatch(JSON.stringify(result.body),/DO-NOT-SERIALIZE|payment_id|booking_id/)
  assert.equal(app.audits.length,1)
  assert.equal(app.audits[0].identity,'turiva-operator-ia-observer')
  await db.exec("RESET ROLE; UPDATE system_settings SET setting_value='false'")
  assert.equal((await app.request()).status,404)
})

test('unsupported methods, expired credentials, admin-style bearer and query filters never touch DB',async t=>{
  const fire=()=>{assert.fail('unexpected read')}
  const app=await harness(t,fire)
  for(const method of ['POST','DELETE','HEAD','PATCH']) assert.equal((await app.request({method})).status,405)
  for(const credential of [null,'admin-fixture','turiva_obs_'+'0'.repeat(43)])
    assert.equal((await app.request({credential})).status,401)
  assert.equal((await app.request({suffix:'?window=60'})).status,400)
  app.env.TURIVA_OPERATOR_OBSERVER_EXPIRES_AT=new Date(Date.now()-1).toISOString()
  assert.equal((await app.request()).status,404)
  assert.deepEqual(app.audits,[])
})

test('snapshot must be fresh, correctly typed and current through credential rotation',async t=>{
  const app=await harness(t,async()=>({data:{snapshot_at:new Date(0).toISOString()},error:null}))
  assert.equal((await app.request()).status,503)
  const rotated=await harness(t,async()=>{
    rotated.env.TURIVA_OPERATOR_OBSERVER_SHA256='1234'.repeat(16)
    return {data:{snapshot_at:new Date().toISOString()},error:null}
  })
  assert.equal((await rotated.request()).status,404)
  assert.deepEqual(rotated.audits,[])
})

test('supervised joint rehearsal: observed queue, shadow decision, one audited claim, report and pause',async t=>{
  const {decideOperatorAutonomy}=await import('../../packages/api/src/services/operatorAutonomyPolicy.js')
  const {buildOperationalDailyReport}=await import('../../packages/api/src/services/operationalDailyReport.js')
  const db=await fixtureDb(t)
  await db.exec(readFileSync(new URL('../../supabase/migrations/171_turiva_operator_rehearsal_guard.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO system_settings VALUES ('turiva_operator_observer_enabled','true')")
  const app=await harness(t,async()=>({data:(await db.query('SELECT public.turiva_operator_observer_queue_v1() AS snapshot')).rows[0].snapshot,error:null}))
  const observed=await app.request()
  assert.equal(observed.status,200)
  assert.equal(observed.body.queues.tour.awaiting_acceptance,1)
  assert.equal(observed.body.dispatchAuthority,false)
  const id=n=>'61000000-0000-4000-8000-'+String(n).padStart(12,'0'), nowMs=Date.now()
  const policy={
    nowMs,bookingId:id(5),action:'suggest_shared_agenda',
    control:{enabled:true,paused:false,mode:'shadow'},
    actor:{id:id(1),tenantId:id(2),operatorId:id(3),kind:'operator_automation',active:true},
    grant:{actorId:id(1),tenantId:id(2),operatorId:id(3),revoked:false,regionIds:[id(4)],
      actions:['suggest_shared_agenda','dispatch','send_message'],startsAtMs:nowMs-60_000,expiresAtMs:nowMs+60_000},
    facts:{verifiedAtMs:nowMs,stateUnambiguous:true,hasConflict:false,hasPaymentDiscrepancy:false,
      catalogVerified:true,scheduleVerified:true,priceVerified:true,
      booking:{id:id(5),tenantId:id(2),regionId:id(4),operatorId:null,routedOperatorId:id(3),
        serviceType:'tour',bookingMode:'shared',agendaOnly:true,orderGroupId:null,modal:'terrestre',
        status:'awaiting_acceptance',peopleCount:201}},
  }
  assert.equal(decideOperatorAutonomy(policy).decision,'shadow_eligible')
  assert.equal(decideOperatorAutonomy({...policy,action:'dispatch'}).decision,'deny')
  assert.equal(decideOperatorAutonomy({...policy,action:'send_message'}).reason,'human_approval_required')
  const claim=async v=>(await db.query("SELECT state FROM public.claim_turiva_operator_rehearsal_v1('rehearsal',$1,$2)",[id(5),v])).rows[0].state
  assert.equal(await claim(1),'paused')
  await db.exec('UPDATE turiva_operator_guard.control SET enabled=true')
  assert.equal(await claim(1),'claimed_rehearsal')
  assert.equal(await claim(1),'duplicate')
  assert.equal((await app.request({method:'POST'})).status,405)
  const booking=await db.query('SELECT status_commercial FROM public.bookings WHERE id=1')
  assert.equal(booking.rows[0].status_commercial,'awaiting_acceptance')
  const claims=(await db.query('SELECT count(*)::int AS n FROM turiva_operator_guard.claims')).rows[0].n
  assert.equal(claims,1)
  // A rehearsal claim is not a booking acceptance or a reported payment.
  const report=buildOperationalDailyReport({fromInclusive:'2026-12-06T03:00:00.000Z',toExclusive:'2026-12-07T03:00:00.000Z',
    daily:{bookingsAccepted:0,quotesSent:0},payments:{pending:null}})
  assert.equal(report.daily.bookingsAccepted,0)
  assert.equal(report.payments.gatewayVerifiedPaid,null)
  await db.exec("UPDATE turiva_operator_guard.control SET enabled=false; UPDATE system_settings SET setting_value='false'")
  assert.equal(await claim(2),'paused')
  assert.equal((await app.request()).status,404)
})
