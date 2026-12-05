// Integration fixture: local PostgreSQL queue -> real test HTTP endpoint -> fixture result.
// Run only by test-dot-operator-queue.sh after it creates a fresh local database.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { isAbsolute } from 'node:path';

const { DOT_FIXTURE_PSQL: psql, DOT_FIXTURE_PORT: port } = process.env;
assert.equal(process.env.TURIVA_DOT_QUEUE_SCENARIO, 'fixtures');
assert.ok(psql && isAbsolute(psql));
assert.ok(port && /^\d{4,5}$/.test(port));

function sql(query, parameters = {}) {
  return execFileSync(psql, [
    '-X','-h','127.0.0.1','-p',port,'-U','postgres','-d','turiva_dot_fixture_local',
    '-v','ON_ERROR_STOP=1','-qAt',
    ...Object.entries(parameters).flatMap(([k,v])=>['-v',k+'='+v]),
  ], { input: query, encoding:'utf8', timeout:5000 }).trim();
}
assert.equal(sql("select current_database() || ':' || coalesce(to_regclass('turiva_dot_fixture.work')::text,'missing');"),
  'turiva_dot_fixture_local:turiva_dot_fixture.work');

const baseEvidence = {
  startsAt:new Date(Date.now()+86_400_000).toISOString(),
  passengers:3,capacity:4,vehicleMatches:true,noConflict:true,availabilityConfirmed:true,
  priceSource:'authorized_catalog',approvedPriceCents:45000,
};
const fixtures = [
  { id:'test_flow_transfer', subject:'test_transfer_a', kind:'reservation.requested', service:'transfer_private',
    fixture:baseEvidence, action:'propose_acceptance', reason:'required_fixture_evidence_present', result:'finished' },
  { id:'test_flow_payment', subject:'test_transfer_a', kind:'payment.verified', service:'transfer_private',
    fixture:{...baseEvidence,paymentVerified:true,paidCents:45000}, action:'consider_dispatch', reason:'payment_and_amount_proven', result:'finished' },
  { id:'test_flow_dispatch', subject:'test_transfer_a', kind:'dispatch.requested', service:'transfer_private',
    fixture:{...baseEvidence,paymentVerified:true,paidCents:45000,providerEligible:true}, action:'propose_dispatch_and_service_order', reason:'paid_and_eligible_provider_proven', result:'finished' },
  { id:'test_flow_mismatch', subject:'test_transfer_b', kind:'dispatch.requested', service:'transfer_private',
    fixture:{...baseEvidence,paymentVerified:true,paidCents:44000,providerEligible:true}, action:'human_review', reason:'payment_mismatch', result:'human_review' },
  { id:'test_flow_parking_a', subject:'test_parking_a', kind:'parking.exit_requested', service:'parking',
    fixture:{...baseEvidence,paymentVerified:true,paidCents:45000,parkingReservationConfirmed:true,onsiteConfirmed:true,pinVerified:true},
    action:'record_verified_parking_movement', reason:'onsite_evidence_proven', result:'finished' },
  { id:'test_flow_parking_no_capacity', subject:'test_parking_b', kind:'payment.verified', service:'parking',
    fixture:{...baseEvidence,paymentVerified:true,paidCents:45000,parkingReservationConfirmed:false},
    action:'human_review', reason:'parking_reservation_not_confirmed', result:'human_review' },
  { id:'test_flow_parking_b', subject:'test_parking_b', kind:'parking.exit_requested', service:'parking',
    fixture:{...baseEvidence,paymentVerified:true,paidCents:45000,parkingReservationConfirmed:true,onsiteConfirmed:true,pinVerified:false},
    action:'human_review', reason:'pin_not_verified', result:'human_review' },
];

process.env.NODE_ENV='test';
process.env.TURIVA_DOT_SHADOW_ENABLED='true';
process.env.TURIVA_DOT_SHADOW_TOKEN=randomBytes(24).toString('hex');
process.env.SUPABASE_URL='http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-local';
process.env.SUPABASE_ANON_KEY='fixture-local';
const {default: app}=await import('../packages/api/src/index.js');
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const url='http://127.0.0.1:'+server.address().port+'/api/internal/dot-operator/replay';
  for (const f of fixtures) {
    const lane = f.service==='parking' ? 'estacionamento' : 'experiencias';
    assert.equal(sql("select turiva_dot_fixture.enqueue(:'id',:'subject',:'service',:'kind');",
      {id:f.id,subject:f.subject,service:f.service,kind:f.kind}),'queued');
    const claimed=JSON.parse(sql("select row_to_json(x) from turiva_dot_fixture.claim(:'lane') x;",{lane}));
    assert.equal(claimed.actor,'turiva_operador_ia');
    assert.equal(claimed.event_id,f.id);
    assert.equal(claimed.subject_id,f.subject);
    assert.equal(claimed.service,f.service);
    assert.equal(claimed.event_kind,f.kind);
    const reply=await fetch(url,{
      method:'POST', headers:{authorization:'Bearer '+process.env.TURIVA_DOT_SHADOW_TOKEN,'content-type':'application/json'},
      body:JSON.stringify({mode:'fixtures',events:[{eventId:claimed.event_id,subjectId:claimed.subject_id,
        kind:claimed.event_kind,service:claimed.service,fixture:f.fixture}]}), signal:AbortSignal.timeout(5000),
    });
    assert.equal(reply.status,200);
    const result=await reply.json();
    assert.equal(result.effects,0);
    assert.deepEqual(result.decisions,[{eventId:f.id,subjectId:f.subject,action:f.action,reason:f.reason}]);
    assert.equal(sql("select turiva_dot_fixture.settle(:'id',:'lease'::uuid,:'decision');",
      {id:f.id,lease:claimed.lease_id,decision:result.decisions[0].action==='human_review'?'needs_human':'proposal_only'}),f.result);
    assert.equal(sql("select state from turiva_dot_fixture.work where event_id=:'id';",{id:f.id}),f.result);
  }
  console.log('PASS: '+fixtures.length+' fixture events traveled through PostgreSQL, the live test HTTP route and durable decision acknowledgement; 0 commercial effects');
} finally {
  await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
}
