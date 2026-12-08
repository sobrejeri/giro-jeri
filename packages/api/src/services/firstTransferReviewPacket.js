// Composes a trusted read-only database preview with a human's availability
// and vehicle-price confirmation. It does not accept, charge, hold or dispatch.
import { evaluateSupervisedTransferGaps } from './supervisedTransferGap.js';
import { JIJOCA_OUTBOUND_ROUTE_ID, previewJijocaSupervisedWindow } from './jijocaSupervisedWindow.js';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const version = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const current = n => Number.isSafeInteger(n) && n>0;
const within = (now,evidence,maxAgeMs) => current(evidence) && evidence<=now && now-evidence<=maxAgeMs;
const outcome = (state,reason,extra={}) => ({state,reason,effect:'none',...extra});

export function makeFirstTransferReviewPacket({ agenda, evidence, nowMs } = {}) {
  const manual = reason=>outcome('manual_review',reason);
  const source = agenda?.review_snapshot;
  if (agenda?.state!=='timing_fit_requires_human_repositioning_and_price_review' || agenda?.effect!=='none') {
    return manual('agenda_not_cleared');
  }
  if (!source || !current(nowMs) || !within(nowMs,source.observedAtMs,120_000)
    || !version.test(source.bookingVersion??'') || !current(source.startMs) || source.startMs<=nowMs
    || !current(source.endMs) || source.endMs<=source.startMs
    || !['bookingId','routeId','operatorId','driverResourceId','vehicleResourceId','catalogVehicleId'].every(k=>uuid.test(source[k]??''))
    || source.driverResourceId===source.vehicleResourceId) return manual('agenda_snapshot_unverified');

  if (evidence?.origin!=='human_operator_review' || !within(nowMs,evidence.confirmedAtMs,900_000)
    || ['bookingId','routeId','operatorId','driverResourceId','vehicleResourceId','catalogVehicleId','bookingVersion','startMs','endMs']
      .some(k=>evidence[k]!==source[k])) return manual('evidence_stale_or_out_of_scope');

  const schedules=evidence.schedules;
  if (!Array.isArray(schedules) || schedules.length!==2
    || !schedules.every(s=>s && ['driver','vehicle'].includes(s.kind)
      && s.resourceId===source[s.kind==='driver'?'driverResourceId':'vehicleResourceId'])) {
    return manual('resource_scope_unverified');
  }
  const jijocaOutbound=source.routeId===JIJOCA_OUTBOUND_ROUTE_ID;
  if (jijocaOutbound) {
    const durationMinutes=(source.endMs-source.startMs)/60_000;
    if (evidence.durationConfirmed!==true || evidence.durationMinutes!==durationMinutes) {
      return manual('duration_unverified');
    }
    // Use only the departure and duration bound to the trusted booking snapshot.
    const window=previewJijocaSupervisedWindow({
      routeId:source.routeId, requestedPickupMs:source.startMs,
      durationMinutes, durationConfirmed:true, schedules,
    },nowMs);
    if (window.effect!=='none' || window.result!=='fits_confirmed_windows') {
      // Keep all internal schedule timestamps out of the combined result.
      return outcome('manual_review',window.reason,{resource:window.resource??null,side:window.side??null});
    }
  } else {
    const gap=evaluateSupervisedTransferGaps({startMs:source.startMs,endMs:source.endMs,schedules});
    if (gap.effect!=='none' || gap.state!=='gap_fit_only') {
      return outcome('manual_review',gap.reason,{resource:gap.resource,side:gap.side});
    }
  }

  const price=evidence.price;
  const sourceConfirmed = (price?.source==='catalog_vehicle_rate' && source.catalogVehiclePriceCurrent===true)
    || (price?.source==='individual_price_approved' && price.approvedForThisBooking===true);
  if (!sourceConfirmed || price?.confirmed!==true || price.currency!=='BRL'
    || price.vehicleResourceId!==source.vehicleResourceId || price.catalogVehicleId!==source.catalogVehicleId
    || !current(source.bookedAmountCents) || price.expectedCents!==source.bookedAmountCents) {
    return manual('vehicle_price_unconfirmed');
  }
  return outcome('ready_for_human_decision',jijocaOutbound
    ? 'confirmed_joint_window_and_vehicle_price_checked' : 'agenda_gap_and_vehicle_price_checked');
}
