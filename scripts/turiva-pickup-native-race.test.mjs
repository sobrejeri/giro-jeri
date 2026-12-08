// Native PostgreSQL concurrency rehearsal. Never use a production connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, rm } from 'node:fs/promises';
import { randomBytes, createHmac } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const req=createRequire(process.env.TURIVA_REHEARSAL_DEPS+'/package.json');
const {Client}=req('pg');
const {default:EmbeddedPostgres}=await import(req.resolve('embedded-postgres'));
const definition=await readFile(new URL('./turiva-pickup-db-rehearsal.sql',import.meta.url),'utf8');
const request= "SELECT pickup_qr_rehearsal.confirm_pickup($1,'driver','v1',decode($2,'hex')) AS result";
const digest=(id)=>createHmac('sha256','fixture-only-key').update(JSON.stringify([id,'TEST_QR'])).digest('hex');

async function waitForLock(observer,pid) {
  const end=Date.now()+8000;
  while(Date.now()<end){
    const q=await observer.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid]);
    if(q.rows[0]?.wait_event_type==='Lock')return;
    await sleep(35);
  }
  throw Error('Second independent connection did not wait for the row lock');
}
async function race(first,second,observer,id,rollback) {
  await observer.query("INSERT INTO pickup_qr_rehearsal.bookings VALUES ($1,'driver','v1',true,'dispatched',null)",[id]);
  await observer.query(`INSERT INTO pickup_qr_rehearsal.credentials(booking_id,driver_id,assignment_version,digest,expires_at)
    VALUES ($1,'driver','v1',decode($2,'hex'),clock_timestamp()+interval '2 minutes')`,[id,digest(id)]);
  const backend1=(await first.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const backend2=(await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  assert.notEqual(backend1,backend2);
  await first.query('BEGIN');
  try {
    assert.equal((await first.query(request,[id,digest(id)])).rows[0].result,'pickup_confirmed');
    const next=second.query(request,[id,digest(id)]).then(r=>({result:r.rows[0].result}),error=>({error}));
    await waitForLock(observer,backend2);
    await first.query(rollback?'ROLLBACK':'COMMIT');
    const seen=await next;
    if(seen.error)throw seen.error;
    assert.equal(seen.result,rollback?'pickup_confirmed':'unavailable');
    const {rows:[final]}=await observer.query(`SELECT b.status,c.used_at IS NOT NULL AS used,
      (SELECT count(*)::integer FROM pickup_qr_rehearsal.pickup_events e WHERE e.booking_id=b.id) AS events
      FROM pickup_qr_rehearsal.bookings b JOIN pickup_qr_rehearsal.credentials c ON c.booking_id=b.id WHERE b.id=$1`,[id]);
    assert.deepEqual(final,{status:'in_progress',used:true,events:1});
  } finally {
    await first.query('ROLLBACK');
  }
}
test('independent PostgreSQL sessions: wait, replay once, and recover after rollback', {timeout:60000},async()=>{
  const nonce=randomBytes(8).toString('hex');
  const databaseDir='/tmp/turiva-native-pg-'+nonce;
  const logs=[];
  const options={databaseDir,user:'fixture',password:randomBytes(16).toString('hex'),
    port:Number(process.env.TURIVA_PG_FIXTURE_PORT||55497),persistent:false,
    postgresFlags:['-h','127.0.0.1','-c','unix_socket_directories='],onLog:v=>logs.push(v)};
  const pg=new EmbeddedPostgres(options); const clients=[]; let started=false;
  try {
    await pg.initialise();
    await pg.start();started=true;
    for(let i=0;i<3;i++){const c=new Client({host:'127.0.0.1',port:options.port,user:options.user,password:options.password,database:'postgres'});await c.connect();clients.push(c);}
    const [first,second,observer]=clients;
    const {rows:[server]}=await observer.query("SELECT current_setting('server_version') AS version");
    assert.match(server.version,/^17\./);
    await observer.query(definition);
    await first.query('SET statement_timeout = 12000; SET ROLE pickup_demo_backend');
    await second.query('SET statement_timeout = 12000; SET ROLE pickup_demo_backend');
    await race(first,second,observer,'commit-case',false);
    await race(first,second,observer,'rollback-case',true);
    console.log('Native PostgreSQL '+server.version+': separate sessions passed both schedules');
  } catch(error) {
    throw new Error('Native rehearsal failed: '+(error?.message??'database stopped')+'\n'+logs.slice(-6).join(''),{cause:error});
  } finally {
    await Promise.allSettled(clients.map(c=>c.end()));
    if(started)await pg.stop();
    else await rm(databaseDir,{recursive:true,force:true});
  }
});
