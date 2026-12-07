import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

const fixture = process.env.PGLITE_FIXTURE_DIR;
const require = fixture ? createRequire(join(fixture, 'package.json')) : createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');

test('dormant rehearsal guard: RBAC, pause, audit, dedup and atomic rollback', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  const filename = process.env.GUARD_MIGRATION ?? new URL('../../supabase/migrations/171_turiva_operator_rehearsal_guard.sql', import.meta.url);
  await db.exec(await readFile(filename, 'utf8'));
  const id = '00000000-0000-0000-0000-000000000001';
  const call = (version = 1, operation = 'rehearsal', resource = id) =>
    db.query('SELECT * FROM public.claim_turiva_operator_rehearsal_v1($1,$2,$3)', [operation, resource, version])
      .then(({rows}) => rows[0]);
  const setRole = (role) => db.exec('SET ROLE ' + role);
  const reset = () => db.exec('RESET ROLE');
  const audit = () => db.query('SELECT * FROM turiva_operator_guard.claims ORDER BY expected_version').then(r => r.rows);
  const enabled = (value) => db.query('UPDATE turiva_operator_guard.control SET enabled=$1 WHERE singleton', [value]);
  for (const role of ['anon', 'authenticated']) {
    await setRole(role);
    await assert.rejects(call(), /permission denied/);
    await reset();
  }
  await setRole('service_role');
  await assert.rejects(audit(), /permission denied/);
  await assert.rejects(enabled(true), /permission denied/);
  assert.deepEqual(await call(), {state:'paused',claim_id:null});
  await reset();
  assert.deepEqual(await audit(), []);
  await enabled(true);
  await setRole('service_role');
  for (const x of [[1,'dispatch'],[-1],[null],[1,'rehearsal',null]]) {
    assert.deepEqual(await call(...x), {state:'invalid',claim_id:null});
  }
  const attempts = await Promise.all([call(), call(), call()]);
  assert.equal(attempts.filter(x => x.state === 'claimed_rehearsal').length, 1);
  assert.equal(attempts.filter(x => x.state === 'duplicate' && x.claim_id === null).length, 2);
  assert.equal((await call(2)).state, 'claimed_rehearsal');
  await db.exec('BEGIN');
  assert.equal((await call(3)).state, 'claimed_rehearsal');
  await db.exec('ROLLBACK');
  await reset();
  const records = await audit();
  assert.equal(records.length, 2);
  assert.deepEqual(Object.keys(records[0]).sort(), ['actor','created_at','expected_version','id','operation','outcome','resource_id']);
  assert.equal(records[0].actor, 'turiva_operator');
  assert.equal(records[0].outcome, 'claimed_rehearsal');
  assert.equal(records[0].id, attempts.find(x => x.state === 'claimed_rehearsal').claim_id);
  await enabled(false);
  await setRole('service_role');
  assert.deepEqual(await call(3), {state:'paused',claim_id:null});
  await reset();
  await db.exec('DELETE FROM turiva_operator_guard.control');
  await setRole('service_role');
  assert.deepEqual(await call(3), {state:'paused',claim_id:null});
  await reset();
  assert.equal((await audit()).length, 2);
});
