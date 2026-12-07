// This adapter is for private rehearsal. No booking writer or external service
// is accepted. Scope the trusted loader to the authenticated operator and
// human approver on the server; never construct it from a request body.
import { decideOperatorAutonomy } from './operatorAutonomyPolicy.js';

const uuid = value => typeof value === 'string'
  && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const status = (state, reason, attemptId) => ({
  state, reason, effect: 'none', ...(attemptId ? { attemptId } : {}),
});
const denied = reason => status('denied', reason);
const field = (obj, key) => Object.getOwnPropertyDescriptor(obj, key)?.value;
const allowedKeys = new Set(['resourceId', 'expectedRevision', 'decision']);

export function createSupervisedOperatorReview({ loadTrustedContext, recordDecision, now = Date.now } = {}) {
  if (typeof loadTrustedContext !== 'function' || typeof recordDecision !== 'function' || typeof now !== 'function') {
    throw new TypeError('Trusted rehearsal dependencies are required');
  }

  return async function review(proposal) {
    if (proposal === null || typeof proposal !== 'object'
      || ![Object.prototype, null].includes(Object.getPrototypeOf(proposal))
      || Reflect.ownKeys(proposal).length !== 3 || Reflect.ownKeys(proposal).some(k => !allowedKeys.has(k))) {
      return denied('invalid_proposal');
    }
    const resourceId = field(proposal, 'resourceId');
    const expectedRevision = field(proposal, 'expectedRevision');
    const decision = field(proposal, 'decision');
    if (!uuid(resourceId) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0
      || !['approve', 'reject'].includes(decision)) return denied('invalid_proposal');

    let context;
    try {
      context = await loadTrustedContext(resourceId);
    } catch {
      return denied('context_unavailable');
    }
    const { actor, reviewer, facts, grant, action, control } = context ?? {};
    if (context?.synthetic !== true || context.resourceId !== resourceId || facts?.booking?.id !== resourceId) {
      return denied('rehearsal_resource_not_verified');
    }
    if (context.revision !== expectedRevision) return denied('stale_revision');

    if (reviewer?.active !== true || reviewer.kind !== 'human_reviewer' || !uuid(reviewer.id)
      || reviewer.id === actor?.id || reviewer.tenantId !== actor?.tenantId
      || reviewer.operatorId !== actor?.operatorId || !Array.isArray(reviewer.actions)
      || !reviewer.actions.includes(action) || !Array.isArray(reviewer.regionIds)
      || !reviewer.regionIds.includes(facts.booking.regionId)) return denied('reviewer_not_authorized');

    const assessment = decideOperatorAutonomy({ action, bookingId: resourceId, nowMs: now(), control, actor, grant, facts });
    if (assessment.decision === 'deny'
      || (decision === 'approve' && assessment.decision !== 'shadow_eligible')) return denied(assessment.reason);

    let recorded;
    try {
      recorded = await recordDecision({
        p_resource_id: resourceId,
        p_expected_revision: expectedRevision,
        p_actor_id: actor.id,
        p_reviewer_id: reviewer.id,
        p_decision: decision,
      });
    } catch {
      // The RPC may already have committed. Do not retry automatically: the
      // caller must use the existing audit/deduplication data to reconcile.
      return status('unknown', 'recording_confirmation_unavailable');
    }

    if (recorded?.effect !== 'none') return status('unknown', 'invalid_recording_response');
    const expectedState = decision === 'approve' ? 'approved_rehearsal' : 'rejected_rehearsal';
    if (recorded.state === expectedState && uuid(recorded.attempt_id)) {
      return status(expectedState, 'rehearsal_only', recorded.attempt_id);
    }
    if (['paused', 'duplicate', 'stale_revision', 'invalid', 'out_of_scope'].includes(recorded.state)) {
      return denied(recorded.state);
    }
    return status('unknown', 'invalid_recording_response');
  };
}
