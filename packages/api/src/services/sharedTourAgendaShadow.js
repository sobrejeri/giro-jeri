import { canMarkSharedTourAgendaOnly, evaluateSharedTourAgendaOperator, readSharedTourAgendaCatalog } from './sharedTourAgenda.js'

const MAX_WINDOW_MS = 30 * 60 * 1000
const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/

function epoch(value) {
  if (typeof value !== 'string' || !utcTimestamp.test(value)) return NaN
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return NaN
  const normalized = value.length === 20 ? value.replace(/Z$/, '.000Z') : value
  return new Date(time).toISOString() === normalized ? time : NaN
}

const result = (state) => ({ state, writeAllowed:false, outboundAllowed:false })

function guard(control, operator, now) {
  if (!control || control.mode !== 'shadow' || control.paused !== false) return result('paused')
  const opened = epoch(control.opensAt)
  const expires = epoch(control.expiresAt)
  if (!Number.isSafeInteger(now) || !Number.isFinite(opened) || !Number.isFinite(expires)
    || expires <= opened || expires - opened > MAX_WINDOW_MS
    || now < opened || now >= expires) return result('outside_window')
  if (typeof control.operatorId !== 'string' || !control.operatorId || operator?.id !== control.operatorId) {
    return result('outside_operator_scope')
  }
  return null
}

// Advisory only: never used to submit requests, accept bookings or issue
// notifications. Read a fresh control value for each observation.
export function planSharedTourAgendaShadow({ control, candidate, operator, now = Date.now() } = {}) {
  const blocked = guard(control, operator, now)
  if (blocked) return blocked
  if (!canMarkSharedTourAgendaOnly({ ...candidate, enabled:true, scope:control.departure })) return result('out_of_scope')
  const status = evaluateSharedTourAgendaOperator({
    ...candidate.booking, shared_tour_agenda_only:true,
  }, operator)
  return result(status === 'eligible' ? 'review_with_operator' : 'not_eligible')
}

// Input booking/operator context comes from the observer, not an HTTP body.
// Regardless of scope, the observer has no ability to send or persist.
export async function observeSharedTourAgendaShadow({ db, control, booking, operator, now = Date.now() } = {}) {
  const blocked = guard(control, operator, now)
  if (blocked) return blocked
  const catalog = await readSharedTourAgendaCatalog(db, control.departure)
  if (!catalog) return result('catalog_unverified')
  return planSharedTourAgendaShadow({ control, candidate:{booking,catalog}, operator, now })
}
