import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'

const require = createRequire(process.env.PGLITE_FIXTURE_DIR
  ? join(process.env.PGLITE_FIXTURE_DIR, 'package.json') : import.meta.url)
const { PGlite } = require('@electric-sql/pglite')
const sql = (name) => readFileSync(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8')
const ids = ['00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000007']
const [resource, operator, reviewer, scope, otherScope, foreignReviewer, missing] = ids
const reviewSql = 'SELECT * FROM public.record_turiva_supervised_decision_v1($1,$2,$3,$4,$5)'
const gateSql = "UPDATE turiva_operator_guard.supervised_control SET enabled=true, expires_at=clock_timestamp()+interval '20 minutes'"
async function fixture(t) {
  const db = await PGlite.create()
  t.after(() => db.close())
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS')
  await db.exec(sql('171_turiva_operator_rehearsal_guard.sql'))
  await db.exec(sql('172_turiva_supervised_guard.sql'))
  await db.query(`INSERT INTO turiva_operator_guard.supervised_resources (id,scope_id,revision,active)
    VALUES ($1,$2,4,true)`, [resource, scope])
  await db.query(`INSERT INTO turiva_operator_guard.supervised_identities (id,scope_id,role,active)
    VALUES ($1,$2,'operator',true),($3,$2,'reviewer',true),($4,$5,'reviewer',true)`,
  [operator, scope, reviewer, foreignReviewer, otherScope])
  return db
}
async function review(db, input = [resource, 4, operator, reviewer, 'approve']) {
  const { rows: [r] } = await db.query(reviewSql, input)
  assert.match(r.attempt_id, /^[a-f0-9-]{36}$/)
  assert.equal(r.effect, 'none')
  return r
}

test('supervised ledger is default-off and unavailable to public/user roles; service cannot write or read its private tables directly', async t => {
  const db = await fixture(t)
  const paused = await review(db)
  assert.equal(paused.state, 'paused')
  const { rows: [row] } = await db.query('SELECT scope_id,resource_id,outcome FROM turiva_operator_guard.supervised_attempts WHERE id=$1', [paused.attempt_id])
  assert.deepEqual(row, { scope_id: null, resource_id: null, outcome: 'paused' })
  const check = await db.query(`SELECT
    has_function_privilege('anon','public.record_turiva_supervised_decision_v1(uuid,bigint,uuid,uuid,text)','EXECUTE') AS anon,
    has_function_privilege('authenticated','public.record_turiva_supervised_decision_v1(uuid,bigint,uuid,uuid,text)','EXECUTE') AS authenticated,
    has_schema_privilege('service_role','turiva_operator_guard','USAGE') AS direct_schema,
    has_table_privilege('service_role','turiva_operator_guard.supervised_attempts','INSERT,UPDATE,DELETE') AS direct_mutation`)
  assert.deepEqual(check.rows, [{ anon: false, authenticated: false, direct_schema: false, direct_mutation: false }])
  await db.exec('SET ROLE service_role')
  await assert.rejects(db.query('SELECT * FROM turiva_operator_guard.supervised_attempts'), /permission denied/)
  assert.equal((await review(db)).state, 'paused')
  await db.exec('RESET ROLE')
})

test('a scoped reviewer records one decision per server revision, and malformed, foreign, stale and duplicate attempts are audited', async t => {
  const db = await fixture(t)
  await db.exec(gateSql)
  const input = [resource, 4, operator, reviewer, 'approve']
  const states = []
  for (const args of [
    [resource, 4, operator, operator, 'approve'],
    [resource, 4, operator, foreignReviewer, 'approve'],
    [missing, 4, operator, reviewer, 'approve'],
    [resource, 3, operator, reviewer, 'approve'],
    [...input.slice(0, 4), 'reject'],
    input,
  ]) states.push((await review(db, args)).state)
  assert.deepEqual(states, ['invalid','out_of_scope','out_of_scope',
    'stale_revision','rejected_rehearsal','duplicate'])
  const { rows } = await db.query(`SELECT outcome,scope_id,resource_id,actor_id,reviewer_id
    FROM turiva_operator_guard.supervised_attempts`)
  assert.equal(rows.length, 6)
  for (const r of rows) {
    if (['invalid','out_of_scope'].includes(r.outcome)) {
      assert.deepEqual([r.scope_id,r.resource_id,r.actor_id,r.reviewer_id], [null,null,null,null])
    } else {
      assert.deepEqual([r.scope_id,r.resource_id,r.actor_id,r.reviewer_id], [scope,resource,operator,reviewer])
    }
  }
  await db.query('UPDATE turiva_operator_guard.supervised_resources SET revision=5 WHERE id=$1',[resource])
  assert.equal((await review(db, [resource,5,operator,reviewer,'approve'])).state, 'approved_rehearsal')
  assert.equal((await review(db,input)).state, 'stale_revision')
})

test('transaction rollback leaves no verdict, and explicit pause, expired and overlong windows all fail closed', async t => {
  const db = await fixture(t)
  await db.exec(gateSql)
  await db.exec('BEGIN')
  assert.equal((await review(db)).state, 'approved_rehearsal')
  await db.exec('ROLLBACK')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM turiva_operator_guard.supervised_attempts')).rows[0].n, 0)
  await db.exec("UPDATE turiva_operator_guard.supervised_control SET expires_at=clock_timestamp()-interval '1 second'")
  assert.equal((await review(db)).state,'paused')
  await db.exec("UPDATE turiva_operator_guard.supervised_control SET expires_at=clock_timestamp()+interval '2 days'")
  assert.equal((await review(db)).state,'paused')
  await db.exec(gateSql)
  await db.exec('UPDATE turiva_operator_guard.supervised_control SET enabled=false')
  assert.equal((await review(db)).state,'paused')
})
