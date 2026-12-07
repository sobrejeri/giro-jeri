import { requiredSupervisedTransferGap } from './supervisedTransferGap.js';

// Preflight for direct private transfers, never an accept/hold/dispatch command.
// Call only with internal DB evidence, never with client-supplied route/rule data.
// An overlap scan still cannot establish that two pickups are physically reachable.
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validId = value => typeof value === 'string' && uuid.test(value);
const unavailable = reason => ({ state:'manual_review', reason, effect:'none' });
const boundedInteger = (value,min,max) => Number.isInteger(value) && value>=min && value<=max;

export function checkDirectTransferAgenda({ booking, route, service, source, rule, repositioning } = {}) {
  if (booking?.service_type !== 'transfer' || booking.booking_mode !== 'private'
    || booking.order_group_id !== null || !validId(booking.id)
    || !boundedInteger(booking.people_count,1,80)) return unavailable('unsupported_booking');
  if (source !== 'direct_not_quote') return unavailable('source_unverified');
  // Current checkout can use service_id as a route id. Some paths also persist
  // route_id. No name matching or silent preference for a conflicting field.
  if (!validId(booking.service_id) || route?.id !== booking.service_id
    || (booking.route_id != null && booking.route_id !== route.id)
    || route.is_active !== true || route.quote_only !== false
    || !validId(route.transfer_id) || service?.id !== route.transfer_id || service.is_active !== true
    || service.modal !== 'terrestre') return unavailable('route_not_verified');
  if (rule?.route_id !== route.id || !boundedInteger(rule.duration_minutes,1,1440)
    || !boundedInteger(rule.turnaround_minutes,0,720)) return unavailable('route_timing_missing');
  if (repositioning?.confirmed !== true || repositioning.routeId !== route.id
    || !boundedInteger(repositioning.requiredMinutes,0,720)) return unavailable('repositioning_not_verified');
  const gapMinutes = requiredSupervisedTransferGap(repositioning.requiredMinutes);
  if (gapMinutes===null || gapMinutes>rule.turnaround_minutes) return unavailable('turnaround_insufficient');
  return { state:'timing_precheck_only', reason:'schedule_still_requires_concurrency_and_capacity_checks',
    occupiedMinutes:rule.duration_minutes+rule.turnaround_minutes, effect:'none' };
}
