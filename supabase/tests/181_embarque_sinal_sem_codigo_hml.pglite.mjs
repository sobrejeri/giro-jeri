import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
const db=new PGlite(), id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'), b=id(1),adm=id(2),op=id(3),t=id(4);
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create table users(id uuid primary key,user_type text,is_active boolean);
 create table bookings(id uuid primary key,booking_code text,service_type text,booking_mode text,status_commercial text,order_group_id uuid,completion_pin text);
 insert into users values('${adm}','admin',true),('${op}','operator',true);
 insert into bookings values('${b}','HML-SINAL-ABCDE1','transfer','private','awaiting_payment',null,'prova-fixture');`);
for(const m of ['175_booking_sinal_plans','178_booking_sinal_attempts','181_embarque_sinal_sem_codigo_hml'])
  await db.exec(fs.readFileSync('supabase/migrations/'+m+'.sql','utf8'));
await db.exec(`insert into booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min)
 values('${b}','${adm}','demo','embarque',45000,6750,38250,1500,1440);
 insert into booking_sinal_attempts(id,booking_id,metodo,valor_centavos) values('${t}','${b}','pix',6750);`);
const marcar=(autor=adm,ok=true)=>db.query('select * from registrar_embarque_sinal_hml($1,$2,$3)',[b,autor,ok]);
await db.exec('set role authenticated');await assert.rejects(marcar(),e=>e.code==='42501');
await db.exec('set role service_role');await assert.rejects(marcar(op),e=>e.code==='42501');
await assert.rejects(marcar(adm,false),e=>e.code==='42501');
await assert.rejects(marcar(),e=>e.code==='22023');
await db.query("insert into booking_sinal_provas_hml(tentativa_id,referencia_mp,aprovado_em) values($1,'999',now())",[t]);
const um=(await marcar()).rows[0];assert.equal(um.registrado_por,adm);
assert.deepEqual((await marcar()).rows[0],um);
await db.exec('reset role');const anterior=(await db.query('select status_commercial,completion_pin from bookings')).rows[0];
assert.deepEqual(anterior,{status_commercial:'awaiting_payment',completion_pin:'prova-fixture'});
await db.exec("update bookings set booking_code='RESERVA-NORMAL'");
await assert.rejects(marcar(),e=>e.code==='22023');
console.log('8 cenários de embarque sem código em homologação passaram.');await db.close();
