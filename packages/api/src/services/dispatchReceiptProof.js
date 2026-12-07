// Candidate for the commercial scope only. No callers in production.
// Inputs must come from server-owned booking/payment config and an authenticated
// provider lookup. Never supply webhook bodies or browser fields as evidence.
const MAX_SQL_CENTS = 9_999_999_999
const MAX_AGE_MS = 5 * 60 * 1000

function exactId(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value)
  return typeof value === 'string' && value.length > 0 && value.trim() === value ? value : null
}

export function amountToCents(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const raw = String(value)
  const pieces = /^(0|[1-9][0-9]{0,7})(?:\.([0-9]{1,2}))?$/.exec(raw)
  if (!pieces) return null
  const amount = Number(pieces[1])*100 + Number((pieces[2] || '').padEnd(2,'0'))
  return Number.isSafeInteger(amount) && amount <= MAX_SQL_CENTS ? amount : null
}

const reject = reason => ({verified:false, reason})

export function verifyMercadoPagoDispatchReceipt({expected, payment, retrievedAt, now=Date.now()}={}) {
  if (!expected || !payment) return reject('receipt_missing')
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(retrievedAt)
    || retrievedAt > now || now-retrievedAt > MAX_AGE_MS) return reject('verification_stale')
  const id = exactId(payment.id), collector = exactId(payment.collector_id)
  if (!id || !/^\d+$/.test(id) || id !== exactId(expected.transactionId)) return reject('wrong_transaction')
  if (typeof expected.bookingReference !== 'string' || !expected.bookingReference
    || payment.external_reference !== expected.bookingReference) return reject('wrong_booking')
  if (!collector || collector !== exactId(expected.collectorId)) return reject('wrong_receiver')
  if (payment.live_mode !== true || payment.currency_id !== 'BRL') return reject('wrong_environment_or_currency')
  if (payment.status !== 'approved' || payment.status_detail !== 'accredited') return reject('not_captured')
  const amount = amountToCents(payment.transaction_amount)
  if (!Number.isSafeInteger(expected.capturedAmountCents) || expected.capturedAmountCents < 1
    || amount !== expected.capturedAmountCents) return reject('wrong_capture_amount')
  // Unknown refund data isn't a clean receipt. Partial refunds cannot release
  // dispatch even if the provider still labels the payment approved.
  if (amountToCents(payment.transaction_amount_refunded) !== 0
    || !Array.isArray(payment.refunds) || payment.refunds.length !== 0) return reject('refund_unknown_or_present')
  const approvedAt = Date.parse(payment.date_approved || '')
  if (!Number.isFinite(approvedAt) || approvedAt > retrievedAt) return reject('missing_approval_time')
  return {verified:true, provider:'mercado_pago', transactionId:id,
    bookingReference:expected.bookingReference, collectorId:collector,
    capturedAmountCents:amount, currency:'BRL', approvedAt, retrievedAt}
}

// One captured credit-card charge in the platform account only. 'origin' is
// evidence supplied by the trusted credential-bound order reader, NOT the
// webhook and NOT a client-supplied account identifier. Caller integration
// and recipient/payables confirmation are deliberately not enabled here.
export function verifyPagarmeDispatchReceipt({expected, order, origin, retrievedAt, now=Date.now()}={}) {
  if (!order || !expected) return reject('receipt_missing')
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(retrievedAt)
    || retrievedAt > now || now-retrievedAt > MAX_AGE_MS) return reject('verification_stale')
  if (!origin || origin.environment !== 'production' || !exactId(expected.merchantId)
    || exactId(origin.merchantId) !== exactId(expected.merchantId)) return reject('merchant_unverified')
  if (origin.beneficiaryVerified !== true || origin.reversalClear !== true) return reject('beneficiary_or_reversal_unverified')
  if (!/^or_[a-z0-9]+$/i.test(order.id??'') || order.id !== expected.transactionId) return reject('wrong_transaction')
  if (typeof expected.bookingReference !== 'string' || !expected.bookingReference
    || order.code !== expected.bookingReference) return reject('wrong_booking')
  if (order.currency !== 'BRL') return reject('wrong_currency')
  if (order.status !== 'paid' || !Array.isArray(order.charges) || order.charges.length !== 1)
    return reject('capture_unverified')
  const charge=order.charges[0], transaction=charge?.last_transaction
  if (!/^ch_[a-z0-9]+$/i.test(charge?.id??'') || charge.status !== 'paid'
    || charge.currency!=='BRL' || charge.payment_method!=='credit_card'
    || transaction?.status!=='captured' || transaction.success!==true) return reject('capture_unverified')
  const reversalFieldClear=charge.canceled_amount===0
    || (charge.canceled_amount===undefined && origin.chargeCorroborated===true)
  if (!reversalFieldClear || charge.canceled_at != null) return reject('refund_unknown_or_present')
  const expectedAmount=expected.capturedAmountCents
  if (!Number.isSafeInteger(expectedAmount) || expectedAmount<1 || expectedAmount>MAX_SQL_CENTS
    || charge.amount!==expectedAmount || charge.paid_amount!==expectedAmount || transaction.amount!==expectedAmount) return reject('wrong_capture_amount')
  if (!Array.isArray(order.items) || !order.items.length || order.items.some(i=>
    !Number.isSafeInteger(i?.amount) || i.amount<0 || !Number.isSafeInteger(i.quantity) || i.quantity<1
    || !Number.isSafeInteger(i.amount*i.quantity))) return reject('items_unverified')
  if (order.items.reduce((n,i)=>n+i.amount*i.quantity,0)!==expectedAmount) return reject('wrong_item_amount')
  const approvedAt=Date.parse(charge.paid_at||'')
  if (!Number.isFinite(approvedAt)||approvedAt>retrievedAt) return reject('missing_approval_time')
  return {verified:true,provider:'pagarme',transactionId:order.id,chargeId:charge.id,
    bookingReference:order.code,merchantId:origin.merchantId,
    capturedAmountCents:expectedAmount,currency:'BRL',approvedAt,retrievedAt}
}

// This candidate orchestrator has no network or database dependency. A
// production integration must inject a credential-bound lookup for the
// required provider; absent or failing lookup never changes booking state.
export async function readVerifiedDispatchReceipt({expected, readers, clock=Date.now}={}) {
  if (!expected || !['mercado_pago','pagarme'].includes(expected.provider)) return reject('unsupported_provider')
  const id=exactId(expected.transactionId)
  if (!id || (expected.provider==='mercado_pago' ? !/^\d+$/.test(id) : !/^or_[a-z0-9]+$/i.test(id))) return reject('wrong_transaction')
  const reader=readers?.[expected.provider]
  if (typeof reader!=='function') return reject('lookup_unavailable')
  try {
    const started=clock()
    const evidence=await reader(id)
    const retrievedAt=clock()
    if (!Number.isSafeInteger(started) || !Number.isSafeInteger(retrievedAt)
      || retrievedAt<started || retrievedAt-started>30_000) return reject('lookup_stale')
    const context={expected,retrievedAt,now:retrievedAt}
    return expected.provider==='mercado_pago'
      ? verifyMercadoPagoDispatchReceipt({...context,payment:evidence})
      : verifyPagarmeDispatchReceipt({...context,order:evidence?.order,origin:evidence?.origin})
  } catch { return reject('lookup_unavailable') }
}
