import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { makeFirstTransferReviewPacket } from '../packages/api/src/services/firstTransferReviewPacket.js';
const require = process.env.PGLITE_FIXTURE_DIR
  ? createRequire(join(process.env.PGLITE_FIXTURE_DIR,'package.json')) : createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const sql=await readFile(new URL('./turiva-local-direct-fleet-shadow.sql',import.meta.url),'utf8');
const id=n=>'a8ee91b0-e684-4e2b-97bd-'+String(n).padStart(12,'0');
const [booking,op,driver,vehicle,actor,region,service,other]=Array.from({length:8},(_,i)=>id(i+1));
const jj='850a3dfe-4e22-4281-b33e-001affa6178f';
const pre='64660131-1008-4cfd-a7fb-7c4cee2206e3';

test('Jijoca and Preá direct booking previews are scoped, conflict-aware and read-only',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    CREATE TABLE bookings(id uuid,service_id uuid,route_id uuid,region_id uuid, operator_id uuid, service_type text, booking_mode text,
      order_group_id uuid, status_commercial text,status_operational text,payment_status text, shared_tour_agenda_only boolean,
      people_count integer, acceptance_expires_at timestamptz,service_date date,service_time time,updated_at timestamptz,total_amount numeric);
    CREATE TABLE transfer_quotes(id uuid,booking_id uuid);
    CREATE TABLE private_transfer_operation_scope(booking_id uuid);
    CREATE TABLE transfer_private_pix_pilot(booking_id uuid);
    CREATE TABLE payments(booking_id uuid);
    CREATE TABLE transfer_routes(id uuid,transfer_id uuid,is_active boolean,quote_only boolean);
    CREATE TABLE transfers(id uuid,is_active boolean,modal text,region_id uuid,region_ids uuid[]);
    CREATE TABLE transfer_fleet_route_rules(route_id uuid,duration_minutes integer,turnaround_minutes integer);
    CREATE TABLE users(id uuid,is_active boolean,user_type text);
    CREATE TABLE transfer_fleet_resources(id uuid,operator_id uuid,kind text,active boolean,seats integer,driver_user_id uuid);
    CREATE TABLE transfer_fleet_availability(resource_id uuid,available_during tstzrange);
    CREATE TABLE transfer_fleet_allocations(driver_id uuid,vehicle_id uuid,booked_during tstzrange,released_at timestamptz);
  `);
  const day="((now() AT TIME ZONE 'America/Fortaleza')::date+2)";
  const start="(("+day+"+time '10:00') AT TIME ZONE 'America/Fortaleza')";
  await db.query("INSERT INTO bookings VALUES ($1,$2,NULL,$3,NULL,'transfer','private',NULL,'awaiting_acceptance','new','pending',false,2,NULL,"+day+",'10:00',now(),220.00)",[booking,jj,region]);
  await db.query("INSERT INTO transfer_routes VALUES ($1,$3,true,false),($2,$3,true,false)",[jj,pre,service]);
  await db.query("INSERT INTO transfers VALUES($1,true,'terrestre',$2,'{}')",[service,region]);
  await db.query("INSERT INTO users VALUES ($1,true,'operator'),($2,true,'driver')",[op,actor]);
  await db.query("INSERT INTO transfer_fleet_resources VALUES($1,$3,'driver',true,NULL,$4),($2,$3,'vehicle',true,4,NULL)",[driver,vehicle,op,actor]);
  const run=async(...args)=>db.transaction(async trx=>{
    await trx.exec('SET TRANSACTION READ ONLY');
    const {rows}=await trx.query(sql,args.length?args:[booking,op,driver,vehicle]);return rows[0];
  });
  const expect=async state=>{const r=await run();assert.equal(r.state,state);assert.equal(r.effect,'none');};
  await expect('route_timing_not_confirmed');
  await db.query("INSERT INTO transfer_fleet_route_rules VALUES ($1,60,30),($2,60,30)",[jj,pre]);
  await expect('availability_unconfirmed');
  for(const r of [driver,vehicle]) await db.query("INSERT INTO transfer_fleet_availability VALUES($1,tstzrange("+start+"-interval '30 minutes',"+start+"+interval '4 hours','[)'))",[r]);
  await expect('timing_fit_requires_human_repositioning_and_price_review');
  const agenda=await run();
  const snap=agenda.review_snapshot;
  assert.equal(snap.bookedAmountCents,22000);
  const evidence={...snap,origin:'human_operator_review',confirmedAtMs:snap.observedAtMs,
    schedules:[['driver',driver],['vehicle',vehicle]].map(([kind,resourceId])=>({
      kind,resourceId,verified:true,before:{confirmed:true,readyAtMs:snap.startMs-50*60_000,repositionMinutes:20},after:null
    })),price:{confirmed:true,currency:'BRL',expectedCents:22000,vehicleResourceId:vehicle}};
  let packet=makeFirstTransferReviewPacket({agenda,evidence,nowMs:snap.observedAtMs});
  assert.deepEqual(packet,{state:'ready_for_human_decision',reason:'agenda_gap_and_vehicle_price_checked',effect:'none'});
  const serialized=JSON.stringify(packet);
  assert.ok(!serialized.includes(booking)&&!serialized.includes(vehicle)&&!serialized.includes('22000'));
  evidence.schedules[1].before.repositionMinutes=21;
  packet=makeFirstTransferReviewPacket({agenda,evidence,nowMs:snap.observedAtMs});
  assert.equal(packet.reason,'gap_insufficient');
  assert.equal(packet.resource,'vehicle');
  evidence.schedules[1].before.repositionMinutes=20;
  evidence.price.expectedCents=25000;
  assert.equal(makeFirstTransferReviewPacket({agenda,evidence,nowMs:snap.observedAtMs}).reason,'vehicle_price_unconfirmed');
  evidence.price.expectedCents=22000;
  assert.equal(makeFirstTransferReviewPacket({agenda,evidence,nowMs:snap.observedAtMs+130000}).reason,'agenda_snapshot_unverified');
  await db.query("UPDATE bookings SET service_id=$1,route_id=$1",[pre]);
  await expect('timing_fit_requires_human_repositioning_and_price_review');
  await db.query("INSERT INTO transfer_fleet_allocations VALUES($1,$2,tstzrange("+start+"+interval '89 minutes',"+start+"+interval '120 minutes','[)'),NULL)",[other,vehicle]);
  await expect('schedule_conflict');
  await db.exec("UPDATE transfer_fleet_allocations SET booked_during=tstzrange("+start+"+interval '90 minutes',"+start+"+interval '120 minutes','[)')");
  await expect('timing_fit_requires_human_repositioning_and_price_review');
  await db.exec('UPDATE transfer_fleet_resources SET seats=1 WHERE kind=\'vehicle\'');
  await expect('capacity_exceeded');
  await db.exec('UPDATE transfer_fleet_resources SET seats=4 WHERE kind=\'vehicle\'');
  await db.query("INSERT INTO transfer_quotes VALUES($1,$2)",[other,booking]);
  await expect('booking_not_in_scope');
  await db.exec('DELETE FROM transfer_quotes;');
  await db.query("INSERT INTO payments VALUES($1)",[booking]);await expect('booking_not_in_scope');
  await db.exec('DELETE FROM payments;');
  await db.query("UPDATE bookings SET route_id=$1",[jj]);await expect('route_not_in_scope');
  await db.query("UPDATE bookings SET route_id=$1",[pre]);
  await db.exec("UPDATE transfers SET modal='aereo'");await expect('route_not_in_scope');
  await db.exec("UPDATE transfers SET modal='terrestre'");
  await db.query("INSERT INTO private_transfer_operation_scope VALUES($1)",[booking]);await expect('booking_not_in_scope');
  await db.exec('DELETE FROM private_transfer_operation_scope; UPDATE bookings SET acceptance_expires_at=now();');
  await expect('time_out_of_scope');
  assert.deepEqual((await db.query("SELECT status_commercial,status_operational,payment_status FROM bookings")).rows,[{status_commercial:'awaiting_acceptance',status_operational:'new',payment_status:'pending'}]);
});
