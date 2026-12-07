import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

const require = process.env.PGLITE_FIXTURE_DIR
  ? createRequire(join(process.env.PGLITE_FIXTURE_DIR,'package.json'))
  : createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const sql = await readFile(new URL('./turiva-operational-daily-source.sql',import.meta.url),'utf8');

test('operational census uses Fortaleza midnight, excludes marked pilots and never claims receipts or delivery',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    CREATE TABLE bookings(id int,service_type text,created_at timestamptz,completed_at timestamptz,status_operational text,shared_tour_agenda_only boolean);
    CREATE TABLE private_shared_tour_acceptance_scope(booking_id int);
    CREATE TABLE private_transfer_operation_scope(booking_id int);
    CREATE TABLE transfer_private_pix_pilot(booking_id int);
    CREATE TABLE parking_reservations(created_at timestamptz,accepted_at timestamptz,completed_at timestamptz,status text,policy_snapshot jsonb);
    CREATE TABLE tour_quotes(quoted_at timestamptz);
    CREATE TABLE transfer_quotes(quoted_at timestamptz);
    INSERT INTO bookings VALUES
      (1,'tour','2026-12-01T03:00:00Z','2026-12-01T23:00:00Z','completed',false),
      (2,'tour','2026-12-01T02:59:59Z',NULL,'new',false),
      (3,'tour','2026-12-01T09:00:00Z',NULL,'new',true),
      (4,'transfer','2026-12-01T10:00:00Z',NULL,'new',false),
      (5,'transfer','2026-12-02T03:00:00Z',NULL,'new',false),
      (6,'transfer','2026-12-01T11:00:00Z',NULL,'new',false),
      (7,'transfer','2026-11-29T11:00:00Z','2026-12-02T02:59:59Z','completed',false);
    INSERT INTO private_transfer_operation_scope VALUES(4);
    INSERT INTO parking_reservations VALUES
      ('2026-12-01T03:00:00Z','2026-12-01T04:00:00Z','2026-12-01T06:00:00Z','completed','{}'),
      ('2026-12-01T04:00:00Z',NULL,NULL,'awaiting_partner','{"turiva_private_pilot":true}'),
      ('2026-12-01T10:00:00Z',NULL,NULL,'awaiting_partner',NULL);
    INSERT INTO tour_quotes VALUES('2026-12-02T02:59:59Z'),('2026-12-02T03:00:00Z');
  `);
  const run=date=>db.transaction(async trx=>{
    await trx.exec('SET TRANSACTION READ ONLY');
    return trx.query(sql,[date]);
  });
  const {rows:[{operational_census:r}]}=await run('2026-12-01');
  assert.deepEqual(r.tour,{bookingsRegistered:1,completionsRegistered:1,quotePricesRegistered:1});
  assert.deepEqual(r.transfer,{bookingsRegistered:1,completionsRegistered:1,quotePricesRegistered:0});
  assert.deepEqual(r.parking,{bookingsRegistered:2,completionsRegistered:1,acceptanceTimestamps:1});
  assert.equal(new Date(r.fromInclusive).toISOString(),'2026-12-01T03:00:00.000Z');
  assert.equal(new Date(r.toExclusive).toISOString(),'2026-12-02T03:00:00.000Z');
  assert.ok(r.notMeasured.includes('verifiedPayments') && r.notMeasured.includes('quotesDelivered') && r.notMeasured.includes('customersServed'));
  assert.equal((await run('2100-12-01')).rows.length,0);
});
