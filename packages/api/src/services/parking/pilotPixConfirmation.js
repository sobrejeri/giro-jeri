// A fresh authenticated GET is the only payment evidence. Webhook and client
// bodies are not trusted as a receipt. This component registers no HTTP route.
import { privateParkingPixReference, reconcilePrivateParkingPix } from './pilotPixReconciliation.js'

const endpoint = 'https://api.mercadopago.com/v1/payments/'
const paymentPattern = /^[1-9][0-9]{0,19}$/
const collectorPattern = /^[1-9][0-9]{2,19}$/
const review = () => ({ state: 'manual_review' })

export async function confirmPrivateParkingPix({ db, config, buyer, token, fetchFn = fetch }) {
  const { enabled, reservationId, lotId, buyerId, operatorId, collectorId } = config || {}
  const ids = [reservationId, lotId, buyerId, operatorId]
  if (enabled !== true || !ids.every(privateParkingPixReference) || new Set(ids).size !== ids.length
      || buyer?.is_active !== true || buyer.id !== buyerId || buyer.user_type !== 'tourist'
      || typeof token !== 'string' || !token.startsWith('APP_USR-')
      || typeof collectorId !== 'string' || !collectorPattern.test(collectorId)) return { state: 'unavailable' }

  try {
    const { data: slot, error } = await db.from('parking_private_pix_pilot')
      .select('reservation_id,collector_id,amount_cents,currency,payment_id')
      .eq('slot', 'r1-v1').eq('reservation_id', reservationId).maybeSingle()
    if (error) return review()
    if (!slot) return { state: 'not_issued' }
    if (slot.reservation_id !== reservationId || slot.collector_id !== collectorId
        || slot.amount_cents !== 100 || slot.currency !== 'BRL'
        || typeof slot.payment_id !== 'string' || !paymentPattern.test(slot.payment_id)) return review()

    const response = await fetchFn(endpoint + slot.payment_id, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    })
    if (!response.ok) return review()
    const state = reconcilePrivateParkingPix({
      attempt: {
        reservationId, collectorId, paymentId: slot.payment_id, amountCents: 100, currency: 'BRL', provider: 'mercadopago',
      },
      payment: await response.json(),
    })
    if (state === 'awaiting_payment') return { state }
    if (state !== 'verified_paid') return review()

    const result = await db.rpc('parking_confirm_private_pix', {
      p_reservation_id: reservationId, p_buyer_id: buyerId, p_lot_id: lotId, p_operator_id: operatorId,
      p_collector_id: collectorId, p_payment_id: slot.payment_id,
    })
    if (result.error || !['confirmed', 'already_confirmed'].includes(result.data)) return review()
    return { state: 'confirmed' }
  } catch {
    return review()
  }
}
