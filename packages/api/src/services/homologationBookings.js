// Exact, server-managed fixture IDs. Never infer test status from customer
// input, account names, prices, or historical payments.
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export function isHomologationBooking(id, env = process.env) {
  if (typeof id !== 'string') return false;
  const value = id.toLowerCase();
  if (!UUID.test(value)) return false;
  return (env.TURIVA_HOMOLOGATION_BOOKING_IDS || '').split(',')
    .some(raw => raw.trim().toLowerCase() === value);
}

export function blocksHomologationCheckout(bookings, env = process.env) {
  // A mixed group is blocked in its entirety; do not silently charge the
  // other items using a changed total approved for the original group.
  return bookings.some(booking => isPrivateOperatorFixture(booking?.id, env));
}

// Scope is explicit on the server and never accepted from a request body.
export function isPrivateOperatorFixture(id, env = process.env) {
  if (isPrivatePixSignalFixture(id, env)) return true;
  return isHomologationBooking(id, env) ||
    isHomologationBooking(id, { TURIVA_HOMOLOGATION_BOOKING_IDS: env.TURIVA_TRANSFER_HOMOLOGATION_BOOKING_IDS }) ||
    isHomologationBooking(id, { TURIVA_HOMOLOGATION_BOOKING_IDS: env.TURIVA_SHARED_TOUR_HOMOLOGATION_BOOKING_IDS });
}

export function canRunTransferFixture(id, actor, env = process.env) {
  return isHomologationBooking(id, env)
    && isHomologationBooking(id, { TURIVA_HOMOLOGATION_BOOKING_IDS: env.TURIVA_TRANSFER_HOMOLOGATION_BOOKING_IDS })
    && env.TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED === 'true'
    && actor?.user_type === 'operator' && actor.is_active === true
    && (env.TURIVA_TRANSFER_HOMOLOGATION_PAIRS || '').split(',')
      .some(pair => pair.trim().toLowerCase() === `${id.toLowerCase()}:${actor.id.toLowerCase()}`);
}
export function onlyPrivateTransferFixture(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  if (!canRunTransferFixture(req.params.id, req.user)) {
    return res.status(404).json({ error: 'Reserva fora deste piloto.' });
  }
  return next();
}

export function isPrivatePixSignalFixture(id, env = process.env) {
  const ids = [env.TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID, env.TURIVA_SINAL_REAL_ARCHIVED_HOMOLOGATION_BOOKING_ID];
  return typeof id === 'string' && ids.some(pix => UUID.test(pix ?? '') && id.toLowerCase() === pix);
}

// These exact pilot records store proofs in a separate ledger. Legacy mutation
// cannot cancel, conclude, notify, or start a payment flow for them.
export function protectPixSignalFixture(env = process.env) {
  return (req, res, next) => {
    if (!isPrivatePixSignalFixture(req.params.id, env)) return next();
    res.set('Cache-Control', 'private, no-store');
    return res.status(409).json({error:'Ação do fluxo comum indisponível nesta reserva de teste.',code:'PRIVATE_SIGNAL_PILOT'});
  };
}
