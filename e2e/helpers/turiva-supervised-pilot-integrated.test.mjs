import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { createSupervisedOperatorReview } from '../../packages/api/src/services/supervisedOperatorReview.js'
import { buildSupervisedRehearsalDailyReport, createSupervisedRehearsalAuditSource, getClosedFortalezaReportBounds } from '../../packages/api/src/services/supervisedRehearsalDailyReport.js'

const root = process.env.PGLITE_FIXTURE_DIR
const require = root ? createRequire(join(root, 'package.json')) : createRequire(import.meta.url)
const { PGlite } = require('@electric-sql/pglite')
const id = n => 'e8d36c7e-3cf8-420b-bfa3-' + String(n).padStart(12, '0')
const [actor, reviewer, scope, operator, region, tour, transfer, parking, controlCase] =
  [1,2,3,4,5,6,7,8,9].map(id)

test('piloto integral isolado: revisão humana, passeio compartilhado, transfer, estacionamento, pausa e relatório', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
  for (const file of ['171_turiva_operator_rehearsal_guard.sql','172_turiva_supervised_guard.sql']) {
    await db.exec(await readFile(new URL('../../supabase/migrations/' + file,import.meta.url),'utf8'))
  }
  const table = name => 'turiva_operator_guard.supervised_' + name
  await db.query('INSERT INTO ' + table('identities') + " (id,scope_id,role,active) VALUES ($1,$3,'operator',true),($2,$3,'reviewer',true)", [actor,reviewer,scope])
  for (const resource of [tour,transfer,parking,controlCase]) {
    await db.query('INSERT INTO '+table('resources')+' (id,scope_id,revision,active) VALUES ($1,$2,7,true)',[resource,scope])
  }
  const setPause = enabled => db.query('UPDATE '+table('control')+" SET enabled=$1,expires_at=CASE WHEN $1 THEN clock_timestamp()+interval '10 minutes' ELSE NULL END WHERE singleton",[enabled])
  const actions = ['suggest_shared_agenda','review_booking','dispatch','charge','send_message']
  const drafts = new Map([[tour,['tour','suggest_shared_agenda']],[transfer,['transfer','review_booking']],[parking,['parking','review_booking']],[controlCase,['transfer','review_booking']]])
  let principal = reviewer
  let override = null
  let writes = 0
  const nowMs = Date.now()
  const service = createSupervisedOperatorReview({
    now: () => nowMs,
    async loadTrustedContext(resourceId) {
      const draft = drafts.get(resourceId)
      if (!draft) return null
      const [serviceType, action] = draft
      const {rows:[r]} = await db.query('SELECT revision FROM '+table('resources')+' WHERE id=$1 AND active',[resourceId])
      return {
        synthetic:true, resourceId, revision:Number(r.revision), action:override??action,
        actor:{id:actor,tenantId:scope,operatorId:operator,kind:'operator_automation',active:true},
        reviewer:{id:principal,tenantId:scope,operatorId:operator,kind:'human_reviewer',active:true,actions,regionIds:[region]},
        control:{mode:'shadow',enabled:true,paused:false},
        grant:{actorId:actor,tenantId:scope,operatorId:operator,revoked:false,startsAtMs:nowMs-5000,expiresAtMs:nowMs+5000,actions,regionIds:[region]},
        facts:{verifiedAtMs:nowMs-100,booking:{id:resourceId,tenantId:scope,operatorId:operator,regionId:region,serviceType,
          bookingMode:serviceType==='tour'?'shared':null,agendaOnly:serviceType==='tour',orderGroupId:null,modal:'terrestre',
          status:'awaiting_acceptance',peopleCount:100},stateUnambiguous:true,hasConflict:false,hasPaymentDiscrepancy:false,
          scheduleVerified:true,catalogVerified:true,priceVerified:true}
      }
    },
    async recordDecision(args) {
      writes++
      return (await db.transaction(async trx => {
        await trx.exec('SET LOCAL ROLE service_role')
        const {rows} = await trx.query('SELECT * FROM public.record_turiva_supervised_decision_v1($1,$2,$3,$4,$5)',
          [args.p_resource_id,args.p_expected_revision,args.p_actor_id,args.p_reviewer_id,args.p_decision])
        return rows[0]
      }))
    }
  })
  const submit = (resourceId, decision='approve', expectedRevision=7) => service({resourceId,decision,expectedRevision})
  assert.equal((await submit(controlCase)).reason,'paused')
  await setPause(true)
  principal=actor
  assert.notEqual((await submit(tour)).state,'approved_rehearsal')
  assert.equal(writes,1)
  principal=reviewer
  const tourResult=await submit(tour)
  assert.equal(tourResult.state,'approved_rehearsal')
  assert.equal(tourResult.effect,'none')
  assert.equal((await submit(tour)).reason,'duplicate')
  const tf=await submit(transfer)
  assert.equal(tf.state,'approved_rehearsal')
  assert.equal(tf.effect,'none')
  const pk=await submit(parking,'reject')
  assert.equal(pk.state,'rejected_rehearsal')
  assert.equal(pk.effect,'none')
  const before = writes
  for (const action of ['dispatch','charge','send_message']) {
    override=action
    assert.notEqual((await submit(action==='dispatch'?tour:controlCase)).state,'approved_rehearsal')
  }
  assert.equal(writes,before)
  override=null
  await setPause(false)
  assert.equal((await submit(controlCase)).reason,'paused')
  assert.equal((await db.query("SELECT count(*)::int AS c FROM pg_catalog.pg_tables WHERE schemaname='public'")).rows[0].c,0)
  const {rows:[global]} = await db.query("SELECT count(*)::int AS paused FROM "+table('attempts')+" WHERE outcome='paused' AND scope_id IS NULL")
  assert.equal(global.paused,2)
  // Fixture only: seal a closed synthetic day as owner. Application roles cannot edit audit timestamps.
  const now = new Date()
  const localDate = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'})
    .format(new Date(+now-86400000))
  const coverageInterval=getClosedFortalezaReportBounds({localDate,now})
  await db.query('UPDATE '+table('attempts')+' SET created_at=$1::timestamptz',[coverageInterval.fromInclusive])
  await db.query('INSERT INTO '+table('attempts')+" (scope_id,outcome,created_at) VALUES ($1,'duplicate',$2)",[id(900),coverageInterval.fromInclusive])
  const auditSource=createSupervisedRehearsalAuditSource({
    db:{query:(sql,params)=>db.transaction(async trx=>{
      await trx.exec('SET TRANSACTION READ ONLY')
      return trx.query(sql,params)
    })},scopeId:scope,coverageInterval
  })
  const report=await buildSupervisedRehearsalDailyReport({localDate, now:new Date(Date.now()+5000),auditSource})
  assert.equal(report.coverage,'complete')
  assert.equal(report.audit.approved_rehearsal,2)
  assert.equal(report.audit.rejected_rehearsal,1)
  assert.equal(report.audit.duplicate,1)
  assert.equal(report.audit.paused,0) // Unbound denials are not attributed to the pilot.
  assert.equal(report.summary.money.verifiedGrossCents,null)
  assert.equal(report.summary.daily.customersServed,null)
  assert.ok(!report.text.includes(actor)&&!report.text.includes(reviewer))
})
