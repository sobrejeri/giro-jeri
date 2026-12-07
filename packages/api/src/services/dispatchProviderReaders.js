import { amountToCents } from './dispatchReceiptProof.js'

// Authenticated GET-only evidence; never takes browser/webhook data or logs raw responses.
const MP = 'https://api.mercadopago.com'
const PG = 'https://api.pagar.me/core/v5'
const ORDER = /^or_[A-Za-z0-9]+$/
const CHARGE = /^ch_[A-Za-z0-9]+$/
const RECIPIENT = /^re_[A-Za-z0-9]+$/
const MAX_SQL_CENTS = 9_999_999_999
const PAGE_SIZE = 100
const MAX_PAGES = 4

const serviceError = () => new Error('dispatch_provider_evidence_unavailable')
function requireEvidence(ok) { if (!ok) throw serviceError() }
function numericId(value) {
  if (typeof value !== 'string' && !(Number.isSafeInteger(value) && value > 0)) return null
  return /^[1-9][0-9]{0,19}$/.test(String(value)) ? String(value) : null
}

async function getJson(fetchFn, url, auth) {
  try {
    const response = await fetchFn(url, { method:'GET', redirect:'error', signal:AbortSignal.timeout(4_000),
      headers:{Authorization:auth,Accept:'application/json', 'Cache-Control':'no-cache'} })
    requireEvidence(response.ok && !response.redirected)
    const body = await response.json()
    requireEvidence(body && typeof body === 'object' && !Array.isArray(body))
    return body
  } catch { throw serviceError() }
}

function noPositiveFee(value) { return value == null || amountToCents(value) === 0 }
function noList(value) { return value == null || (Array.isArray(value) && value.length === 0) }

function soleMpCollector(payment, collector) {
  return numericId(payment.collector_id) === collector && payment.captured === true
    && payment.sponsor_id == null && noPositiveFee(payment.application_fee) && noPositiveFee(payment.marketplace_fee)
    && noList(payment.disbursements) && noList(payment.additional_info?.disbursements)
    && Array.isArray(payment.fee_details)
    && payment.fee_details.every(fee => amountToCents(fee?.amount) !== null
      && ((fee.type === 'mercadopago_fee' && fee.fee_payer === 'collector')
        || (fee.type === 'financing_fee' && fee.fee_payer === 'payer')))
    && (payment.charges_details == null || (Array.isArray(payment.charges_details)
      && payment.charges_details.every(charge => charge?.type === 'fee'
        && charge.accounts?.to === 'mp' && ['collector','payer'].includes(charge.accounts?.from))))
    && Array.isArray(payment.refunds)
}

export function makeDispatchProviderReaders({ mercadoPago, pagarme, fetchFn = fetch } = {}) {
  const readers = {}
  const collector = numericId(mercadoPago?.platformCollectorId)
  const mpKey = mercadoPago?.accessToken
  if (collector && typeof mpKey === 'string' && /^APP_USR-[A-Za-z0-9_-]+$/.test(mpKey)) {
    const auth = 'Bearer ' + mpKey
    readers.mercado_pago = async id => {
      requireEvidence(numericId(id) === id)
      const account = await getJson(fetchFn, MP + '/users/me', auth)
      requireEvidence(numericId(account.id) === collector && account.site_id === 'MLB'
        && account.user_type !== 'test_user' && !(Array.isArray(account.tags) && account.tags.includes('test_user')))
      const payment = await getJson(fetchFn, MP + '/v1/payments/' + id, auth)
      requireEvidence(numericId(payment.id) === id && soleMpCollector(payment, collector))
      return { id, collector_id:numericId(payment.collector_id), live_mode:payment.live_mode,
        currency_id:payment.currency_id, status:payment.status, status_detail:payment.status_detail,
        external_reference:payment.external_reference, transaction_amount:payment.transaction_amount,
        transaction_amount_refunded:payment.transaction_amount_refunded,
        refunds:payment.refunds.map(() => true), date_approved:payment.date_approved }
    }
  }
  const recipient = pagarme?.platformRecipientId
  const pgKey = pagarme?.secretKey
  if (typeof recipient === 'string' && RECIPIENT.test(recipient)
    && typeof pgKey === 'string' && /^sk_(?!test(?:_|$))[A-Za-z0-9_]+$/.test(pgKey)) {
    const auth = 'Basic ' + Buffer.from(pgKey + ':', 'utf8').toString('base64')
    readers.pagarme = async id => {
      requireEvidence(typeof id === 'string' && ORDER.test(id))
      const order = await getJson(fetchFn, PG + '/orders/' + id, auth)
      const charge = Array.isArray(order.charges) && order.charges.length === 1 ? order.charges[0] : null
      requireEvidence(order.id === id && charge && CHARGE.test(charge.id ?? '') && Number.isSafeInteger(charge.paid_amount)
        && charge.paid_amount > 0 && charge.paid_amount <= MAX_SQL_CENTS)
      // Never query with recipient/type/status filters: those would hide a second beneficiary or reversal.
      const merchantId = await completePagarmeBeneficiary({ fetchFn, auth, charge, recipient })
      // The live v5 account omits canceled_amount on some captured charges.
      // Only in that case, require an exact second charge GET and the full
      // charge-scoped payable history; never manufacture a zero refund value.
      const chargeCorroborated = !Object.hasOwn(charge,'canceled_amount')
        && charge.canceled_at == null && await corroboratePagarmeCharge({fetchFn,auth,charge})
      return { origin:{environment:'production', merchantId, beneficiaryVerified:true, reversalClear:true,chargeCorroborated},
        order:{id:order.id, code:order.code, status:order.status, currency:order.currency,
          items:order.items?.map(item => ({amount:item?.amount, quantity:item?.quantity})),
          charges:[{id:charge.id,status:charge.status,currency:charge.currency,payment_method:charge.payment_method,
            amount:charge.amount,paid_amount:charge.paid_amount,paid_at:charge.paid_at,
            canceled_amount:charge.canceled_amount,canceled_at:charge.canceled_at,
            last_transaction:{status:charge.last_transaction?.status,success:charge.last_transaction?.success,
              amount:charge.last_transaction?.amount}}]} }
    }
  }
  return readers
}

