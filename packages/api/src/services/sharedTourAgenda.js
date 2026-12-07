// Eligibility for the new shared-tour scheduling flow. This module does not
// activate the flow, mutate bookings, grant acceptance, or dispatch vehicles.
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d(?::00)?$/;

function validDeparture(value) {
  if (!value || !uuid.test(value.tourId ?? '') || !uuid.test(value.regionId ?? '')
    || !/^\d{4}-\d{2}-\d{2}$/.test(value.date ?? '') || !timePattern.test(value.time ?? '')) return null;
  const date = new Date(value.date + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value.date) return null;
  return [value.tourId.toLowerCase(), value.regionId.toLowerCase(), value.date, value.time.slice(0, 5)];
}

export function canMarkSharedTourAgendaOnly({ enabled, scope, booking, catalog } = {}) {
  if (enabled !== true || !booking || !catalog || booking.service_type !== 'tour'
    || booking.booking_mode !== 'shared' || booking.order_group_id != null
    || !Number.isInteger(booking.people_count) || booking.people_count < 1
    || booking.people_count > 2_147_483_647 || catalog.active !== true
    || catalog.sharedEnabled !== true || catalog.modal !== 'terrestre'
    || catalog.hasRestrictedVehicles !== false || catalog.matchesDeparture !== true
    || !Number.isFinite(catalog.pricePerPerson) || catalog.pricePerPerson <= 0
    || !Array.isArray(booking.vehicles) || booking.vehicles.length !== 0) return false;
  const expected = validDeparture(scope);
  const actual = validDeparture({tourId:booking.service_id, regionId:booking.region_id,
    date:booking.service_date, time:booking.service_time});
  return !!expected && !!actual && expected.every((value, i) => value === actual[i]);
}

// Input is a persisted booking row, not the browser's proposal. Keep the
// operator's explicit road-modal preference and municipality coverage.
export function evaluateSharedTourAgendaOperator(booking, { active, regionIds, servesRoad } = {}) {
  if (booking?.shared_tour_agenda_only !== true || booking.service_type !== 'tour'
    || booking.booking_mode !== 'shared' || booking.order_group_id != null) return 'legacy';
  if (active !== true || servesRoad !== true
    || !(regionIds instanceof Set) || !regionIds.has(booking.region_id)) return 'ineligible';
  return 'eligible';
}
