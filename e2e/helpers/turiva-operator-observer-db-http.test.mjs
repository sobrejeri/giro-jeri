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
