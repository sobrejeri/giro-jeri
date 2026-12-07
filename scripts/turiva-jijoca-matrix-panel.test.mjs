import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { firstVehicleMatrixBody, usesFirstVehicleMatrix, JIJOCA_OUTBOUND } from '../packages/admin/src/lib/jijocaFirstVehicleMatrix.js';
import { saveJijocaFirstVehicleMatrix } from '../packages/api/src/services/jijocaFirstVehicleMatrix.js';
const require = process.env.PGLITE_FIXTURE_DIR
  ? createRequire(join(process.env.PGLITE_FIXTURE_DIR, 'package.json')) : createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const sql = await readFile(new URL('../supabase/migrations/174_jijoca_first_vehicle_matrix.sql', import.meta.url), 'utf8');

const HILUX = 'dfc630a3-7f73-4d8e-bedc-0ec30339afef';
const JARDINEIRA = 'b981fa54-1f11-4d8d-acf1-4d6d6c0a2161';
const REVERSE = '835496e7-091d-417c-a04d-75107969af33';
const stamp = '2026-12-07T12:30:00.012345+00:00';
const route = {id: JIJOCA_OUTBOUND, is_active: true, quote_only: false, updated_at: stamp};
const models = [{id:HILUX}, {id:JARDINEIRA}];
const complete = {[HILUX]:'200,00',[JARDINEIRA]:'200.00'};

test('painel exige dois preços, preserva centavos e só ativa para a primeira tabela da ida', () => {
  assert.equal(usesFirstVehicleMatrix(route, []), true);
  assert.equal(usesFirstVehicleMatrix({...route,id:REVERSE}, []), false);
  assert.equal(usesFirstVehicleMatrix({...route,quote_only:true}, []), false);
  assert.equal(usesFirstVehicleMatrix(route,[{service_id:route.id,is_active:false}]),false);
  assert.throws(() => firstVehicleMatrixBody(route,models,{[HILUX]:'200'}));
  assert.throws(() => firstVehicleMatrixBody(route,models,{...complete,[HILUX]:'200.001'}));
  assert.throws(() => firstVehicleMatrixBody(route,[models[0],models[0]],complete));
  assert.deepEqual(firstVehicleMatrixBody(route,models,complete),{
    expected_updated_at:stamp,hilux_cents:20000,jardineira_cents:20000,
  });
});

test('da entrada do painel ao banco isolado: rollback, escopo, revisão e repetição', async t => {
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE transfers(id int PRIMARY KEY,is_active boolean,modal text);
    CREATE TABLE transfer_routes(id uuid PRIMARY KEY,transfer_id int,is_active boolean,quote_only boolean,default_price numeric, updated_at timestamptz);
    CREATE TABLE vehicles(id uuid PRIMARY KEY,is_active boolean,is_transfer_allowed boolean,is_transport boolean,modal text);
    CREATE TABLE vehicle_pricing_rules(vehicle_id uuid,service_type text,service_id uuid,
      region_id uuid,pricing_mode text,base_price numeric CHECK (base_price<>201),is_active boolean);
    GRANT SELECT, UPDATE ON transfer_routes TO service_role;
    GRANT SELECT, UPDATE ON transfers, vehicles TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON vehicle_pricing_rules TO service_role;
    INSERT INTO transfers VALUES(1,true,'terrestre');
    INSERT INTO transfer_routes VALUES
      ('${JIJOCA_OUTBOUND}',1,true,false,250,'${stamp}'),
      ('${REVERSE}',1,true,false,260,'${stamp}');
    INSERT INTO vehicles VALUES
      ('${HILUX}',true,true,true,'terrestre'),
      ('${JARDINEIRA}',true,true,true,'terrestre');
  `);
  await db.exec(sql);
  const count = async()=>Number((await db.query('SELECT count(*) FROM vehicle_pricing_rules')).rows[0].count);
  const invoke = 'SELECT public.save_jijoca_first_vehicle_matrix($1,$2,$3,$4) AS result';
  for (const role of ['anon','authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    await assert.rejects(db.query(invoke,[route.id,stamp,20000,20000]),{code:'42501'});
    await db.exec('RESET ROLE');
  }
  let calls = 0;
  const handler = saveJijocaFirstVehicleMatrix({rpc: async (name,args) => {
    assert.equal(name,'save_jijoca_first_vehicle_matrix');
    calls++;
    await db.exec('SET ROLE service_role');
    try {
      const result = await db.query(invoke,[args.p_route,args.p_expected_updated_at,args.p_hilux_cents,args.p_jardineira_cents]);
      return {data:result.rows[0].result};
    } catch(error) { return {error}; }
    finally { await db.exec('RESET ROLE'); }
  }});
  const submit = async (body, id=route.id) => {
    const response = {status(code) { this.code = code; return this; },json(payload){return [this.code,payload];}};
    return handler({params:{id},body},response,err=>{throw err;});
  };
  const body = firstVehicleMatrixBody(route,models,complete);
  assert.equal((await submit({ ...body, jardineira_cents:0 }))[0],400);
  assert.equal((await submit(body,REVERSE))[0],404);
  assert.equal(calls,0);
  assert.equal((await submit({...body,expected_updated_at:'2026-12-07T12:29:00Z'}))[0],409);
  await db.exec("INSERT INTO vehicles VALUES ('a0000000-0000-0000-0000-000000000001',true,true,true,'terrestre')");
  assert.equal((await submit(body))[0],409);
  await db.exec("DELETE FROM vehicles WHERE id='a0000000-0000-0000-0000-000000000001'");
  await assert.rejects(submit({...body,jardineira_cents:20100}),{code:'23514'});
  assert.equal(await count(),0);
  assert.deepEqual(await submit(body),[201,{saved:true}]);
  assert.equal((await submit(body))[0],409);
  assert.equal(await count(),2);
  const prices = await db.query('SELECT service_id,base_price FROM vehicle_pricing_rules ORDER BY vehicle_id');
  assert.deepEqual(prices.rows.map(x=>[x.service_id,Number(x.base_price)]),Array(2).fill([route.id,200]));
  const fallbacks = await db.query('SELECT default_price FROM transfer_routes ORDER BY default_price');
  assert.deepEqual(fallbacks.rows.map(r=>Number(r.default_price)),[250,260]);
  await assert.rejects(db.exec(`INSERT INTO vehicle_pricing_rules SELECT * FROM vehicle_pricing_rules WHERE vehicle_id='${HILUX}'`),{code:'23505'});
});

test('conflito com outro escritor é retornado como revisão, sem retry automático', async () => {
  let calls = 0;
  const handler = saveJijocaFirstVehicleMatrix({ rpc: async () => {
    calls++;
    return {error:{code:'55P03'}};
  }});
  const res = {status(code) {assert.equal(code,409);return this;},json(){}};
  await handler({params:{id:route.id},body:firstVehicleMatrixBody(route,models,complete)},res,assert.fail);
  assert.equal(calls,1);
});
