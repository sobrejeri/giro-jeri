import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
try{
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create table public.users(id uuid primary key,user_type text,is_active bool);
create table public.bookings(id uuid primary key,user_id uuid,booking_code text,service_type text,booking_mode text,
  order_group_id uuid,status_commercial text,payment_status text);
create table public.payments(booking_id uuid);
create table public.transfer_fleet_resources(id uuid primary key,kind text,active bool,operator_id uuid);
create table public.transfer_fleet_allocations(booking_id uuid,operator_id uuid,driver_id uuid,vehicle_id uuid,
  booked_during tstzrange,released_at timestamptz,hold_expires_at timestamptz);`);
for(const nome of ['175_booking_sinal_plans','177_guard_booking_sinal_legacy_payment','180_escopo_sinal_piloto_privado','184_piloto_sinal_real_reserva_unica','185_leitura_estado_pix_piloto_real','186_encerrar_tentativa_pix_privado'])
  await db.exec(fs.readFileSync('supabase/migrations/'+nome+'.sql','utf8'));
const id=x=>'10000000-0000-4000-8000-'+String(x).padStart(12,'0');
const [b,a,c,d,v,t]=[1,2,3,4,5,6].map(id);
await db.query("insert into users values($1,'admin',true),($2,'tourist',true)",[a,c]);
await db.query("insert into bookings values($1,$2,'HML-SINAL-DEMO01','transfer','private',null,'awaiting_payment','pending')",[b,c]);
await db.query("insert into booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min) values($1,$2,$3,'embarque',667,100,567,1500,0)",[b,a,d]);
const pedir=async (r=b,adm=a,token=t)=>(await db.query('select reivindicar_sinal_real_privado($1,$2,$3) as r',[r,adm,token])).rows[0].r;
const fechar=async (res,token,quando=new Date().toISOString())=>(await db.query(
'select encerrar_sinal_real_privado_sem_cobranca($1,$2,$3) as r',[res,token,quando])).rows[0].r;
const sem=new Date().toISOString();
assert.equal(await fechar(b,t,sem),false);
await db.query("insert into turiva_sinal_piloto.escopo(booking_id,comprador_id,admin_id,criado_em,expira_em,ativo) values($1,$2,$3,now()-interval '60 minutes',now()+interval '25 minutes',true)",[b,c,a]);
await db.query("insert into turiva_sinal_piloto.tentativa_real(reserva_id,comprador_id,admin_id,tentativa_id,criado_em,vence_em) values($1,$2,$3,$4,now()-interval '32 minutes',now()-interval '1 minute')",[b,c,a,t]);
assert.equal(await fechar(b,t),false);
await db.query("update turiva_sinal_piloto.tentativa_real set criado_em=now()-interval '40 minutes',vence_em=now()-interval '9 minutes' where tentativa_id=$1",[t]);
await db.query("insert into turiva_sinal_piloto.referencia_real(tentativa_id,pagamento_id) values($1,'123')",[t]);
assert.equal(await fechar(b,t),false);
// Fixture local: retira o vínculo usado exclusivamente no caso negativo acima.
await db.query("delete from turiva_sinal_piloto.referencia_real where tentativa_id=$1",[t]);
assert.equal(await fechar(b,t,new Date(Date.now()+300000).toISOString()),false);
await db.exec('set role authenticated');
await assert.rejects(fechar(b,t),x=>x.code==='42501');
await db.exec('reset role');
assert.equal(await fechar(b,id(99)),false);
assert.equal(await fechar(b,t),true);
assert.equal(await fechar(b,t),false);
assert.equal((await db.query('select ativo from turiva_sinal_piloto.escopo')).rows[0].ativo,false);
assert.equal((await db.query('select count(*)::int n from turiva_sinal_piloto.tentativa_real')).rows[0].n,1);
assert.equal((await db.query('select count(*)::int n from public.payments')).rows[0].n,0);
assert.equal((await db.query('select status_commercial from public.bookings')).rows[0].status_commercial,'awaiting_payment');
const b2=id(21),b3=id(31),t2=id(22),t3=id(32);
await db.query("insert into bookings values($1,$3,'HML-SINAL-DEMO02','transfer','private',null,'awaiting_payment','pending'),($2,$3,'HML-SINAL-DEMO03','transfer','private',null,'awaiting_payment','pending')",[b2,b3,c]);
const reservaUnica=async (b,t)=>db.query("insert into turiva_sinal_piloto.tentativa_real(reserva_id,comprador_id,admin_id,tentativa_id,criado_em,vence_em) values($1,$2,$3,$4,now(),now()+interval '30 minutes')",[b,c,a,t]);
await reservaUnica(b2,t2);
await assert.rejects(reservaUnica(b3,t3),x=>x.code==='23505');
assert.equal((await db.query('select count(*)::int n from turiva_sinal_piloto.tentativa_real')).rows[0].n,2);
console.log('encerramento verificável preserva o histórico e autoriza no máximo uma tentativa aberta');
}finally{await db.close();}

