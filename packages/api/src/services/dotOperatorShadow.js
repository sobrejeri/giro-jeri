import { z } from 'zod';

const fixtureId = z.string().regex(/^test_[a-z0-9][a-z0-9_-]{2,48}$/);
const service = z.enum(['tour_private','tour_shared','tour_custom','transfer_private','transfer_shared',
  'transfer_custom','transfer_roundtrip','combo','parking']);
const evidence = z.object({
  startsAt: z.string().datetime({ offset: true }).optional(),
  passengers: z.number().int().min(1).max(200).optional(),
  capacity: z.number().int().min(1).max(200).optional(),
  availabilityConfirmed: z.boolean().optional(),
  vehicleMatches: z.boolean().optional(),
  noConflict: z.boolean().optional(),
  approvedPriceCents: z.number().int().positive().max(100_000_000).optional(),
  priceSource: z.enum(['authorized_catalog','manual','unknown']).optional(),
  itineraryComplete: z.boolean().optional(),
  componentsConfirmed: z.boolean().optional(),
  paymentVerified: z.boolean().optional(),
  paidCents: z.number().int().positive().max(100_000_000).optional(),
  providerEligible: z.boolean().optional(),
  serviceInProgress: z.boolean().optional(),
  executionConfirmed: z.boolean().optional(),
  pinRequired: z.boolean().optional(),
  pinVerified: z.boolean().optional(),
  onsiteConfirmed: z.boolean().optional(),
  parkingReservationConfirmed: z.boolean().optional(),
}).strict();
const event = z.object({
  eventId: fixtureId,
  subjectId: fixtureId,
  kind: z.enum(['reservation.requested','quote.requested','payment.pending','payment.verified',
    'dispatch.requested','service.en_route','service.started','service.completion_requested',
    'parking.entry_requested','parking.extension_requested','parking.exit_requested',
    'message.received','cancellation.requested','occurrence.reported','finance.pending']),
  service,
  fixture: evidence,
}).strict();
export const replaySchema = z.object({ mode: z.literal('fixtures'), events: z.array(event).min(1).max(50) }).strict();

function outcome(action, reason) { return { action, reason }; }
const handoff = reason => outcome('human_review', reason);
const wait = reason => outcome('wait', reason);
const plan = (action, reason) => outcome(action, reason);
const isParking = item => item.service === 'parking';

function scheduleIssues(item, now) {
  const e = item.fixture;
  if (!e.startsAt || Date.parse(e.startsAt) <= now) return 'start_not_future';
  if (e.availabilityConfirmed !== true || e.noConflict !== true) return 'availability_not_proven';
  if (!e.passengers || !e.capacity || e.passengers > e.capacity) return 'capacity_not_proven';
  if (e.vehicleMatches !== true) return 'vehicle_not_proven';
  if (['combo','transfer_roundtrip'].includes(item.service) && e.componentsConfirmed !== true) {
    return 'components_not_proven';
  }
  return null;
}

function parkingIssues(item, now) {
  const e = item.fixture;
  if (!e.startsAt || Date.parse(e.startsAt) <= now) return 'start_not_future';
  return e.availabilityConfirmed === true && e.noConflict === true && e.vehicleMatches === true
    ? null : 'parking_capacity_not_proven';
}

function priced(e) {
  return e.priceSource === 'authorized_catalog' && Number.isSafeInteger(e.approvedPriceCents);
}
function paid(e) {
  return priced(e) && e.paymentVerified === true && e.paidCents === e.approvedPriceCents;
}

function decide(item, now) {
  const e = item.fixture;
  switch (item.kind) {
    case 'reservation.requested':
    case 'quote.requested':
    case 'parking.extension_requested': {
      if (item.kind === 'parking.extension_requested' && !isParking(item)) return handoff('service_mismatch');
      const problem = isParking(item) ? parkingIssues(item, now) : scheduleIssues(item, now);
      if (problem) return handoff(problem);
      if (!priced(e)) return handoff('authorized_price_missing');
      if (item.kind === 'quote.requested') return e.itineraryComplete === true
        ? plan('propose_quote','authorized_price_and_complete_itinerary') : handoff('itinerary_not_proven');
      if (item.kind === 'parking.extension_requested') return plan('propose_parking_extension','parking_and_rate_proven');
      return plan('propose_acceptance','required_fixture_evidence_present');
    }
    case 'payment.pending': return wait('payment_not_verified');
    case 'payment.verified':
      if (!paid(e)) return handoff('payment_mismatch');
      if (!isParking(item)) return plan('consider_dispatch','payment_and_amount_proven');
      return e.parkingReservationConfirmed === true
        ? plan('continue_parking_flow','paid_and_parking_confirmed')
        : handoff('parking_reservation_not_confirmed');
    case 'dispatch.requested': {
      if (isParking(item)) return handoff('parking_has_no_driver_dispatch');
      if (e.paymentVerified !== true) return wait('payment_or_amount_not_verified');
      if (!paid(e)) return handoff('payment_mismatch');
      const problem = scheduleIssues(item, now);
      return problem || e.providerEligible !== true
        ? handoff(problem ?? 'eligible_provider_not_proven')
        : plan('propose_dispatch_and_service_order','paid_and_eligible_provider_proven');
    }
    case 'service.en_route':
    case 'service.started':
      return !isParking(item) && paid(e) && e.executionConfirmed === true
        ? plan('record_verified_progress','trusted_execution_fixture') : handoff('progress_not_proven');
    case 'service.completion_requested':
      if (isParking(item) || !paid(e) || e.serviceInProgress !== true || e.executionConfirmed !== true) {
        return handoff('completion_not_proven');
      }
      if (e.pinRequired === undefined || (e.pinRequired && e.pinVerified !== true)) return handoff('pin_not_verified');
      return plan('propose_completion','execution_and_required_pin_proven');
    case 'parking.entry_requested':
    case 'parking.exit_requested':
      if (!isParking(item) || !paid(e) || e.onsiteConfirmed !== true) return handoff('onsite_confirmation_missing');
      if (e.parkingReservationConfirmed !== true) return handoff('parking_reservation_not_confirmed');
      if (item.kind === 'parking.exit_requested' && e.pinVerified !== true) return handoff('pin_not_verified');
      return plan('record_verified_parking_movement','onsite_evidence_proven');
    case 'message.received': return plan('draft_reply','no_messaging_side_effect');
    case 'cancellation.requested': return handoff('review_policy_and_financial_effects');
    case 'occurrence.reported': return handoff('operational_exception');
    case 'finance.pending': return handoff('financial_review_no_mutation');
  }
}

/** Bounded fixture replay only. No imports or hooks for writes, payments or messaging. */
export function replayDotOperatorFixtures(items, now = Date.now()) {
  const decisions = [];
  const seen = new Map();
  const collisions = new Set();
  for (const item of items) {
    const fingerprint = JSON.stringify(item);
    if (!seen.has(item.eventId)) seen.set(item.eventId, { item, fingerprint });
    else if (seen.get(item.eventId).fingerprint !== fingerprint) collisions.add(item.eventId);
  }
  for (const { item } of seen.values()) {
    const decision = collisions.has(item.eventId) ? handoff('event_id_collision') : decide(item, now);
    decisions.push({ eventId: item.eventId, subjectId: item.subjectId, ...decision });
  }
  const byAction = {};
  for (const { action } of decisions) byAction[action] = (byAction[action] ?? 0) + 1;
  return {
    mode: 'fixtures', effects: 0, received: items.length, distinct: seen.size, duplicateDeliveries: items.length - seen.size,
    collisions: collisions.size, byAction, decisions,
  };
}
