import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
const db=new PGlite(), b='10000000-0000-4000-8000-000000000001', u='10000000-0000-4000-8000-000000000002',
 d='10000000-0000-4000-8000-000000000003', v='10000000-0000-4000-8000-000000000004';
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create table users(id uuid primary key);
create table bookings(id uuid primary key,user_id uuid,service_type text,booking_mode text,status_commercial text,payment_status text,order_group_id uuid);
create table transfer_fleet_resources(id uuid primary key,kind text,active bool,operator_id uuid);
create table transfer_fleet_allocations(booking_id uuid,operator_id uuid,driver_id uuid,vehicle_id uuid,booked_during tstzrange,released_at timestamptz,hold_expires_at timestamptz);
insert into users values('${u}');insert into bookings values('${b}','${u}','transfer','private','awaiting_payment','pending',null);
insert into transfer_fleet_resources values('${d}','driver',true,'${u}'),('${v}','vehicle',true,'${u}');
insert into transfer_fleet_allocations values('${b}','${u}','${d}','${v}',tstzrange(now()+interval '1 hour',now()+interval '2 hours'),null,now()+interval '40 minutes');`);
for(const name of ['175_booking_sinal_plans','179_ler_agenda_sinal_hml']) await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'));
await db.exec(`insert into booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min)
values('${b}','${u}','${d}','embarque',45000,6750,38250,1500,1440)`);
const s=(buyer=u)=>`select ler_agenda_sinal_hml('${b}','${buyer}') as x`;
const read=async id=>(await db.query(s(id))).rows[0].x.estado;
await db.exec('set role authenticated'); await assert.rejects(db.query(s()),e=>e.code==='42501');
await db.exec('set role service_role');assert.equal(await read(),'protegida');assert.equal(await read(d),'indisponivel');
await db.exec('reset role; update transfer_fleet_resources set active=false where kind=\'driver\';');
assert.equal(await read(),'indisponivel');
await db.exec("update transfer_fleet_resources set active=true; update transfer_fleet_allocations set hold_expires_at=now()-interval '1 minute';");
assert.equal(await read(),'indisponivel');
console.log('5 verificações da agenda no PostgreSQL descartável passaram.');await db.close();
