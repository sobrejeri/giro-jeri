// Rehearsal only: do not allocate a vehicle, accept an order or send a message.
export function evaluateSharedTourShadow(observation) {
  const out = (reason, outcome = 'manual_review') =>
    Object.freeze({ outcome, reason, action:'none', seatsReserved:0 });
  if (!observation || typeof observation !== 'object') return out('missing_observation');
  const { scope, request, catalog } = observation;
  if (!request || request.mode !== 'shared' || request.grouped !== false)
    return out('outside_single_shared_booking');
  // No business cap per group or departure. Require a representable count.
  if (!Number.isSafeInteger(request.passengers) || request.passengers < 1)
    return out('invalid_passenger_count');
  const keys = ['tourId','scheduleId','regionId','date','time'];
  const exact = item => item && keys.every(k =>
    typeof scope?.[k] === 'string' && scope[k].length > 0 && item[k] === scope[k]);
  if (!exact(request)) return out('outside_selected_departure');
  if (!exact(catalog) || catalog.active !== true || catalog.sharedEnabled !== true || catalog.scheduleActive !== true)
    return out('catalog_or_schedule_unavailable');
  if (catalog.advanceRuleSatisfied !== true) return out('advance_rule_unverified_or_missed');
  if (!Number.isSafeInteger(catalog.listedPriceCents) || catalog.listedPriceCents <= 0)
    return out('price_unverified');
  return out('operator_organizes_transport_off_platform', 'eligible_for_scheduling_review');
}
