// Supervised first transfer only. This precheck never accepts a booking,
// updates any rule or allocates a resource. Schedules and travel estimates
// must come from the authenticated human review, not the booking request.
export const SUPERVISED_TRANSFER_BUFFER_MINUTES = 30;
const minute = 60_000;
const timestamp = n => Number.isSafeInteger(n) && n>0;

export function requiredSupervisedTransferGap(repositionMinutes) {
  if (!Number.isSafeInteger(repositionMinutes) || repositionMinutes<0 || repositionMinutes>720) return null;
  return repositionMinutes+SUPERVISED_TRANSFER_BUFFER_MINUTES;
}

export function evaluateSupervisedTransferGaps({ startMs, endMs, schedules } = {}) {
  const result = (reason, resource, side) => ({state:'manual_review',reason,resource,side,effect:'none'});
  if (!timestamp(startMs) || !timestamp(endMs) || startMs>=endMs || !Array.isArray(schedules) || schedules.length!==2
    || new Set(schedules.map(x=>x?.kind)).size!==2
    || !schedules.every(x=>['driver','vehicle'].includes(x?.kind))) return result('schedule_unverified',null,null);

  for (const s of schedules) {
    if (s.verified!==true) return result('schedule_unverified',s.kind,null);
    // Even the first assignment needs a known starting point and time.
    // Departure from a preceding service uses its physical finish time, not
    // its already padded calendar end, so the safety margin is not doubled.
    const before=s.before;
    if (before?.confirmed!==true || !timestamp(before.readyAtMs)) return result('movement_unverified',s.kind,'before');
    let required=requiredSupervisedTransferGap(before.repositionMinutes);
    if (required===null) return result('movement_unverified',s.kind,'before');
    if (startMs-before.readyAtMs<required*minute) return result('gap_insufficient',s.kind,'before');

    const after=s.after;
    // null is the only accepted representation of an explicitly verified
    // absence of a following pickup. Omitted/unknown is not the same thing.
    if (after===null) continue;
    if (after?.confirmed!==true || !timestamp(after.pickupAtMs)) return result('movement_unverified',s.kind,'after');
    required=requiredSupervisedTransferGap(after.repositionMinutes);
    if (required===null) return result('movement_unverified',s.kind,'after');
    if (after.pickupAtMs-endMs<required*minute) return result('gap_insufficient',s.kind,'after');
  }

  return {state:'gap_fit_only',reason:'requires_final_human_review',effect:'none'};
}
