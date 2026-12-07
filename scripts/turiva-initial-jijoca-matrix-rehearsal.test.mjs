import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import test from 'node:test';
const require=process.env.PGLITE_FIXTURE_DIR
  ?createRequire(join(process.env.PGLITE_FIXTURE_DIR,'package.json')):createRequire(import.meta.url);
const {PGlite}=require('@electric-sql/pglite');
const sql=await readFile(new URL('./turiva-initial-jijoca-matrix-rehearsal.sql',import.meta.url),'utf8');
test('Jeri to Jijoca initial matrix does not partly write or rewrite existing prices',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
   CREATE TABLE transfers(id int,is_active boolean,modal text);
   CREATE TABLE transfer_routes(id uuid,transfer_id int,is_active boolean,quote_only boolean,default_price numeric);
   CREATE TABLE vehicles(id uuid,is_active boolean,is_transfer_allowed boolean,is_transport boolean,modal text);
   CREATE TABLE vehicle_pricing_rules(vehicle_id uuid,service_type text,service_id uuid,region_id uuid,pricing_mode text,base_price numeric,
      is_active boolean CHECK (base_price<>201), UNIQUE(service_type,service_id,vehicle_id));
   INSERT INTO transfers VALUES(1,true,'terrestre');
   INSERT INTO transfer_routes VALUES
      ('850a3dfe-4e22-4281-b33e-001affa6178f',1,true,false,250),
      ('835496e7-091d-417c-a04d-75107969af33',1,true,false,260);
   INSERT INTO vehicles VALUES
      ('dfc630a3-7f73-4d8e-bedc-0ec30339afef',true,true,true,'terrestre'),
      ('b981fa54-1f11-4d8d-acf1-4d6d6c0a2161',true,true,true,'terrestre');
 `);
 // The test engine owns both tables exclusively. Never call this against a live project.
 const run=async (...params)=>(await db.query(sql,params)).rows[0];
 const count=async()=>Number((await db.query('SELECT count(*) FROM vehicle_pricing_rules')).rows[0].count);
 assert.deepEqual(await run(250,200,null),{result:'both_fares_required',rows_written:0});
 assert.deepEqual(await run(250,200,200.001),{result:'both_fares_required',rows_written:0});
 assert.deepEqual(await run(251,200,200),{result:'route_or_baseline_changed',rows_written:0});
 await db.exec("INSERT INTO vehicles VALUES ('a0000000-0000-0000-0000-000000000001',true,true,true,'terrestre')");
 assert.deepEqual(await run(250,200,200),{result:'vehicle_scope_changed',rows_written:0});
 await db.exec("DELETE FROM vehicles WHERE id='a0000000-0000-0000-0000-000000000001'");
 // Inject a DB constraint failure on one of the two otherwise valid values.
 await assert.rejects(run(250,200,201));
 assert.equal(await count(),0,'failed second price must not leave the first active');
 assert.deepEqual(await run(250,200,200),{result:'matrix_rehearsed',rows_written:2});
 assert.deepEqual(await run(250,210,210),{result:'matrix_already_exists',rows_written:0});
 const rows=(await db.query('SELECT service_id,base_price FROM vehicle_pricing_rules ORDER BY vehicle_id')).rows;
 assert.deepEqual(rows.map(x=>[x.service_id,Number(x.base_price)]),Array(2).fill(['850a3dfe-4e22-4281-b33e-001affa6178f',200]));
 assert.deepEqual((await db.query('SELECT default_price FROM transfer_routes ORDER BY default_price')).rows.map(x=>Number(x.default_price)),[250,260]);
});
