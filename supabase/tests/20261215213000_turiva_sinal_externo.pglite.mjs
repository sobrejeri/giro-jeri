import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const race=process.env.TURIVA_TEST_PG_RACE==='1';
const requireTest=createRequire(process.env.PGLITE_PACKAGE ?? import.meta.url);
// Endereço fixo do serviço descartável do CI: nunca use DATABASE_URL ou credenciais reais.
const novoCliente=async()=>{
 const {Client}=requireTest('pg');
 const c=new Client({host:'127.0.0.1',port:57641,database:'turiva_sinal_teste',user:'postgres',password:'turiva_sinal_teste',connectionTimeoutMillis:2500,statement_timeout:7000});
 await c.connect();return c;
};
const makeDb=async()=>{
 if(!race){const {PGlite}=requireTest('@electric-sql/pglite');return new PGlite();}
 const c=await novoCliente();return {exec:s=>c.query(s),query:(s,a)=>c.query(s,a),close:()=>c.end()};
};
const db=await makeDb();
const id=(n)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const A=id(1),U=id(2),O=id(3),B=id(10),D=id(11),C=id(12),L=id(13),CARD=id(14),V=id(15),OLD=id(16);
await db.exec(`
CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TYPE status_operational AS ENUM ('new','confirmed','assigned','awaiting_dispatch','en_route','in_progress','completed','cancelled');
CREATE TABLE users(id uuid primary key,user_type text,is_active bool);
CREATE TABLE bookings(id uuid primary key,user_id uuid,booking_mode text,service_type text,operator_id uuid,order_group_id uuid,shared_tour_agenda_only bool,status_commercial text,payment_status text,status_operational status_operational,cancelled_at timestamptz,booking_code text,service_datetime timestamp,payment_deadline_at timestamptz,acceptance_expires_at timestamptz,total_amount numeric,created_at timestamptz DEFAULT now(),payment_model text,service_date date,completed_at timestamptz,cancel_reason text);
CREATE TABLE booking_legs(booking_id uuid,operator_id uuid);
CREATE TABLE transfer_fleet_allocations(booking_id uuid,released_at timestamptz,hold_expires_at timestamptz);
CREATE FUNCTION booking_all_legs_accepted(uuid) RETURNS bool LANGUAGE sql AS 'SELECT true';
CREATE TABLE tour_quotes(booking_id uuid,user_id uuid,quoted_by_user_id uuid,status text,quoted_price numeric,special_notes text);
CREATE TABLE transfer_quotes(LIKE tour_quotes);
CREATE TABLE turiva_escolha_pagamento(booking_id uuid PRIMARY KEY,modo text);
CREATE TABLE turiva_pix_sinal(booking_id uuid primary key,tentativa uuid default gen_random_uuid(),vence timestamptz,codigo text,teste bool,aprovado timestamptz,revisao bool,mp text,embarque_por uuid,embarque_em timestamptz,fim_por uuid,fim_em timestamptz);
CREATE TABLE payments(booking_id uuid,status text,amount_gross numeric,currency text,gateway_transaction_id text,gateway_name text);
CREATE TABLE operational_assignments(booking_id uuid,driver_name text,driver_phone text,real_vehicle_text text,boarded_at timestamptz,started_at timestamptz,completed_at timestamptz);
CREATE SCHEMA turiva_sinal_piloto;
CREATE TABLE turiva_sinal_piloto.tentativa_real(tentativa_id uuid,reserva_id uuid,comprador_id uuid,valor_centavos bigint);
CREATE TABLE turiva_sinal_piloto.prova_real(tentativa_id uuid);
`);
const migrations = process.env.MIGRATIONS ?? new URL('../../supabase/migrations/',import.meta.url).pathname;
for (const path of ['175_booking_sinal_plans.sql','177_guard_booking_sinal_legacy_payment.sql','20261215201500_turiva_controle_sinal.sql','20261215211500_operador_saldo_presencial.sql']) {
 await db.exec(readFileSync(migrations+'/'+path,'utf8'));
}
await db.exec(readFileSync(process.env.EXTERNAL_MIGRATION ?? migrations+'/20261215213000_turiva_sinal_externo.sql','utf8'));
await db.exec(`
 INSERT INTO users VALUES ('${A}','admin',true),('${U}','customer',true),('${O}','customer',true);
 INSERT INTO bookings(id,user_id,booking_mode,service_type,operator_id,status_commercial,payment_status,status_operational,booking_code,service_datetime,total_amount)
 SELECT k,'${U}','private','tour','${A}','awaiting_payment','pending','assigned',k::text,now()+interval '10 days',200
 FROM unnest(ARRAY['${B}','${D}','${C}','${L}','${CARD}','${V}','${OLD}']::uuid[]) k;
 UPDATE bookings SET service_type='transfer' WHERE id='${V}';
 UPDATE bookings SET acceptance_expires_at=now()-interval '1 minute' WHERE id='${OLD}';
 INSERT INTO tour_quotes SELECT id,user_id,operator_id,'accepted',total_amount,null FROM bookings WHERE id NOT IN ('${C}','${V}');
 INSERT INTO transfer_quotes SELECT id,user_id,operator_id,'accepted',total_amount,'Ida e volta (mesmos passageiros, veículos e adicionais). Volta: trecho inverso.' FROM bookings WHERE id='${V}';
 INSERT INTO turiva_escolha_pagamento VALUES ('${L}','integral');
`);
const call=async (actor,action,booking=null,method=null,amount=null,ref=null,proof=false)=>(await db.query('SELECT public.turiva_sinal_externo($1,$2,$3,$4,$5,$6,$7) result',[actor,action,booking,method,amount,ref,proof])).rows[0].result;
const state=async (...x)=>(await call(...x)).estado;
const pix='pix_externo',ref='E'+'A'.repeat(31);
await db.exec('SET ROLE anon');
await assert.rejects(call(A,'listar'),/permission denied/);
await db.exec('RESET ROLE; SET ROLE service_role');
assert.equal((await call(A,'listar')).lista.length,3);
assert.equal(await state(U,'listar'),'indisponivel');
assert.equal(await state(A,'preparar',C,pix,null,null,true),'bloqueado');
assert.equal(await state(A,'preparar',L,pix,null,null,true),'bloqueado');
assert.equal(await state(A,'preparar',B,pix),'bloqueado');
assert.equal(await state(A,'preparar',B,pix,null,null,true),'pendente');
assert.equal(await state(U,'consulta',B),'pendente');
assert.equal(await state(O,'consulta',B),'indisponivel');
assert.equal(await state(A,'confirmar',B,pix,2999,ref,true),'bloqueado');
await db.exec('RESET ROLE');
await assert.rejects(db.exec(`INSERT INTO payments(booking_id) VALUES ('${B}')`),/não admite/);
await assert.rejects(db.exec(`INSERT INTO operational_assignments(booking_id) VALUES ('${B}')`),/sem_confirmacao/);
await db.exec('SET ROLE service_role');
assert.equal(await state(A,'confirmar',B,pix,3000,ref,true),'confirmado');
assert.equal(await state(A,'confirmar',B,pix,3000,ref,true),'confirmado');
assert.equal(await state(A,'preparar',D,pix,null,null,true),'pendente');
assert.equal(await state(A,'confirmar',D,pix,3000,ref,true),'bloqueado');
assert.equal((await call(U,'consulta',B)).saldo,17000);
assert.equal('referencia' in (await call(A,'consulta',B)),false);
assert.equal(await state(A,'preparar',V,pix,null,null,true),'bloqueado');
assert.equal(await state(A,'preparar',OLD,pix,null,null,true),'bloqueado');
const card='cartao_externo_1x';
assert.equal(await state(A,'preparar',CARD,card,null,null,true),'pendente');
assert.equal(await state(U,'consulta',CARD),'pendente');
assert.equal(await state(A,'confirmar',CARD,card,3000,'PAN-FAKE-123',true),'bloqueado');
assert.equal(await state(A,'confirmar',CARD,card,3000,'NSU:4100987',true),'confirmado');
assert.equal(await state(A,'confirmar',CARD,card,3000,'NSU:4100988',true),'bloqueado');
assert.equal(await state(U,'consulta',CARD),'confirmado');
await db.exec('RESET ROLE');
assert.equal((await db.query('SELECT count(*)::int n FROM payments')).rows[0].n,0);
await db.exec(`INSERT INTO operational_assignments(booking_id,driver_name,driver_phone,real_vehicle_text) VALUES ('${B}','SYNTHETIC','TEST','SYNTHETIC'); UPDATE bookings SET status_operational='in_progress' WHERE id='${B}'`);
await assert.rejects(db.exec(`UPDATE bookings SET status_operational='completed' WHERE id='${B}'`),/sinal_sem_saldo/);
const receive=(await db.query('SELECT public.turiva_controle_sinal($1,$2,$3,$4) result',[A,'receber',B,17000])).rows[0].result;
assert.equal(receive,'registrado');
await db.exec(`UPDATE bookings SET status_operational='completed' WHERE id='${B}'`);
// Simula a instalação do módulo de agrupamento após a atualização financeira.
const G1=id(17),G2=id(18);
await db.exec(`
 ALTER TABLE transfer_quotes ADD COLUMN id uuid DEFAULT gen_random_uuid();
 CREATE TABLE turiva_transfer_quote_group_legs(quote_id uuid);
 INSERT INTO bookings(id,user_id,booking_mode,service_type,operator_id,status_commercial,payment_status,status_operational,booking_code,service_datetime,total_amount)
 SELECT k,'${U}','private','transfer','${A}','awaiting_payment','pending','assigned',k::text,now()+interval '10 days',200
 FROM unnest(ARRAY['${G1}','${G2}']::uuid[]) k;
 INSERT INTO transfer_quotes(booking_id,user_id,quoted_by_user_id,status,quoted_price,special_notes)
 SELECT id,user_id,operator_id,'accepted',total_amount,null FROM bookings WHERE id IN ('${G1}','${G2}');
 INSERT INTO turiva_transfer_quote_group_legs SELECT id FROM transfer_quotes WHERE booking_id IN ('${G1}','${G2}');
`);
for(const trecho of [G1,G2]) assert.equal(await state(A,'preparar',trecho,pix,null,null,true),'bloqueado');
assert.equal((await db.query("SELECT count(*)::int n FROM booking_sinal_plans WHERE booking_id IN ($1,$2)",[G1,G2])).rows[0].n,0);
await db.exec("ALTER TABLE bookings ADD COLUMN people_count int; UPDATE bookings SET people_count=2");
await db.exec(readFileSync(migrations+'/20261216151000_turiva_dados_os_sinal_externo.sql','utf8'));
const ordem={total_centavos:20000,responsavel:{nome:'Pessoa Responsável',cpf:'52998224725'},responsavel_viaja:true,
 passageiros:[{nome:'Outra Pessoa',cpf:'11144477735'}]};
