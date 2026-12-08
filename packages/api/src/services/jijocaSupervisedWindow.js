import { requiredSupervisedTransferGap } from './supervisedTransferGap.js';

export const JIJOCA_OUTBOUND_ROUTE_ID = '850a3dfe-4e22-4281-b33e-001affa6178f';
const minute = 60_000;
const maxAge = 15 * minute;
const maxHorizon = 14 * 24 * 60 * minute;
const timestamp = (n) => Number.isSafeInteger(n) && n > 0 && n <= 8.64e15;
const stop = (reason, resource = null, side = null) => ({
  result: 'manual_review', reason, resource, side, effect: 'none',
});

export function previewJijocaSupervisedWindow(input, nowMs = Date.now()) {
  if (!input || input.routeId !== JIJOCA_OUTBOUND_ROUTE_ID) return stop('route_not_supported');
  const { requestedPickupMs, durationMinutes, durationConfirmed, schedules } = input;
  if (durationConfirmed !== true || !Number.isSafeInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    return stop('duration_unverified');
  }
  if (!timestamp(nowMs) || !timestamp(requestedPickupMs) || requestedPickupMs <= nowMs ||
      requestedPickupMs > nowMs + maxHorizon) return stop('pickup_outside_review_horizon');
  if (!Array.isArray(schedules) || schedules.length !== 2 ||
      !['driver', 'vehicle'].every(kind => schedules.some(s => s?.kind === kind))) {
    return stop('schedule_unverified');
  }
  let earliest = nowMs + 1;
  let latest = nowMs + maxHorizon - durationMinutes * minute;
  const duration = durationMinutes * minute;
  for (const s of schedules) {
    const window = s.freeWindow;
    if (s.verified !== true || !timestamp(s.confirmedAtMs) ||
        nowMs < s.confirmedAtMs || nowMs - s.confirmedAtMs >= maxAge ||
        window?.confirmed !== true || !timestamp(window.startMs) ||
        !timestamp(window.endMs) || window.startMs >= window.endMs) {
      return stop('schedule_unverified', s.kind);
    }
    const beforeGap = requiredSupervisedTransferGap(s.before?.repositionMinutes);
    if (s.before?.confirmed !== true || !timestamp(s.before.readyAtMs) || beforeGap === null) {
      return stop('movement_unverified', s.kind, 'before');
    }
    earliest = Math.max(earliest, window.startMs, s.before.readyAtMs + beforeGap * minute);
    latest = Math.min(latest, window.endMs - duration);
    if (s.after === null) continue; // explicitly verified that there is no following pickup
    const afterGap = requiredSupervisedTransferGap(s.after?.repositionMinutes);
    if (s.after?.confirmed !== true || !timestamp(s.after.pickupAtMs) || afterGap === null) {
      return stop('movement_unverified', s.kind, 'after');
    }
    latest = Math.min(latest, s.after.pickupAtMs - afterGap * minute - duration);
  }
  if (earliest > latest) return stop('no_joint_window');
  if (requestedPickupMs < earliest || requestedPickupMs > latest) {
    return { ...stop('requested_pickup_outside_window'), evidenceWindow: { earliestPickupMs: earliest, latestPickupMs: latest } };
  }
  return { result:'fits_confirmed_windows', reason:'requires_final_human_review', effect:'none' };
}
