// Executable adapter contract for a disposable fixture, deliberately with
// no built-in network transport, credential support, or HTTP entry point.
import {assessTransferFleetPix, transferFleetPixReference} from './transferFleetPixVerification.js'
const review = () => ({state:'manual_review'})
const testId = value => {
  if (typeof value!=='string' && !Number.isSafeInteger(value)) return null
  return /^[1-9][0-9]{0,19}$/.test(String(value)) ? String(value) : null
}
const keyFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const pixRejectedStates = new Set(['not_found','disabled','hold_expired','insufficient_window','unavailable','pix_window_expired'])
const PIX_MIN_MS = 30*60_000

export async function simulateTransferFleetPixIssuance({ enabled, db, bookingId, buyerId, transport, now=Date.now }) {
  const reference = transferFleetPixReference(bookingId)
  if (enabled!==true || !reference || !transferFleetPixReference(buyerId)
      || transport?.kind!=='disposable-fixture' || typeof transport.createPix!=='function'
      || typeof transport.getPayment!=='function') return {state:'disabled'}
  const scope={p_booking:bookingId,p_buyer:buyerId}
  try {
    const plan=await db.rpc('plan_transfer_fleet_pix_window',{p_booking_id:bookingId,p_buyer_id:buyerId})
    if (plan.error) return review()
    if (pixRejectedStates.has(plan.data?.state)) return {state:plan.data.state}
    if (!['planned','already_planned'].includes(plan.data?.state) || !keyFormat.test(plan.data.request_key||'')) return review()
    const arm=await db.rpc('arm_transfer_pix_agenda',scope)
    if (arm.error) return review()
    if (arm.data==='already_armed') return {state:'check_existing_attempt'}
    if (arm.data!=='armed') return review()

    const load=await db.rpc('read_transfer_pix_test_issuance',scope)
    const a=load.data
    if (load.error || a?.bookingId!==bookingId || a?.requestKey!==plan.data.request_key
      || a.provider!=='mercadopago' || a.currency!=='BRL' || !testId(a.collectorId)
      || !Number.isSafeInteger(a.amountCents) || a.amountCents<=0) return review()
    const expiration=Date.parse(a.pixExpiresAt), hold=Date.parse(a.holdUntil), started=Date.parse(a.plannedAt)
    if (!(expiration>now()+PIX_MIN_MS && hold-expiration===5*60_000 && expiration-started===31*60_000
      && expiration===Date.parse(plan.data.pix_expires_at))) return review()

    // No automatic retries. An ambiguous response leaves the claim armed.
    // The payload is tested against the shape of the existing Payments API.
    const created=await transport.createPix({
      idempotencyKey:a.requestKey, external_reference:reference, transaction_amount:a.amountCents/100,
      payment_method_id:'pix', date_of_expiration:new Date(expiration).toISOString(),
    })
    const paymentId=testId(created?.id)
    if (!paymentId || created?.live_mode!==false || created?.external_reference!==reference) return review()
    const matched=await db.rpc('bind_transfer_pix_agenda',{
      p_booking:bookingId,p_key:a.requestKey,p_payment_id:paymentId,
    })
    if (matched.error || !['bound','already_bound'].includes(matched.data)) return review()
    const official=await transport.getPayment(paymentId)
    const observedAt=now()
    const state=assessTransferFleetPix({attempt:{...a,paymentId},official,observedAt})
    const transaction=official?.point_of_interaction?.transaction_data
    const expiresAt=Date.parse(official?.date_of_expiration)
    if (state.state!=='unresolved' || official?.status!=='pending' || official?.status_detail!=='pending_waiting_transfer'
      || expiresAt<=observedAt || typeof transaction?.qr_code!=='string'
      || !transaction.qr_code.startsWith('000201') || transaction.qr_code.length>1024) return review()
    return {state:'test_qr_validated',expiresAt:new Date(expiresAt).toISOString()}
  } catch {
    return review()
  }
}
