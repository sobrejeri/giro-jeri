import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { createTurivaTransferHumanReviewRouter } from '../../packages/api/src/routes/turivaTransferHumanReview.js';

const require = process.env.PGLITE_FIXTURE_DIR
  ? createRequire(join(process.env.PGLITE_FIXTURE_DIR,'package.json'))
  : createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const id = n => '22b386c5-0bcd-4e47-abb3-'+String(n).padStart(12,'0');
const [admin,other,buyer,operator,booking,unscoped,region,service,adminAuth,otherAuth,buyerAuth]=Array.from({length:11},(_,i)=>id(i+1));

test('review uses signed-session identity, one enrolled real-shaped private transfer and current snapshot; no booking or payment mutations',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE public.users(id uuid PRIMARY KEY,auth_id uuid,user_type text,is_active boolean);
    CREATE TABLE public.bookings(id uuid PRIMARY KEY, user_id uuid, operator_id uuid, region_id uuid, service_id uuid,
      service_type text,booking_mode text,order_group_id uuid,status_commercial text,status_operational text,payment_status text,
      updated_at timestamptz,service_date date,service_time time,people_count integer,completion_pin text);
    CREATE TABLE public.private_transfer_operation_scope(booking_id uuid PRIMARY KEY,operator_id uuid,buyer_id uuid,
      authorized_at timestamptz,enabled_until timestamptz,revoked_at timestamptz);
    CREATE TABLE public.payments(booking_id uuid);
  `);
  await db.exec(await readFile(new URL('../../supabase/migrations/173_turiva_private_transfer_human_review.sql',import.meta.url),'utf8'));
  for (const row of [[admin,adminAuth,'admin'],[other,otherAuth,'admin'],[buyer,buyerAuth,'tourist'],[operator,id(99),'operator']]) {
    await db.query('INSERT INTO public.users VALUES ($1,$2,$3,true)',row);
  }
  for (const bid of [booking,unscoped]) {
    await db.query(`INSERT INTO public.bookings VALUES ($1,$2,$3,$4,$5,'transfer','private',NULL,
      'awaiting_acceptance','awaiting_dispatch','pending',now(),'2040-01-15','09:30',2,'TEST_NOT_PUBLIC')`,[bid,buyer,operator,region,service]);
    await db.query(`INSERT INTO public.private_transfer_operation_scope VALUES ($1,$2,$3,now()-interval '1 minute',
      now()+interval '45 minutes',NULL)`,[bid,operator,buyer]);
  }
  let envEnabled=false;
  let calls=0;
  const profiles=new Map([['reviewer',{user_type:'admin',sub:adminAuth}],['foreign',{user_type:'admin',sub:otherAuth}],['tourist',{user_type:'tourist',sub:buyerAuth}]]);
  const rpc=(sub,params,role='authenticated')=>db.transaction(async trx=>{
    await trx.exec('SET LOCAL ROLE '+role);
    await trx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[sub]);
    const {rows:[row]}=await trx.query('SELECT public.turiva_private_transfer_human_review_v1($1,$2,$3) AS data',[
      params.p_booking_id,params.p_decision,params.p_revision
    ]);
    return {data:row.data};
  });
  const fakeAuthenticate=(req,res,next)=>{
    // Only the authentication fixture is stubbed. User/RPC permission comes
    // from the actual SQL function with this session's verified subject.
    const profile=profiles.get(req.get('authorization')?.replace(/^Bearer /,''));
    if (!profile) return res.sendStatus(401);
    req.user=profile;
    req.supabase={rpc:async(name,params)=>{
      assert.equal(name,'turiva_private_transfer_human_review_v1');
      calls++;
      return rpc(profile.sub,params);
    }};
    next();
  };
  const app=express();
  app.use(express.json());
  app.use('/api/private-transfer-review',createTurivaTransferHumanReviewRouter({
    authenticate:fakeAuthenticate,env:()=>({TURIVA_TRANSFER_HUMAN_REVIEW_ENABLED:String(envEnabled)})
  }));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const request=async({who='reviewer',bid=booking,method='GET',body}={})=>{
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/private-transfer-review/v1/transfers/'+bid+'/review',{
      method,headers:{...(who?{Authorization:'Bearer '+who}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined
    });
    return {status:response.status,data:await response.json().catch(()=>null),cache:response.headers.get('cache-control')};
  };
  const args={p_booking_id:booking,p_decision:null,p_revision:null};
  await assert.rejects(rpc(adminAuth,args,'anon'),/permission denied/);
  await assert.rejects(rpc(adminAuth,args,'service_role'),/permission denied/);
  assert.equal((await request()).status,404);
  assert.equal(calls,0);
  envEnabled=true;
  assert.equal((await request()).status,404);
  await db.query(`INSERT INTO turiva_transfer_review.transfer_review_window(booking_id,reviewer_id,enabled,expires_at)
    VALUES ($1,$2,true,now()+interval '20 minutes')`,[booking,admin]);
  assert.equal((await request({who:null})).status,401);
  assert.equal((await request({who:'tourist'})).status,404);
  assert.equal((await request({who:'foreign'})).status,404);
  assert.equal((await request({bid:unscoped})).status,404);
  const original=await request();
  assert.equal(original.cache,'private, no-store');
  assert.deepEqual(original.data,{state:'ready',effect:'none',revision:original.data.revision,
    decision:null,serviceDate:'2040-01-15',serviceTime:'09:30:00',peopleCount:2,commercialStatus:'awaiting_acceptance'});
  assert.equal((await request({method:'POST',body:{decision:'approve',revision:original.data.revision,reviewerId:other}})).status,400);
  await db.query('UPDATE public.bookings SET people_count=3 WHERE id=$1',[booking]);
  const stale=await request({method:'POST',body:{decision:'approve',revision:original.data.revision}});
  assert.equal(stale.status,409);
  assert.equal(stale.data.state,'stale');
  const next=await request();
  const send=decision=>request({method:'POST',body:{decision,revision:next.data.revision}});
  const concurrent=await Promise.all([send('approve'),send('reject')]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
  assert.ok((await request()).data.decision);
  assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM turiva_transfer_review.transfer_review_verdicts')).rows,[{n:1}]);
  await db.query("UPDATE public.bookings SET service_date='2000-01-01' WHERE id=$1",[booking]);
  assert.equal((await request()).status,404);
  await db.query("UPDATE public.bookings SET service_date='2040-01-15' WHERE id=$1",[booking]);
  await db.query('INSERT INTO public.payments VALUES ($1)',[booking]);
  assert.equal((await request()).status,404);
  await db.query('DELETE FROM public.payments WHERE booking_id=$1',[booking]);
  await db.query('UPDATE public.users SET is_active=false WHERE id=$1',[admin]);
  assert.equal((await request()).status,404);
  await db.query('UPDATE public.users SET is_active=true WHERE id=$1',[admin]);
  await db.exec("UPDATE turiva_transfer_review.transfer_review_window SET expires_at=now()-interval '1 minute'");
  assert.equal((await request()).status,404);
  await db.exec("UPDATE turiva_transfer_review.transfer_review_window SET enabled=false,expires_at=now()+interval '20 minutes'");
  assert.equal((await send('approve')).status,404);
  assert.deepEqual((await db.query('SELECT status_commercial,status_operational,payment_status,completion_pin FROM public.bookings WHERE id=$1',[booking])).rows,
    [{status_commercial:'awaiting_acceptance',status_operational:'awaiting_dispatch',payment_status:'pending',completion_pin:'TEST_NOT_PUBLIC'}]);
  assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM public.payments')).rows,[{n:0}]);
});
