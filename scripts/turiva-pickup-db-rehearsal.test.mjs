// PGlite is disposable. No project credentials, external messages or gateway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require=createRequire(process.env.TURIVA_REHEARSAL_DEPS+'/package.json');
const {PGlite}=require('@electric-sql/pglite');
const dbDefinition=await readFile(new URL('./turiva-pickup-db-rehearsal.sql',import.meta.url),'utf8');
const digest=(id,code)=>createHmac('sha256','fixture-only-server-key').update(JSON.stringify([id,code])).digest('hex');
async function setup(db,{id='ride',driver='driver',version='v1',paid=true,status='dispatched',expired=false}={}) {
  await db.query('INSERT INTO pickup_qr_rehearsal.bookings VALUES ($1,$2,$3,$4,$5,null)',[id,driver,version,paid,status]);
  await db.query(`INSERT INTO pickup_qr_rehearsal.credentials(booking_id,driver_id,assignment_version,digest,expires_at)
    VALUES ($1,$2,$3,decode($4,'hex'),clock_timestamp()+make_interval(secs=>$5))`,[id,driver,version,digest(id,'CODE'),expired?-60:120]);
}
async function verify(db,id='ride',driver='driver',v='v1',code='CODE') {
  const {rows}=await db.query(`SELECT pickup_qr_rehearsal.confirm_pickup($1,$2,$3,decode($4,'hex')) AS result`,[id,driver,v,digest(id,code)]);
  return rows[0].result;
}
async function state(db,id='ride') {
  const {rows}=await db.query(`SELECT b.status,b.pickup_confirmed_at IS NOT NULL AS started,
    c.used_at IS NOT NULL AS used,c.failures,
    (SELECT count(*)::integer FROM pickup_qr_rehearsal.pickup_events e WHERE e.booking_id=b.id) AS events
    FROM pickup_qr_rehearsal.bookings b JOIN pickup_qr_rehearsal.credentials c ON c.booking_id=b.id WHERE b.id=$1`,[id]);return rows[0];
}
async function withFixture(run) {
  const db=new PGlite();
  try{await db.exec(dbDefinition);await run(db);}finally{await db.close();}
}
test('paid dispatched booking consumes QR and records a single pickup; replays do not finish the trip',()=>withFixture(async(db)=>{
  await setup(db);
  await db.exec('SET ROLE pickup_demo_backend');
  assert.equal(await verify(db),'pickup_confirmed');
  assert.equal(await verify(db),'unavailable');
  await db.exec('RESET ROLE');
  assert.deepEqual(await state(db),{status:'in_progress',started:true,used:true,failures:0,events:1});
}));
test('wrong driver, changed assignment, expired QR and unsettled payment do not consume the QR',()=>withFixture(async(db)=>{
  await setup(db);await setup(db,{id:'expired',expired:true});await setup(db,{id:'notpaid',paid:false});
  await db.exec('UPDATE pickup_qr_rehearsal.bookings SET assignment_version=\'v2\' WHERE id=\'ride\'');
  assert.equal(await verify(db,'ride','someoneElse','v2'),'unavailable');
  assert.equal(await verify(db,'ride','driver','v2'),'unavailable');
  assert.equal(await verify(db,'expired'),'unavailable');
  assert.equal(await verify(db,'notpaid'),'unavailable');
  for(const id of ['ride','expired','notpaid'])assert.deepEqual(await state(db,id),
    {status:'dispatched',started:false,used:false,failures:0,events:0});
}));
test('five wrong attempts are persisted and require human review',()=>withFixture(async(db)=>{
  await setup(db);
  for(let i=0;i<4;i++)assert.equal(await verify(db,'ride','driver','v1','WRONG'),'invalid_code');
  assert.equal(await verify(db,'ride','driver','v1','WRONG'),'manual_review');
  assert.equal(await verify(db),'manual_review');
  assert.deepEqual(await state(db),{status:'dispatched',started:false,used:false,failures:5,events:0});
}));
test('browser role cannot access table or run privileged operation directly',()=>withFixture(async(db)=>{
  await setup(db);await db.exec('SET ROLE pickup_demo_browser');
  await assert.rejects(()=>verify(db),/permission denied/);
  await assert.rejects(()=>db.query('SELECT * FROM pickup_qr_rehearsal.credentials'),/permission denied/);
  await db.exec('RESET ROLE');
  assert.equal((await state(db)).events,0);
}));
test('audit-write failure rolls back both the status and QR consumption',()=>withFixture(async(db)=>{
  await setup(db);
  await db.exec(`ALTER TABLE pickup_qr_rehearsal.pickup_events
    ADD CONSTRAINT fixture_audit_breaks CHECK (driver_id <> 'driver');`);
  await assert.rejects(()=>verify(db),/fixture_audit_breaks/);
  assert.deepEqual(await state(db),{status:'dispatched',started:false,used:false,failures:0,events:0});
  await db.exec('ALTER TABLE pickup_qr_rehearsal.pickup_events DROP CONSTRAINT fixture_audit_breaks');
  assert.equal(await verify(db),'pickup_confirmed');
}));