const ordemCall=async (actor,action,body)=>(await db.query("SELECT public.turiva_confirmar_sinal_com_ordem($1,$2,$3,'pix_externo',3000,$4,true,$5) j",[actor,action,D,'E'+'B'.repeat(31),body])).rows[0].j;
await db.exec('SET ROLE authenticated');
await assert.rejects(ordemCall(A,'listar',null),/permission denied/);
await assert.rejects(db.query('SELECT dados FROM public.turiva_dados_os_sinal_externo'),/permission denied/);
await db.exec('RESET ROLE; SET ROLE service_role');
assert.equal((await ordemCall(U,'confirmar',ordem)).estado,'indisponivel');
assert.equal((await ordemCall(A,'listar',null)).lista.find(r=>r.id===D).quantidade_passageiros,2);
for(const invalido of [null,{...ordem,total_centavos:10000},{...ordem,passageiros:[]},{...ordem,passageiros:[ordem.responsavel]}]){
 assert.equal((await ordemCall(A,'confirmar',invalido)).estado,'dados_ordem_invalidos');
}
assert.equal(await state(A,'consulta',D),'pendente');
assert.equal((await ordemCall(A,'confirmar',ordem)).novo,true);
assert.equal((await ordemCall(A,'confirmar',ordem)).novo,false);
assert.equal((await ordemCall(A,'confirmar',{...ordem,responsavel:{...ordem.responsavel,nome:'Outro Nome'}})).estado,'dados_ordem_invalidos');
const verOS=async()=> (await db.query('SELECT public.turiva_os_sinal_externo_resumo($1) j',[D])).rows[0].j;
assert.equal(await verOS(),null);
await db.exec('RESET ROLE');
assert.equal((await db.query('SELECT count(*)::int n FROM public.turiva_dados_os_sinal_externo')).rows[0].n,1);
await db.query('INSERT INTO operational_assignments(booking_id) VALUES ($1)',[D]);
await db.exec('SET ROLE service_role');
const resumo=await verOS();
assert.equal(resumo.responsavel.cpf,'***.***.***-25');
assert.equal(resumo.passageiros[0].cpf,'***.***.***-35');
assert.equal(resumo.saldo_centavos,17000);
assert.doesNotMatch(JSON.stringify(resumo),/52998224725|11144477735/);
await db.exec('RESET ROLE');
if(race){
 const source=readFileSync(migrations+'/20261215210000_pix_sinal_publico.sql','utf8');
 const productionFunction=source.slice(source.indexOf('create function public.turiva_pix_preparar('),source.indexOf('create function public.turiva_pix_gravar('));
 assert.ok(productionFunction.length>1000);
 await db.exec(productionFunction);
 const X=id(51),Y=id(52);
 await db.exec(`
 INSERT INTO bookings(id,user_id,booking_mode,service_type,operator_id,status_commercial,payment_status,status_operational,booking_code,service_datetime,total_amount)
 SELECT k,'${U}','private','tour','${A}','awaiting_payment','pending','assigned',k::text,now()+interval '10 days',200 FROM unnest(ARRAY['${X}','${Y}']::uuid[]) k;
 INSERT INTO tour_quotes SELECT id,user_id,operator_id,'accepted',total_amount,null FROM bookings WHERE id IN ('${X}','${Y}');
 `);
 const a=await novoCliente(),b=await novoCliente();
 const ext=(c,i)=>c.query("SELECT public.turiva_sinal_externo($1,'preparar',$2,'pix_externo',NULL,NULL,true) j",[A,i]).then(r=>r.rows[0].j);
 const online=(c,i)=>c.query("SELECT public.turiva_pix_preparar($1,$2,'sinal',20000) j",[i,U]).then(r=>r.rows[0].j);
 const aguardarTrava=async(c)=>{
  const pid=(await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  for(let i=0;i<60;i++){
   const l=(await db.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0];
   if(l?.wait_event_type==='Lock')return;
   await new Promise(r=>setTimeout(r,25));
  }
  assert.fail('a tentativa concorrente não aguardou a trava da reserva');
 };
 try{
  let pid=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  const espera=async()=>aguardarTrava({query:async()=>({rows:[{pid}]})});
  await a.query('BEGIN');
  assert.equal((await ext(a,X)).estado,'pendente');
  const disputante1=online(b,X);
  await espera();await a.query('COMMIT');
  assert.equal(await disputante1,null);
  await a.query('BEGIN');
  assert.equal((await online(a,Y)).estado,'emitir');
  const disputante2=ext(b,Y);
  await espera();await a.query('COMMIT');
  assert.equal((await disputante2).estado,'bloqueado');
  console.log('two PostgreSQL sessions share the booking lock in both orders');
 }finally{await a.query('ROLLBACK').catch(()=>{});await a.end();await b.end()}
}
await db.close();
console.log('external signal lifecycle and isolation assertions passed');
