// Read-only evaluator for a single scheduled shared-tour departure.
// It intentionally does not connect to the API, reserve seats, or contact anyone.
export function evaluateSharedTourShadow(observation) {
  const result = (reason, outcome = 'manual_review') =>
    Object.freeze({ outcome, reason, action: 'none', seatsReserved: 0 });
  if (!observation || typeof observation !== 'object') return result('missing_observation');
  const { scope, request, catalog, inventory, capacityConfirmed, operatorReady } = observation;
  if (!request || request.mode !== 'shared' || request.grouped !== false) return result('outside_single_shared_booking');
  if (!Number.isInteger(request.passengers) || request.passengers < 1 || request.passengers > 200)
    return result('invalid_passenger_count');
  const keys = ['tourId', 'scheduleId', 'regionId', 'date', 'time'];
  const exact = candidate => candidate && keys.every(k =>
    typeof scope?.[k] === 'string' && scope[k].length > 0 && candidate[k] === scope[k]);
  if (!exact(request)) return result('outside_selected_departure');
  if (!exact(catalog) || catalog.active !== true || catalog.sharedEnabled !== true || catalog.scheduleActive !== true)
    return result('catalog_or_schedule_unavailable');
  if (catalog.advanceRuleSatisfied !== true) return result('advance_rule_unverified_or_missed');
  if (!Number.isInteger(catalog.listedPriceCents) || catalog.listedPriceCents <= 0)
    return result('price_unverified');
  if (!Array.isArray(inventory)) return result('inventory_unverified');
  const matching = inventory.filter(exact);
  if (matching.length === 0) return result('missing_inventory');
  if (matching.length !== 1) return result('ambiguous_inventory');
  const { blocked, total, used } = matching[0];
  if (blocked !== false || !Number.isInteger(total) || !Number.isInteger(used)
    || total < 0 || used < 0 || used > total) return result('blocked_or_invalid_inventory');
  if (total - used < request.passengers) return result('insufficient_capacity');
  if (capacityConfirmed !== true || operatorReady !== true) return result('operational_confirmation_missing');
  return result('criteria_met_in_simulation', 'eligible_for_review');
}
