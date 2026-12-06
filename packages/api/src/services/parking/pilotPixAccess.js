import { privateParkingPixReference } from './pilotPixReconciliation.js'

export const PILOT_PIX_WEBHOOK_PATH = '/pilot/pix-notifications'
export const PILOT_PIX_WEBHOOK_URL = 'https://giro-jeri-api.onrender.com/api/parking' + PILOT_PIX_WEBHOOK_PATH

export function privatePixAccess(env, lot, buyer, now = Date.now()) {
  const authorizationEnds = Date.parse(env.TURIVA_PILOT_PIX_AUTHORIZED_UNTIL || '')
  if (!(authorizationEnds > now && authorizationEnds <= now + 24 * 60 * 60 * 1000)
    || env.RENDER_SERVICE_ID !== 'srv-d7jnvqiqqhas738iu8ig'
    || env.TURIVA_PARKING_SANDBOX === 'true' || env.TURIVA_PARKING_PRIVATE_PILOT !== 'true'
    || env.TURIVA_PARKING_PRIVATE_PIX !== 'true') return null

  const config = {
    enabled: true, lotId: env.TURIVA_PILOT_LOT_ID, reservationId: env.TURIVA_PILOT_RESERVATION_ID,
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
