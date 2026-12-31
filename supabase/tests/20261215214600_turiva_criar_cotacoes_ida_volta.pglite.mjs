import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const {PGlite}=createRequire(process.env.PGLITE_PACKAGE ?? import.meta.url)('@electric-sql/pglite');
const db=new PGlite();
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.users(id uuid PRIMARY KEY,is_active bool NOT NULL);
CREATE TABLE public.transfer_quotes(id uuid PRIMARY KEY,user_id uuid,region_id uuid,service_date date,service_time time,status text,booking_id uuid);
INSERT INTO public.users VALUES ('${id(1)}',true),('${id(2)}',true);
INSERT INTO public.transfer_quotes VALUES
 ('${id(11)}','${id(1)}','${id(5)}','2099-01-01','10:00','pending_quote',null),
 ('${id(12)}','${id(1)}','${id(5)}','2099-01-02','14:00','pending_quote',null),
 ('${id(13)}','${id(2)}','${id(5)}','2099-01-02','16:00','pending_quote',null),
 ('${id(14)}','${id(1)}','${id(5)}','2099-01-03','16:00','pending_quote',null),
 ('${id(15)}','${id(1)}','${id(5)}','2099-01-04','16:00','accepted',null);`);
await db.exec(readFileSync(process.env.GROUP_MIGRATION ?? new URL('../migrations/20261215214500_turiva_transfer_quote_groups.sql',import.meta.url),'utf8'));
const call=(a=11,b=12)=>db.query('SELECT public.turiva_agrupar_cotacoes_transfer($1,$2,$3) j',[id(1),id(a),id(b)]).then(x=>x.rows[0].j);
await db.exec('SET ROLE authenticated');
await assert.rejects(call(),/permission denied/);
await db.exec('RESET ROLE; SET ROLE service_role');
assert.equal((await call(11,13)).estado,'indisponivel');
assert.equal((await call(12,11)).estado,'bloqueado');
assert.equal((await call(11,15)).estado,'bloqueado');
const grouped=await call();
assert.deepEqual(grouped.trechos.map(t=>[t.direcao,t.estado,t.data,t.hora]),[['ida','pending_quote','2099-01-01','10:00:00'],['volta','pending_quote','2099-01-02','14:00:00']]);
assert.equal((await call(11,14)).estado,'bloqueado');
await db.exec('RESET ROLE');
await db.query('UPDATE public.transfer_quotes SET status=$1 WHERE id=$2',['accepted',id(11)]);
await assert.rejects(db.query('UPDATE public.transfer_quotes SET user_id=$1 WHERE id=$2',[id(2),id(11)]),/foreign key/);
const after=await call();
assert.equal(after.grupo_id,grouped.grupo_id);
assert.deepEqual(after.trechos.map(t=>t.estado),['accepted','pending_quote']);
assert.equal((await db.query('SELECT count(*)::int n FROM public.turiva_transfer_quote_groups')).rows[0].n,1);

await db.exec(`
ALTER TABLE transfer_quotes ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE transfer_quotes ADD COLUMN origin_place_id text,ADD COLUMN origin_place_name text,ADD COLUMN origin_latitude numeric,ADD COLUMN origin_longitude numeric,ADD COLUMN origin_address_text text,ADD COLUMN destination_place_id text,ADD COLUMN destination_place_name text,ADD COLUMN destination_latitude numeric,ADD COLUMN destination_longitude numeric,ADD COLUMN destination_address_text text,ADD COLUMN people_count int,ADD COLUMN luggage_count int,ADD COLUMN special_notes text,ADD COLUMN source_channel text,ADD COLUMN route_id uuid;
ALTER TABLE users ADD COLUMN user_type text NOT NULL DEFAULT 'tourist';
UPDATE users SET user_type='operator' WHERE id='${id(2)}';
CREATE TABLE transfers(id uuid,region_id uuid,is_active bool);
CREATE TABLE transfer_routes(id uuid,transfer_id uuid,is_active bool,quote_only bool,origin_name text,destination_name text);
INSERT INTO transfers VALUES ('${id(30)}','${id(5)}',true);
INSERT INTO transfer_routes VALUES ('${id(31)}','${id(30)}',true,true,'Jijoca','Preá');
CREATE TABLE system_settings(setting_key text,setting_value text);
`);
await db.exec(readFileSync(process.env.PAIR_MIGRATION ?? new URL('../migrations/20261215214600_turiva_criar_cotacoes_ida_volta.sql',import.meta.url),'utf8'));
const out={route_id:id(31),region_id:id(5),special_notes:'Cadeirinha',origin_place_name:'Jijoca',destination_place_name:'Preá',origin_latitude:-2.7,destination_latitude:-2.8,service_date:'2099-01-08',service_time:'10:00',people_count:2};
const pair=(p=out,date='2099-01-09',time='14:00',key=id(20),actor=id(1))=>db.query('SELECT public.turiva_criar_cotacoes_ida_volta($1,$2,$3,$4,$5) j',[actor,key,p,date,time]).then(x=>x.rows[0].j);
await db.exec('SET ROLE authenticated');
await assert.rejects(pair(),/permission denied/);
await db.exec('RESET ROLE; SET ROLE service_role');
assert.equal((await pair(out,'2099-01-09','14:00',id(20),id(2))).estado,'indisponivel');
assert.equal((await pair({...out,status:'accepted'})).estado,'invalido');
assert.equal((await pair({...out,origin_place_name:'Fortaleza'})).estado,'invalido');
assert.equal((await pair(out,'2099-01-08','08:00')).estado,'invalido');
const one=await pair();
assert.equal(one.novo,true);
assert.equal(one.rota_ida,'Jijoca → Preá');
assert.deepEqual(one.trechos.map(t=>t.estado),['pending_quote','pending_quote']);
assert.equal((await pair()).novo,false);
assert.equal((await pair()).grupo_id,one.grupo_id);
assert.equal((await pair({...out,people_count:3})).estado,'conflito');
await db.exec('RESET ROLE');
const inverse=await db.query('SELECT origin_place_name,destination_place_name,origin_latitude,destination_latitude,booking_id,special_notes FROM transfer_quotes WHERE id=$1',[one.trechos[1].cotacao_id]);
assert.deepEqual(inverse.rows[0],{origin_place_name:'Preá',destination_place_name:'Jijoca',origin_latitude:'-2.8',destination_latitude:'-2.7',booking_id:null,special_notes:'Cadeirinha'});
assert.equal((await db.query('SELECT count(*)::int n FROM transfer_quotes')).rows[0].n,7);
// A migração de locais mantém a atomicidade e o isolamento do RPC.
await db.exec(`
CREATE TABLE tours(id uuid);
CREATE TABLE regions(id uuid,is_active bool);
INSERT INTO regions VALUES ('${id(5)}',true),('${id(6)}',true),('${id(7)}',true);
ALTER TABLE transfers ADD COLUMN region_ids uuid[];
ALTER TABLE transfer_routes ADD COLUMN owner_operator_id uuid;
ALTER TABLE users ADD COLUMN region_ids uuid[];
UPDATE users SET region_ids=ARRAY['${id(6)}'::uuid] WHERE id='${id(2)}';
CREATE TABLE operator_service_preferences(id uuid, operator_id uuid, entity_type text, entity_id uuid,is_active bool);
`);
await db.exec(readFileSync(new URL('../migrations/20270112100000_turiva_locais_por_servico.sql',import.meta.url),'utf8'));
await db.exec('SET ROLE authenticated');await assert.rejects(pair(),/permission denied/);await db.exec('RESET ROLE');
const nova={...out,region_id:id(6)};
assert.equal((await pair(nova,'2099-01-09','14:00',id(21))).estado,'invalido');
await db.exec(`INSERT INTO operator_service_preferences VALUES ('${id(40)}','${id(2)}','transfer','${id(31)}',true,ARRAY['${id(6)}'::uuid]);`);
const personalizada=await pair(nova,'2099-01-09','14:00',id(21));
assert.equal(personalizada.novo,true);
assert.equal((await pair(nova,'2099-01-09','14:00',id(21))).novo,false);
assert.equal((await db.query('select count(*)::int n from transfer_quotes where region_id=$1',[id(6)])).rows[0].n,2);
await db.exec(`UPDATE operator_service_preferences SET is_active=false; UPDATE transfer_routes SET display_region_ids=ARRAY['${id(7)}'::uuid];`);
assert.equal((await pair(nova,'2099-01-09','14:00',id(22))).estado,'invalido');
assert.equal((await pair(out,'2099-01-09','14:00',id(22))).estado,'invalido');
assert.equal((await pair({...out,region_id:id(7)},'2099-01-09','14:00',id(22))).novo,true);
assert.equal((await db.query('select count(*)::int n from transfer_quotes where region_id=$1',[id(7)])).rows[0].n,2);
await db.close();
console.log('transfer grouping and automatic submission checks passed');
