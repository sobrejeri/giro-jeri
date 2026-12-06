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
  return bookings.some(booking => isHomologationBooking(booking?.id, env));
}
