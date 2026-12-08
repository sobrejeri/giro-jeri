// Homologation-only policy for the driver's pending completion view.
// All three inputs must be built on the server, not from request JSON.
// No message, no storage, no OTP issuance, no booking mutation.
const TTL_MS = 10 * 60_000;
const id = (x) => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x);
const time = (x) => Number.isSafeInteger(x) && x > 0;
export function normalizeBrazilDriverWhatsApp(input) {
  if (typeof input !== 'string' || input.length > 32 || !/^\+?[0-9 ()-]+$/.test(input)) return null;
  const digits = input.replace(/\D/g, '');
  if (input.startsWith('+') && digits.length !== 13) return null;
  const national = digits.length === 13 && digits.startsWith('55') ? digits.slice(2) : digits;
  return /^[1-9][0-9]9[0-9]{8}$/.test(national) ? '+55' + national : null;
}
const locked = () => ({ state: 'verification_required', rides: [] });

function listAssignedDriverRides({ verifiedSession, currentBindings, assignments, nowMs } = {}, ready) {
  const s = verifiedSession;
  if (s?.kind !== 'verified_driver_whatsapp' || !id(s.driverId) || !id(s.operatorId) || !id(s.bindingVersion)
    || !time(nowMs) || !time(s.verifiedAtMs) || !time(s.expiresAtMs) || s.verifiedAtMs > nowMs
    || s.expiresAtMs <= nowMs || s.expiresAtMs - s.verifiedAtMs > TTL_MS
    || !normalizeBrazilDriverWhatsApp(s.phone) || normalizeBrazilDriverWhatsApp(s.phone) !== s.phone
    || !Array.isArray(currentBindings) || !Array.isArray(assignments)) return locked();
  const active = currentBindings.filter((b) => b?.active === true
    && normalizeBrazilDriverWhatsApp(b.phone) === s.phone);
  if (active.length !== 1 || active[0].driverId !== s.driverId || active[0].operatorId !== s.operatorId
    || active[0].version !== s.bindingVersion) return locked();

  const rides = [];
  const committed = new Set();
  for (const a of assignments) {
    if (a?.driverId !== s.driverId || a.operatorId !== s.operatorId || a.bindingVersion !== s.bindingVersion
      || a.current !== true || a.serviceType !== 'private_transfer' || a.paymentConfirmed !== true || !ready(a)
      || !id(a.publicRef) || !time(a.pickupMs) || committed.has(a.publicRef)) continue;
    committed.add(a.publicRef);
    rides.push({ reference: a.publicRef, pickupMs: a.pickupMs, service: 'Transfer privativo' });
  }
  rides.sort((a,b) => a.pickupMs - b.pickupMs || a.reference.localeCompare(b.reference));
  return { state: 'verified', rides };
}


export function listDriverPendingCompletion(input) {
  return listAssignedDriverRides(input,a=>a.status==='in_progress' && a.pinRequired===true && a.pinConsumed===false);
}

export function listDriverPendingPickup(input) {
  return listAssignedDriverRides(input,a=>a.status==='dispatched' && a.pickupConfirmed===false);
}
