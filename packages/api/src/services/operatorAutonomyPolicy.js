// Stage 14: pure shadow policy. The caller must build and authenticate all
// context from backend records, never from request bodies or model output.
// No outcome from this module authorizes execution, database writes, or I/O.
const MAX_FACT_AGE_MS = 120_000
const uuid = value => typeof value === 'string'
  && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const observation = new Set(['review_booking', 'prepare_quote', 'suggest_shared_agenda', 'review_followup'])
const external = new Set(['accept_booking', 'send_quote', 'send_message', 'charge', 'refund',
  'cancel_booking', 'reschedule_booking', 'reassign_operator', 'dispatch'])
const known = new Set([...observation, ...external])
const result = (decision, reason) => ({ decision, reason, effect: 'none' })
const deny = reason => result('deny', reason)
const escalate = reason => result('escalate', reason)
const within = (now, start, end) => Number.isSafeInteger(now) && Number.isSafeInteger(start)
  && Number.isSafeInteger(end) && start <= now && now < end

export function decideOperatorAutonomy(input) {
  const { action, bookingId, nowMs, control, actor, grant, facts } = input ?? {}
  if (control?.mode !== 'shadow' || control.enabled !== true || control.paused !== false) {
    return deny('autonomy_paused')
  }
  if (!known.has(action)) return deny('unknown_action')
  if (actor?.kind !== 'operator_automation' || actor.active !== true
    || !uuid(actor.id) || !uuid(actor.tenantId) || !uuid(actor.operatorId)) {
    return deny('actor_not_authorized')
  }
  if (grant?.actorId !== actor.id || grant.tenantId !== actor.tenantId
    || grant.operatorId !== actor.operatorId || grant.revoked !== false
    || !within(nowMs, grant.startsAtMs, grant.expiresAtMs)
    || !Array.isArray(grant.actions) || !grant.actions.includes(action)) {
    return deny('grant_not_authorized')
  }

  const booking = facts?.booking
  if (!uuid(bookingId) || booking?.id !== bookingId || booking.tenantId !== actor.tenantId
    || !uuid(booking.regionId) || !Array.isArray(grant.regionIds)
    || !grant.regionIds.includes(booking.regionId)) return deny('booking_out_of_scope')
  // Unassigned intake has to be server-routed to this operator; a foreign
  // assignment cannot be overridden by giving another suggested operator.
  if ((booking.operatorId === null ? booking.routedOperatorId : booking.operatorId) !== actor.operatorId) {
    return deny('operator_out_of_scope')
  }
  if (!Number.isSafeInteger(facts.verifiedAtMs) || facts.verifiedAtMs > nowMs
    || nowMs - facts.verifiedAtMs > MAX_FACT_AGE_MS) return deny('facts_missing_or_stale')

  const shared = booking.serviceType === 'tour' && booking.bookingMode === 'shared'
  // Shared tour fulfilment is arranged offline, never auto-dispatched.
  if (action === 'dispatch' && shared) return deny('shared_logistics_off_platform')
  if (external.has(action)) return escalate('human_approval_required')
  if (facts.stateUnambiguous !== true || facts.hasConflict !== false
    || facts.hasPaymentDiscrepancy !== false) return escalate('conflict_or_uncertain_facts')

  if (action === 'suggest_shared_agenda') {
    if (!shared || booking.agendaOnly !== true || booking.orderGroupId !== null
      || booking.modal !== 'terrestre' || booking.status !== 'awaiting_acceptance'
      || !Number.isSafeInteger(booking.peopleCount) || booking.peopleCount < 1
      || facts.catalogVerified !== true || facts.scheduleVerified !== true
      || facts.priceVerified !== true) return escalate('shared_agenda_not_verified')
    // Intentionally no vehicle count/assignment or commercial passenger ceiling.
  }
  if (action === 'prepare_quote' && (facts.catalogVerified !== true || facts.priceVerified !== true)) {
    return escalate('quote_not_verified')
  }

  return result('shadow_eligible', 'within_scope')
}
