import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupervisedOperatorReview } from '../src/services/supervisedOperatorReview.js';

const ids = Object.fromEntries(['booking','operator','tenant','actor','reviewer','region','attempt','other'].map(
  (k, i) => [k, '00000000-0000-0000-0000-' + String(i + 1).padStart(12,'0')]
));
const timestamp = Date.parse('2026-12-07T03:12:00.000Z');
const fields = { tenantId: ids.tenant, operatorId: ids.operator };
const actions = ['suggest_shared_agenda','review_booking','dispatch','send_message','charge'];
const input = (decision = 'approve') => ({ resourceId: ids.booking, expectedRevision: 3, decision });
function fixture(action = 'suggest_shared_agenda') {
  return {
    resourceId: ids.booking, revision: 3, synthetic: true, action,
    actor: { id: ids.actor, ...fields, kind: 'operator_automation', active: true },
    reviewer: { id: ids.reviewer, ...fields, kind: 'human_reviewer', active: true, actions, regionIds:[ids.region] },
    grant: { actorId: ids.actor, ...fields, revoked: false, startsAtMs: timestamp-1000,
      expiresAtMs: timestamp+1000, actions, regionIds:[ids.region] },
    facts: { booking: { id: ids.booking, ...fields, regionId: ids.region, serviceType: 'tour',
      bookingMode:'shared', agendaOnly:true, orderGroupId:null, modal:'terrestre',
      status:'awaiting_acceptance', peopleCount:100 },
      verifiedAtMs: timestamp, stateUnambiguous:true, hasConflict:false,
      hasPaymentDiscrepancy:false, catalogVerified:true, scheduleVerified:true, priceVerified:true },
    control: { mode:'shadow', enabled:true, paused:false },
  };
}
function setup(context = fixture(), overrides = {}) {
  const calls = { loaded:[], written:[] };
  const review = createSupervisedOperatorReview({
    now: () => timestamp,
    loadTrustedContext: async (...args) => { calls.loaded.push(args); return context; },
    recordDecision: async arg => {
      calls.written.push(arg);
      return { state:arg.p_decision === 'approve' ? 'approved_rehearsal' : 'rejected_rehearsal',
        attempt_id: ids.attempt, effect:'none' };
    }, ...overrides,
  });
  return { calls, review };
}

test('human reviewer can approve a 100-person shared agenda rehearsal without any vehicle assignment', async () => {
  const { calls, review } = setup();
  assert.deepEqual(await review(input()),{ state:'approved_rehearsal', reason:'rehearsal_only', effect:'none', attemptId:ids.attempt });
  assert.deepEqual(calls.loaded, [[ids.booking]]);
  assert.deepEqual(calls.written, [{ p_resource_id:ids.booking,p_expected_revision:3,p_actor_id:ids.actor,
    p_reviewer_id:ids.reviewer,p_decision:'approve' }]);
});

test('disallows spoofed reviewer or facts in proposal before touching providers', async () => {
  const { calls, review } = setup();
  for (const proposal of [{...input(), reviewerId:ids.other},{...input(),facts:fixture().facts},
    {...input(),expectedRevision:Number.MAX_SAFE_INTEGER+1}, {...input(), decision:'defer'}]) {
    assert.equal((await review(proposal)).reason, 'invalid_proposal');
  }
  assert.deepEqual(calls,{loaded:[],written:[]});
});

test('rejects live, stale, and mismatched resources', async () => {
  for(const overrides of [{synthetic:false},{revision:4},{resourceId:ids.other}]) {
    const { calls, review } = setup({...fixture(),...overrides});
    assert.equal((await review(input())).state,'denied');
    assert.deepEqual(calls.written,[]);
  }
});

test('requires independent human in the same operator and region with action-specific authorization', async () => {
  for(const overrides of [{id:ids.actor},{operatorId:ids.other},{tenantId:ids.other},{regionIds:[ids.other]},
    {actions:['charge']},{active:false},{kind:'operator_automation'}]) {
    const context = fixture();
    Object.assign(context.reviewer, overrides);
    const { calls, review } = setup(context);
    assert.equal((await review(input())).reason,'reviewer_not_authorized');
    assert.deepEqual(calls.written,[]);
  }
});

test('cannot approve external effects and will never promote shared dispatch', async () => {
  for(const action of ['send_message','charge','dispatch']) {
    const { calls, review } = setup(fixture(action));
    assert.equal((await review(input())).reason, action === 'dispatch' ? 'shared_logistics_off_platform' : 'human_approval_required');
    assert.deepEqual(calls.written,[]);
  }
});

test('can record human rejection for ambiguous facts; pause still blocks rejection', async () => {
  const context = fixture();
  context.facts.hasConflict = true;
  const { calls, review } = setup(context);
  assert.equal((await review(input())).reason,'conflict_or_uncertain_facts');
  assert.equal((await review(input('reject'))).state,'rejected_rehearsal');
  context.control.paused = true;
  assert.equal((await review(input('reject'))).reason,'autonomy_paused');
  assert.equal(calls.written.length,1);
});

test('committed pause or duplicate in the authoritative database beats the in-memory decision', async () => {
  for (const state of ['paused','duplicate','stale_revision','out_of_scope']) {
    const { review } = setup(fixture(), {recordDecision:async () => ({state,effect:'none',attempt_id:null})});
    assert.deepEqual(await review(input()),{state:'denied',reason:state,effect:'none'});
  }
});

test('does not retry uncertain persistence or accept malformed confirmation', async () => {
  let count = 0;
  const { review } = setup(fixture(),{recordDecision:async () => { count++; throw new Error('reply lost'); }});
  assert.equal((await review(input())).state,'unknown');
  assert.equal(count,1);
  const malformed = setup(fixture(),{recordDecision:async () => ({state:'approved_rehearsal',attempt_id:ids.attempt,effect:'dispatch'})});
  assert.equal((await malformed.review(input())).state,'unknown');
});
