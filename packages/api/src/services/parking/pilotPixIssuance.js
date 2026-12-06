// Private service component. No HTTP route is registered here. A future
// caller must supply an authenticated buyer, the authoritative server config,
// and a payer profile loaded with that buyer's ID, not request-body values.
import { PILOT_PIX_QR_MS, PILOT_PIX_WEBHOOK_URL } from './pilotPixAccess.js'
import { checkPilotPixReceiver } from './pilotPixReceiver.js'
import { privateParkingPixReference, reconcilePrivateParkingPix } from './pilotPixReconciliation.js'

const paymentApi = 'https://api.mercadopago.com/v1/payments'
const idPattern = /^[1-9][0-9]{0,19}$/
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const review = () => ({ state: 'manual_review' })
const blocked = () => ({ state: 'unavailable' })
const paymentId = value => (typeof value === 'string' || Number.isSafeInteger(value)) && idPattern.test(String(value))
  ? String(value) : null

export async function issuePrivateParkingPix({ db, config, buyer, payer, token, fetchFn = fetch, now = Date.now }) {
  const { enabled, reservationId, lotId, buyerId, operatorId, collectorId, authorizationEnds } = config || {}
  const ref = privateParkingPixReference(reservationId)
  const ids = [reservationId, lotId, buyerId, operatorId]
  if (enabled !== true || !(authorizationEnds > now() + PILOT_PIX_QR_MS) || !ids.every(privateParkingPixReference) || new Set(ids).size !== ids.length
      || buyer?.id !== buyerId || buyer?.user_type !== 'tourist' || buyer?.is_active !== true
      || payer?.userId !== buyerId) return blocked()

  const email = typeof payer.email === 'string' ? payer.email.trim() : ''
  const document = typeof payer.document === 'string' ? payer.document.replace(/[.\/-]/g, '') : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254
      || !/^(?:\d{11}|\d{14})$/.test(document) || /^(\d)\1+$/.test(document)) return blocked()

  try {
    const preflight = await checkPilotPixReceiver({ token, expectedCollector: collectorId, fetchFn })
    if (!preflight.verified) return blocked()
    const claimed = await db.rpc('parking_claim_private_pix', {
      p_reservation_id: reservationId, p_buyer_id: buyerId, p_lot_id: lotId,
      p_operator_id: operatorId, p_collector_id: String(collectorId),
    })
    if (claimed.error) return review()
    if (claimed.data?.result === 'unavailable') return blocked()
    if (claimed.data?.result !== 'claimed' || !uuidV4.test(claimed.data.idempotency_key || '')) return review()
    const key = claimed.data.idempotency_key
    const expires = Date.parse(claimed.data.expires_at)
    if (!(expires > now() + 31 * 60 * 1000 && expires <= authorizationEnds)) return review()

    // Irrespective of transport errors there is at most one POST. The database
    // claim remains consumed until reviewed by a human; no automatic retry.
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
    const response = await fetchFn(paymentApi, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
      body: JSON.stringify({
        transaction_amount: 1, external_reference: ref, payment_method_id: 'pix',
        description: 'Turiva - piloto privado de estacionamento', notification_url: PILOT_PIX_WEBHOOK_URL,
        date_of_expiration: new Date(expires).toISOString().replace('Z', '+00:00'),
        payer: { email, identification: { type: document.length === 14 ? 'CNPJ' : 'CPF', number: document } },
      }),
    })
    if (!response.ok) return review()
    const created = await response.json()
    const id = paymentId(created?.id)
    if (!id || created.external_reference !== ref) return review()
    const saved = await db.rpc('parking_record_private_pix', {
      p_reservation_id: reservationId, p_idempotency_key: key, p_payment_id: id,
    })
    if (saved.error || saved.data !== true) return review()

    const received = await fetchFn(paymentApi + '/' + id, {
      method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(7000),
    })
    if (!received.ok) return review()
    const payment = await received.json()
    const verified = reconcilePrivateParkingPix({
      attempt: { reservationId, paymentId: id, collectorId, amountCents: 100, currency: 'BRL', provider: 'mercadopago' },
      payment,
    })
    if (verified !== 'awaiting_payment') return review()
    const expiresAt = Date.parse(payment.date_of_expiration)
    const code = payment.point_of_interaction?.transaction_data?.qr_code
    if (!(expiresAt > now() && expiresAt <= expires) || typeof code !== 'string'
      || !code.startsWith('000201') || code.length > 1024) return review()
    return { state: 'awaiting_payment', pixCode: code, expiresAt: new Date(expiresAt).toISOString() }
  } catch {
    return review()
  }
}
