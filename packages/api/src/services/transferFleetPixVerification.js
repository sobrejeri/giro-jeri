// Sandbox-only reader. The attempt must come from the server's trusted
// issuance record, not a redirect, browser body, or webhook. It performs no
// writes, never creates a charge, and is not registered as an HTTP route.
const base = 'https://api.mercadopago.com/v1/payments/'
const review = (reason) => ({ state: 'manual_review', reason })
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const id = value => {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null
  const s = String(value)
  return /^[1-9][0-9]{0,19}$/.test(s) ? s : null
}
const time = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ? Date.parse(value) : NaN
const cents = value => {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(value))
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null
}

export const transferFleetPixReference = bookingId =>
  typeof bookingId === 'string' && uuid.test(bookingId) ? 'turiva-transfer-hold-test-v1:' + bookingId : null

export const privateTransferPixReference = bookingId =>
  typeof bookingId === 'string' && uuid.test(bookingId) ? 'turiva-transfer-private-r1:' + bookingId : null

function context(attempt, privatePilot = false) {
  const reference = (privatePilot ? privateTransferPixReference : transferFleetPixReference)(attempt?.bookingId)
  const paymentId = id(attempt?.paymentId)
  const collector = id(attempt?.collectorId)
  const started = time(attempt?.plannedAt)
  const expiry = time(attempt?.pixExpiresAt)
  const hold = time(attempt?.holdUntil)
  if (!reference || !paymentId || !collector || attempt.provider !== 'mercadopago' || attempt.currency !== 'BRL'
    || !Number.isSafeInteger(attempt.amountCents) || attempt.amountCents<=0
    || expiry-started!==31*60_000 || hold-expiry!==5*60_000) return null
  return { reference, paymentId, collector, started, expiry, hold }
}

function assess({ attempt, official, observedAt }, privatePilot) {
  const c = context(attempt, privatePilot)
  if (privatePilot && attempt?.amountCents!==100) return review('invalid_attempt')
  if (!c || !Number.isFinite(observedAt) || observedAt<c.started) return review('invalid_attempt')
  if (id(official?.id)!==c.paymentId || id(official?.collector_id)!==c.collector
      || official?.external_reference!==c.reference || official?.live_mode!==privatePilot
      || official?.payment_method_id!=='pix' || official?.currency_id!=='BRL'
      || cents(official?.transaction_amount)!==attempt.amountCents) return review('receipt_mismatch')
  const issued = time(official.date_created)
  const expiry = time(official.date_of_expiration)
  // Payments can report creation rounded down to the second, while the DB
  // stores the claim at finer precision. This tolerance applies only to
  // live private pilot creation; the provider's expiry still cannot exceed
  // the planned deadline or change the binding/account/amount checks.
  const earliestCreation = c.started - (privatePilot ? 999 : 0)
  if (!Number.isFinite(issued) || !Number.isFinite(expiry) || issued<earliestCreation || issued>observedAt
      || expiry-issued<30*60_000 || expiry>c.expiry) return review('expiry_mismatch')
  if (cents(official.transaction_amount_refunded)!==0
      || !Array.isArray(official.refunds) || official.refunds.length>0) return review('refund_or_missing_evidence')
  const updated = time(official.date_last_updated)
  if (!Number.isFinite(updated) || updated<issued || updated>observedAt) return review('invalid_update_time')

  if (official.status==='approved' && official.status_detail==='accredited') {
    const paidAt = time(official.date_approved)
    if (!Number.isFinite(paidAt) || paidAt<issued || paidAt>updated) return review('invalid_approval_time')
    if (paidAt>expiry || observedAt>=c.hold) return review('payment_requires_operator')
    return { state: 'verified_paid', paidAt: new Date(paidAt).toISOString() }
  }
  if (official.date_approved!==null) return review('ambiguous_payment_history')
  if (official.status==='cancelled' && official.status_detail==='expired' && updated>=expiry) {
    return { state: 'verified_unpaid' }
  }
  if (official.status==='pending' || official.status==='in_process') {
    // Time alone doesn't prove the customer never paid. Whether a pending
    // result arrived before or after expiry, do not infer a free slot.
    return { state: 'unresolved' }
  }
  return review('unverified_terminal_status')
}

export const assessTransferFleetPix = input => assess(input, false)
export const assessPrivateTransferPixPilot = input => assess(input, true)

export async function verifyTransferFleetPixSandbox({ enabled, attempt, token, fetchFn = fetch, clock = Date.now }) {
  if (enabled!==true || typeof token!=='string' || !/^TEST-[A-Za-z0-9_-]+$/.test(token)) return { state: 'disabled' }
  const c = context(attempt)
  if (!c) return review('invalid_attempt')
  try {
    const response = await fetchFn(base+c.paymentId, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: { Authorization: 'Bearer '+token, Accept: 'application/json' },
    })
    if (!response.ok) return review('provider_unavailable')
    return assessTransferFleetPix({ attempt, official: await response.json(), observedAt: clock() })
  } catch {
    return review('provider_unavailable')
  }
}

// Internal sandbox worker entry point. The only input is the booking to
// reconcile; the trusted identity and deadlines come from the DB.
export async function reconcileTransferFleetPixAgendaSandbox({ enabled, db, bookingId, token, fetchFn, clock }) {
  if (enabled!==true || typeof token!=='string' || !/^TEST-[A-Za-z0-9_-]+$/.test(token)) return { state: 'disabled' }
  if (!transferFleetPixReference(bookingId)) return review('invalid_attempt')
  try {
    const loaded = await db.rpc('read_transfer_pix_agenda_attempt', {p_booking:bookingId})
    if (loaded.error || loaded.data?.bookingId!==bookingId) return review('attempt_unavailable')
    const result = await verifyTransferFleetPixSandbox({enabled,attempt:loaded.data,token,fetchFn,clock})
    if (result.state==='disabled') return result
    const saved = await db.rpc('settle_transfer_pix_agenda', {
      p_booking:bookingId, p_payment_id:String(loaded.data.paymentId),
      p_outcome:result.state, p_paid_at:result.paidAt || null,
    })
    if (saved.error || !['verified_paid','verified_unpaid','already_recorded','unresolved','manual_review'].includes(saved.data)) {
      return review('agenda_unavailable')
    }
    return {state:saved.data}
  } catch {
    return review('agenda_unavailable')
  }
}