async function corroboratePagarmeCharge({fetchFn,auth,charge}) {
  const checked=await getJson(fetchFn,PG+'/charges/'+charge.id,auth)
  requireEvidence(checked.id===charge.id && checked.status===charge.status && checked.status==='paid'
    && checked.currency===charge.currency && checked.currency==='BRL'
    && checked.payment_method===charge.payment_method && checked.payment_method==='credit_card'
    && checked.amount===charge.amount && checked.paid_amount===charge.paid_amount
    && Number.isFinite(Date.parse(checked.paid_at)) && Date.parse(checked.paid_at)===Date.parse(charge.paid_at)
    && checked.last_transaction?.status==='captured' && checked.last_transaction?.success===true
    && checked.last_transaction?.amount===charge.last_transaction?.amount
    && checked.last_transaction?.amount===checked.paid_amount
    && (charge.last_transaction?.id==null || checked.last_transaction?.id===charge.last_transaction.id)
    && (!Object.hasOwn(checked,'canceled_amount') || checked.canceled_amount===0)
    && checked.canceled_at==null)
  return true
}

async function completePagarmeBeneficiary({fetchFn,auth,charge,recipient}) {
  const seenIds = new Set(), seenCursors = new Set()
  let cursor = null, total = 0, merchantId = null
  for (let i = 0; i < MAX_PAGES; i++) {
    const query = new URLSearchParams({charge_id:charge.id,size:String(PAGE_SIZE)})
    if (cursor !== null) query.set('forward_cursor',cursor)
    const page = await getJson(fetchFn, PG + '/payables?' + query, auth)
    requireEvidence(Array.isArray(page.data) && page.data.length <= PAGE_SIZE)
    // Legacy documented page mode: only accept a non-full first page and
    // affirm the explicit next page is empty. If page=2 is ignored, replayed,
    // or unavailable, keep dispatch blocked rather than assume truncation.
    const legacy = !Object.hasOwn(page.paging ?? {},'forward_cursor')
    if (legacy) {
      requireEvidence(i===0 && cursor===null && page.data.length>0 && page.data.length<PAGE_SIZE
        && !page.paging?.next && !page.paging?.next_cursor)
      query.set('page','2')
      const next=await getJson(fetchFn,PG+'/payables?'+query,auth)
      requireEvidence(Array.isArray(next.data) && next.data.length===0
        && !next.paging?.next && !next.paging?.next_cursor && !next.paging?.forward_cursor)
    }
    for (const row of page.data) {
      const payableId = numericId(row?.id)
      requireEvidence(payableId && !seenIds.has(payableId) && row.charge_id === charge.id && row.recipient_id === recipient
        && row.type === 'credit' && ['paid','waiting_funds','prepaid'].includes(row.status)
        && row.payment_method === 'credit_card' && row.originator_model == null
        && Number.isSafeInteger(row.amount) && row.amount > 0 && row.amount <= charge.paid_amount-total)
      seenIds.add(payableId)
      total += row.amount
      merchantId = row.recipient_id
    }
    cursor = legacy ? null : page.paging.forward_cursor
    if (cursor === null) {
      requireEvidence(merchantId && total === charge.paid_amount)
      return merchantId
    }
    requireEvidence(typeof cursor === 'string' && /^[A-Za-z0-9_.+=/-]{1,4096}$/.test(cursor)
      && !seenCursors.has(cursor) && page.data.length > 0)
    seenCursors.add(cursor)
  }
  throw serviceError()
}
