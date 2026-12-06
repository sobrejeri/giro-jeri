// Read-only reconciliation for a future R$ 1,00 private card pilot.
// Never call from the commercial webhook; this is evidence, not confirmation.
const BASE = 'https://api.pagar.me/core/v5'
const CENTS = 100
const ORDER = /^or_[A-Za-z0-9]{6,64}$/
const CHARGE = /^ch_[A-Za-z0-9]{6,64}$/
const RECIPIENT = /^re_[A-Za-z0-9]{6,64}$/
const REFERENCE = /^TURIVA-CARD-PILOT-[A-Z0-9]{12,36}$/
const unavailable = { state: 'provider_unavailable' }
const mismatch = { state: 'manual_review' }

/**
 * This checks only provider evidence. The caller must also verify that the exact
 * order was recorded by the private checkout and is isolated from cash/dispatch.
 */
export async function readPrivateParkingCardProof(
  { apiKey, orderId, expectedCode, expectedRecipient, authorizedAfter },
  request = fetch,
) {
  const earliest = Date.parse(authorizedAfter)
  if (!/^sk_[A-Za-z0-9_-]{10,150}$/.test(apiKey ?? '') || apiKey.startsWith('sk_test')
    || !ORDER.test(orderId ?? '') || !RECIPIENT.test(expectedRecipient ?? '')
    || !REFERENCE.test(expectedCode ?? '') || !Number.isFinite(earliest)) return { state: 'not_configured' }

  async function get(path) {
    const result = await request(BASE + path, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Basic ' + Buffer.from(apiKey + ':').toString('base64'), Accept: 'application/json' },
    })
    if (!result.ok) throw Error('provider_unavailable')
    return result.json()
  }

  try {
    const order = await get('/orders/' + orderId)
    const created = Date.parse(order?.created_at)
    const charge = order?.charges?.[0]
    if (order?.id !== orderId || order?.code !== expectedCode || order?.currency !== 'BRL'
      || order?.amount !== CENTS || !Number.isFinite(created)
      || created < Math.floor(earliest / 1000) * 1000 || created > Date.now() + 60000
      || !Array.isArray(order?.charges) || order.charges.length !== 1
      || !CHARGE.test(charge?.id ?? '') || charge?.payment_method !== 'credit_card'
      || charge?.amount !== CENTS || charge?.currency !== 'BRL'
    ) return mismatch

    if (order.status === 'pending' && charge.status === 'pending') return { state: 'awaiting_payment' }
    if (order.status !== 'paid' || charge.status !== 'paid'
      || charge.paid_amount !== CENTS || charge.last_transaction?.installments !== 1) return mismatch

    // Do not filter by recipient: that would hide a bad split to a second owner.
    const page = await get('/payables?' + new URLSearchParams({ charge_id: charge.id, size: '100' }))
    if (!Array.isArray(page?.data)) return unavailable
    if (!page.data.length) return { state: 'awaiting_receivable' }
    // A 1x unsplit R$ 1 order has just one positive receivable. Reversals, extra
    // lines, missing ownership or pagination stop automatic verification.
    if (page.data.length !== 1 || page.paging?.next || page.paging?.next_cursor || page.paging?.forward_cursor) return mismatch
    const credit = page.data[0]
    if (credit?.charge_id !== charge.id || credit?.recipient_id !== expectedRecipient
      || credit?.type !== 'credit' || credit?.amount !== CENTS
      || !['waiting_funds','prepaid','paid'].includes(credit.status)) return mismatch
    return { state: 'verified', grossCents: CENTS, installments: 1, receivableStatus: credit.status }
  } catch {
    // No raw provider payload, token, debtor's personal details, or errors in logs.
    return unavailable
  }
}
