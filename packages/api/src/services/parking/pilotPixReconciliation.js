// Draft reconciliation policy for one assisted parking Pix. Callers must pass
// the attempt loaded server-side and a fresh authenticated gateway GET result;
// never call with webhook/request data. This module performs no I/O or writes.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const gatewayId = (value) => {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null
  if (typeof value !== 'number' && typeof value !== 'string') return null
  return /^[1-9][0-9]{0,19}$/.test(String(value)) ? String(value) : null
}
const exactReal = (value) => value === 1 || value === '1' || value === '1.0' || value === '1.00'

export const privateParkingPixReference = (reservationId) =>
  typeof reservationId === 'string' && uuid.test(reservationId) ? 'turiva-parking-pilot-v1:' + reservationId : null

export function reconcilePrivateParkingPix({ attempt, payment }) {
  const reference = privateParkingPixReference(attempt?.reservationId)
  const collector = gatewayId(attempt?.collectorId)
  const paymentId = gatewayId(attempt?.paymentId)
  if (!reference || !collector || !paymentId || attempt.amountCents !== 100 ||
      attempt.currency !== 'BRL' || attempt.provider !== 'mercadopago') return 'manual_review'
  if (gatewayId(payment?.id) !== paymentId || gatewayId(payment?.collector_id) !== collector ||
      payment?.external_reference !== reference || payment?.live_mode !== true ||
      payment?.payment_method_id !== 'pix' || payment?.currency_id !== 'BRL' ||
      !exactReal(payment?.transaction_amount)) return 'manual_review'
  const notRefunded = payment.transaction_amount_refunded === 0 ||
    ['0', '0.0', '0.00'].includes(payment.transaction_amount_refunded)
  if (!notRefunded || !Array.isArray(payment.refunds) || payment.refunds.length !== 0) return 'manual_review'
  if (payment.status === 'pending' && payment.status_detail === 'pending_waiting_transfer') return 'awaiting_payment'
  if (payment.status === 'approved' && payment.status_detail === 'accredited') return 'verified_paid'
  return 'manual_review'
}
