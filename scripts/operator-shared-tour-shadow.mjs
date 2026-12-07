// Rehearsal only: do not allocate a vehicle, accept an order or send a message.
export function evaluateSharedTourShadow(observation) {
  const out = (reason, outcome = 'manual_review') =>
    Object.freeze({ outcome, reason, action:'none', seatsReserved:0 });
  if (!observation || typeof observation !== 'object') return out('missing_observation');
  const { scope, request, catalog, fleet, operatorReady } = observation;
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
  if (operatorReady !== true) return out('operational_confirmation_missing');
  if (!Array.isArray(fleet)) return out('fleet_unverified');

  // Count only dispatchable seats that operations confirmed for this departure.
  // A driver or vehicle in two matching records warrants review, not double counting.
  const vehicles = new Set(), drivers = new Set();
  let remaining = request.passengers;
  for (const item of fleet.filter(exact)) {
    if (item.confirmed !== true || item.scheduleClear !== true) continue;
    if (typeof item.vehicleId !== 'string' || !item.vehicleId.trim()
      || typeof item.driverId !== 'string' || !item.driverId.trim()
      || !Number.isSafeInteger(item.seatsAvailable) || item.seatsAvailable < 0)
      return out('invalid_fleet_record');
    if (vehicles.has(item.vehicleId) || drivers.has(item.driverId))
      return out('ambiguous_fleet');
    vehicles.add(item.vehicleId);
    drivers.add(item.driverId);
    remaining = Math.max(0, remaining - item.seatsAvailable);
  }
  if (remaining > 0) return out('confirm_extra_vehicles', 'needs_fleet_confirmation');
  return out('criteria_met_in_simulation', 'eligible_for_review');
}
