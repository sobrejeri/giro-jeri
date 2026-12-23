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
  const pilotosPix=['11b69274-ccc8-484a-ab0a-ae2cb636585e',env.TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID,env.TURIVA_SINAL_REAL_ARCHIVED_HOMOLOGATION_BOOKING_ID];
  if(typeof id==='string'&&pilotosPix.some(pix=>UUID.test(pix??'')&&id.toLowerCase()===pix))return true;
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

// Reserva de homologação concluída: fora dos números a pedido do admin.
export const RESERVA_TESTE_000025 = '5e02d87d-7939-4e7a-9d4d-be9b8efb8eb3'
