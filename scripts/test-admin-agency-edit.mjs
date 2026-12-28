import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const {PGlite}=await import(process.env.PGLITE_FIXTURE_DIR ? pathToFileURL(join(process.env.PGLITE_FIXTURE_DIR,'node_modules/@electric-sql/pglite/dist/index.js')).href : '@electric-sql/pglite')
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite()
const actor='00000000-0000-0000-0000-000000000001', owner='00000000-0000-0000-0000-000000000002', other='00000000-0000-0000-0000-000000000003', tour='00000000-0000-0000-0000-000000000004', vehicle='00000000-0000-0000-0000-000000000005', foreign='00000000-0000-0000-0000-000000000006', route='00000000-0000-0000-0000-000000000007', parent='00000000-0000-0000-0000-000000000008'
const rev='2026-12-28T00:00:00Z'
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table users(id uuid primary key,user_type text,is_active bool);
create table tours(id uuid primary key, owner_operator_id uuid, name text, approval_status text, updated_at timestamptz, is_active bool, quote_only bool);
create table transfers(id uuid primary key, owner_operator_id uuid, updated_at timestamptz, base_price numeric, modal text, pricing_mode text);
create table transfer_routes(id uuid primary key, owner_operator_id uuid, transfer_id uuid, approval_status text, updated_at timestamptz, origin_name text,destination_name text,default_price numeric, is_active bool);
create table vehicles(id uuid primary key, owner_operator_id uuid, approval_status text, updated_at timestamptz, name text, is_transport bool, is_tour_allowed bool,is_transfer_allowed bool,is_active bool);
create table vehicle_pricing_rules(id uuid default gen_random_uuid(),vehicle_id uuid,base_price numeric,service_type text,service_id uuid,region_id uuid,pricing_mode text,is_active bool,updated_at timestamptz default now());
create table audit_logs(user_id uuid,entity_type text,entity_id uuid,action_type text,old_values_json jsonb,new_values_json jsonb);
insert into users values ('${actor}','admin',true),('${owner}','operator',true),('${other}','operator',true);
insert into tours values ('${tour}','${owner}','original','approved','${rev}',true,false);
insert into vehicles values ('${vehicle}','${owner}','approved','${rev}','Carro',true,true,true,true),('${foreign}','${other}','approved','${rev}','Outro',true,true,true,true);
insert into transfers values ('${parent}','${owner}','${rev}',0,'terrestre','manual_quote');
insert into transfer_routes values ('${route}','${owner}','${parent}','pending','${rev}','A','B',0,false);
`)
await db.exec(readFileSync(new URL('../supabase/migrations/20261228203000_turiva_admin_editar_servico_agencia.sql', import.meta.url),'utf8'))
const call=(tipo,id,revision,patch,precos,pai=null,a=actor)=>db.query('select turiva_admin_editar_servico_agencia($1,$2,$3,$4,$5,$6,$7) as result',[a,tipo,id,revision,JSON.stringify(patch),pai===null?null:JSON.stringify(pai),precos===null?null:JSON.stringify(precos)])
await assert.rejects(call('passeio',tour,rev,{name:'x'},[{id:foreign,preco:100}]),/outra agência/)
await assert.rejects(call('passeio',tour,rev,{owner_operator_id:other},[]),/Campos/)
await assert.rejects(call('passeio',tour,rev,{name:'x'},[],null,owner),/exclusivo/)
let result=(await call('passeio',tour,rev,{name:'Corrigido'},[{id:vehicle,preco:123.45}])).rows[0].result
let t=(await db.query('select * from tours')).rows[0]
assert.equal(t.name,'Corrigido');assert.equal(t.owner_operator_id,owner);assert.equal(t.approval_status,'approved');assert.equal(t.is_active,true)
assert.equal(Number((await db.query('select base_price from vehicle_pricing_rules')).rows[0].base_price),123.45)
await assert.rejects(call('passeio',tour,rev,{name:'antigo'},[]),/Reabra/)
await call('rota',route,rev,{origin_name:'C',default_price:100},[{id:vehicle,preco:100}],{base_price:100,pricing_mode:'fixed_route'})
assert.equal((await db.query('select origin_name,approval_status from transfer_routes')).rows[0].approval_status,'pending')
assert.equal(Number((await db.query('select base_price from transfers')).rows[0].base_price),100)
await call('veiculo',vehicle,rev,{name:'Carro corrigido'},null)
assert.equal((await db.query('select count(*) from audit_logs')).rows[0].count,3)
// A falha da auditoria desfaz toda a edição e a alteração de preços.
const current=(await db.query("select updated_at::text as updated_at from tours")).rows[0].updated_at
await db.exec("alter table audit_logs add constraint impede_novo check (entity_type <> 'agency_service_passeio') not valid")
await assert.rejects(call('passeio',tour,current,{name:'Nao salvar'},[{id:vehicle,preco:300}]),/impede_novo/)
assert.equal((await db.query('select name from tours')).rows[0].name,'Corrigido')
assert.equal(Number((await db.query("select base_price from vehicle_pricing_rules where service_type='tour'")).rows[0].base_price),123.45)
const grants=await db.query("select has_function_privilege('anon','turiva_admin_editar_servico_agencia(uuid,text,uuid,timestamptz,jsonb,jsonb,jsonb)','execute') as anon, has_function_privilege('service_role','turiva_admin_editar_servico_agencia(uuid,text,uuid,timestamptz,jsonb,jsonb,jsonb)','execute') as service")
assert.equal(grants.rows[0].anon,false);assert.equal(grants.rows[0].service,true)
console.log('SQL test passed: autorização, propriedade, conflito, preços, rota, veículo, auditoria, grants')
await db.close()
