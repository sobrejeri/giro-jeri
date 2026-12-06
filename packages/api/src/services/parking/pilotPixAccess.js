import { privateParkingPixReference } from './pilotPixReconciliation.js'

export const PILOT_PIX_WEBHOOK_PATH = '/pilot/pix-notifications'
export const PILOT_PIX_WEBHOOK_URL = 'https://giro-jeri-api.onrender.com/api/parking' + PILOT_PIX_WEBHOOK_PATH

export const PILOT_PIX_QR_MS = 35 * 60 * 1000
const ISSUE_BUFFER_MS = 60 * 1000

export function privatePixAccess(env, lot, buyer, action, now = Date.now()) {
  const authorizationEnds = Date.parse(env.TURIVA_PILOT_PIX_AUTHORIZED_UNTIL || '')
  if (env.RENDER_SERVICE_ID !== 'srv-d7jnvqiqqhas738iu8ig'
    || env.TURIVA_PARKING_SANDBOX === 'true' || env.TURIVA_PARKING_PRIVATE_PILOT !== 'true'
    || env.TURIVA_PARKING_PRIVATE_PIX !== 'true') return null
  // Disabling emission must not disable verification of an already-issued Pix.
  if (action === 'issue' && (env.TURIVA_PARKING_PRIVATE_PIX_ISSUE !== 'true'
      || !(authorizationEnds > now + PILOT_PIX_QR_MS + ISSUE_BUFFER_MS
        && authorizationEnds <= now + 24 * 60 * 60 * 1000))) return null
  if (action !== 'issue' && action !== 'check') return null

  const config = {
    enabled: true, authorizationEnds, lotId: env.TURIVA_PILOT_LOT_ID, reservationId: env.TURIVA_PILOT_RESERVATION_ID,
    buyerId: env.TURIVA_PILOT_BUYER_ID, operatorId: env.TURIVA_PILOT_OPERATOR_ID,
    collectorId: env.TURIVA_PILOT_PIX_COLLECTOR_ID,
  }
  const ids = [config.lotId, config.reservationId, config.buyerId, config.operatorId]
  if (!ids.every(privateParkingPixReference) || new Set(ids).size !== 4
      || !/^[1-9][0-9]{2,19}$/.test(config.collectorId || '') || lot !== config.lotId
      || buyer?.is_active !== true || buyer.id !== config.buyerId || buyer.user_type !== 'tourist') return null
  return config
}

// No body inspection, database, gateway lookup, log or customer notification.
// The isolated checkout uses a separately authenticated provider status lookup.
export function acknowledgePrivatePixNotification(_req, res) {
  return res.status(200).end()
}

// Defense in depth if a provider also sends the notice to the commercial
// webhook. An unresolved private slot is identified via an authenticated
// provider read, never by a reference asserted in the incoming notification.
export async function isPrivatePixCommercialNotice({ db, paymentId, lookup }) {
  if (!/^[1-9][0-9]{0,19}$/.test(paymentId || '')) return false
  const { data: slot, error } = await db.from('parking_private_pix_pilot')
    .select('reservation_id,collector_id,payment_id').eq('slot', 'r1-v1').maybeSingle()
  if (error || !slot) return false
  if (slot.payment_id) return slot.payment_id === paymentId
  const ref = privateParkingPixReference(slot.reservation_id)
  if (!ref) return false
  const official = await lookup(paymentId)
  return String(official?.id) === paymentId && official?.external_reference === ref
    && String(official?.collector_id) === slot.collector_id && official?.live_mode === true
    && official?.payment_method_id === 'pix'
}
