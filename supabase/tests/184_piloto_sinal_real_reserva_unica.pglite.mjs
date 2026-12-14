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
for(const nome of ['175_booking_sinal_plans','177_guard_booking_sinal_legacy_payment','180_escopo_sinal_piloto_privado','184_piloto_sinal_real_reserva_unica','185_leitura_estado_pix_piloto_real'])
  await db.exec(fs.readFileSync('supabase/migrations/'+nome+'.sql','utf8'));
const id=x=>'10000000-0000-4000-8000-'+String(x).padStart(12,'0');
const [b,a,c,d,v,t]=[1,2,3,4,5,6].map(id);
await db.query("insert into users values($1,'admin',true),($2,'tourist',true)",[a,c]);
await db.query("insert into bookings values($1,$2,'HML-SINAL-DEMO01','transfer','private',null,'awaiting_payment','pending')",[b,c]);
await db.query("insert into booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min) values($1,$2,$3,'embarque',667,100,567,1500,0)",[b,a,d]);
const pedir=async (r=b,adm=a,token=t)=>(await db.query('select reivindicar_sinal_real_privado($1,$2,$3) as r',[r,adm,token])).rows[0].r;
assert.equal((await pedir()).estado,'indisponivel');
await db.query('insert into turiva_sinal_piloto.escopo(booking_id,comprador_id,admin_id,expira_em,ativo) values($1,$2,$3,now()+interval \'50 minutes\',true)',[b,c,a]);
assert.equal((await pedir()).estado,'indisponivel');
await db.query("insert into transfer_fleet_resources values($1,'driver',true,$3),($2,'vehicle',true,$3)",[d,v,a]);
await db.query("insert into transfer_fleet_allocations values($1,$2,$3,$4,tstzrange(now()+interval '1 hour',now()+interval '2 hours'),null,now()+interval '20 minutes')",[b,a,d,v]);
assert.equal((await pedir()).estado,'indisponivel');
await db.exec("update transfer_fleet_allocations set hold_expires_at=now()+interval '45 minutes'");
assert.equal((await pedir(b,c)).estado,'indisponivel');
await db.exec('set role authenticated');
await assert.rejects(pedir(),e=>e.code==='42501');
await db.exec('reset role');
await assert.rejects(db.query('insert into payments values($1)',[b]),e=>e.code==='23514');
const r=await pedir();
assert.equal(r.estado,'reivindicada');
assert.equal(r.valor_centavos,100);
assert.equal((await pedir(b,a,id(99))).estado,'ja_reservada');
assert.equal((await db.query('update transfer_fleet_allocations set released_at=now() where booking_id=$1 returning booking_id',[b])).rows.length,0);
assert.equal((await db.query('update transfer_fleet_allocations set hold_expires_at=null where booking_id=$1 returning booking_id',[b])).rows.length,0);
await db.query("insert into transfer_fleet_allocations values($1,$2,$3,$4,tstzrange(now()+interval '3 hours',now()+interval '4 hours'),null,now()+interval '45 minutes')",[id(30),a,d,v]);
assert.equal((await db.query('update transfer_fleet_allocations set released_at=now() where booking_id=$1 returning booking_id',[id(30)])).rows.length,1);
const vincular=async (res,mp,vence)=>(await db.query('select vincular_sinal_real_privado($1,$2,$3,$4) as r',[res,t,mp,vence])).rows[0].r;
assert.equal(await vincular(id(20),'11',r.vence_em),false);
assert.equal(await vincular(b,'11',r.vence_em),true);
assert.equal(await vincular(b,'11',r.vence_em),true);
assert.equal(await vincular(b,'12',r.vence_em),false);
const provar=async (pg,data)=>(await db.query('select registrar_prova_sinal_real_privado($1,$2,$3,$4) as r',[b,t,pg,data])).rows[0].r;
const momento=new Date().toISOString();
assert.equal(await provar('12',momento),false);
assert.equal(await provar('11',momento),true);
assert.equal(await provar('11',momento),true);
const l=async (actor)=>(await db.query('select ler_estado_pix_piloto_real($1,$2) as r',[b,actor])).rows[0].r;
assert.equal((await l(c)).estado,'sinal_real_confirmado');
assert.equal((await l(id(99))).estado,'indisponivel');
assert.equal((await db.query("select ler_vinculo_pix_piloto_real($1,'11') as r",[b])).rows[0].r.pagamento_id,'11');
assert.equal((await db.query('select count(*)::int as n from payments')).rows[0].n,0);
assert.equal((await db.query('select payment_status from bookings')).rows[0].payment_status,'pending');
console.log('piloto de R$1: escopo, agenda, tentativa única, vínculo imutável e legado preservado');
}finally{await db.close();}
