// Eligibility for the new shared-tour scheduling flow. This module does not
// activate the flow, mutate bookings, grant acceptance, or dispatch vehicles.
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d(?::00)?$/;

export function validDeparture(value) {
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

// Collect facts for the read-only preflight from the catalog, never from a
// customer's request body. A missing table/row or conflicting schedule is
// treated as unverified; there is no legacy "fail open" in the preflight.
export async function readSharedTourAgendaCatalog(db, departure) {
  const exact = validDeparture(departure);
  if (!exact) return null;
  const [tourId, regionId, date, time] = exact;
  const rows = async (query) => {
    const {data, error} = await query;
    if (error || !Array.isArray(data)) throw new Error('catalog_unverified');
    return data;
  };
  try {
    const [tours, regions, schedules, rules] = await Promise.all([
      rows(db.from('tours').select('id,region_id,category_id,category_ids,is_active,is_shared_enabled,shared_price_per_person').eq('id',tourId)),
      rows(db.from('regions').select('id,is_active').eq('id',regionId)),
      rows(db.from('tour_schedules').select('id,region_id,departure_time,active_weekdays,is_active').eq('tour_id',tourId).eq('departure_time',time)),
      rows(db.from('vehicle_pricing_rules').select('vehicle_id').eq('service_type','tour').eq('service_id',tourId).eq('is_active',true)),
    ]);
    if (tours.length !== 1 || regions.length !== 1 || regions[0].is_active !== true) return null;
    const tour = tours[0];
    const categories = [...new Set([tour.category_id, ...(tour.category_ids || [])].filter(Boolean))];
    if (!categories.length || rules.some(x=>!x.vehicle_id)) return null;
    const vehicleIds = [...new Set(rules.map(x=>x.vehicle_id))];
    const [categoryRows, vehicles] = await Promise.all([
      rows(db.from('categories').select('id,modal,is_active').in('id',categories)),
      vehicleIds.length
        ? rows(db.from('vehicles').select('id,modal,is_transport,requires_opt_in').in('id',vehicleIds)) : [],
    ]);
    if (categoryRows.length !== categories.length || vehicles.length !== vehicleIds.length) return null;
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
    const matching = schedules.filter(s => s.is_active === true
       && (s.region_id || tour.region_id) === regionId
       && s.departure_time?.slice(0,5) === time && s.active_weekdays?.includes(weekday));
    return {
      active:tour.is_active === true,
      sharedEnabled:tour.is_shared_enabled === true,
      modal:categoryRows.every(c=>c.is_active === true && c.modal === 'terrestre') ? 'terrestre' : null,
      hasRestrictedVehicles:vehicles.some(v=>v.is_transport !== false
        && (v.is_transport !== true || v.modal !== 'terrestre' || v.requires_opt_in !== false)),
      matchesDeparture:matching.length === 1,
      pricePerPerson:Number(tour.shared_price_per_person),
    };
  } catch { return null; }
}
