import test from 'node:test'
import assert from 'node:assert/strict'
import { decideOperatorAutonomy } from '../src/services/operatorAutonomyPolicy.js'

const id = n => '40000000-0000-4000-8000-'+String(n).padStart(12,'0')
const nowMs = 1_800_000_000_000
const standard = () => ({
  action: 'suggest_shared_agenda', bookingId: id(5), nowMs,
  control: { enabled: true, paused: false, mode: 'shadow' },
  actor: { id: id(1), kind: 'operator_automation', active: true, tenantId: id(2), operatorId: id(3) },
  grant: { actorId: id(1), tenantId: id(2), operatorId: id(3), revoked: false,
    startsAtMs: nowMs - 30_000, expiresAtMs: nowMs + 30_000, regionIds: [id(4)],
    actions: ['suggest_shared_agenda', 'prepare_quote', 'review_booking', 'review_followup', 'accept_booking',
      'charge', 'refund', 'dispatch', 'send_message', 'send_quote', 'cancel_booking', 'reschedule_booking', 'reassign_operator'] },
  facts: { verifiedAtMs: nowMs, stateUnambiguous: true, hasConflict: false, hasPaymentDiscrepancy: false,
    catalogVerified: true, scheduleVerified: true, priceVerified: true,
    booking: { id: id(5), tenantId: id(2), regionId: id(4), operatorId: null, routedOperatorId: id(3),
      serviceType: 'tour', bookingMode: 'shared', agendaOnly: true, orderGroupId: null, modal: 'terrestre',
      status: 'awaiting_acceptance', peopleCount: 201 } }
})
const run = mutate => {
  const input = standard()
  mutate?.(input)
  const r = decideOperatorAutonomy(input)
  assert.deepEqual(Object.keys(r), ['decision','reason','effect'])
  assert.equal(r.effect, 'none')
  return r
}

test('default off; only an explicit unpaused shadow state can evaluate', () => {
  assert.equal(decideOperatorAutonomy().decision, 'deny')
  for (const control of [{}, null, { enabled: true, paused: true, mode: 'shadow' },
    { enabled: true, mode: 'shadow' }, { enabled: true, paused: false, mode: 'live' }]) {
    assert.equal(run(s => { s.control = control }).reason, 'autonomy_paused')
  }
})

test('actor, approval scope, region, booking ownership and fact age fail closed', () => {
  for (const mutate of [
    s => { s.actor.active = false },
    s => { s.actor.kind = 'customer' },
    s => { s.grant.actorId = id(9) },
    s => { s.grant = null },
    s => { s.grant.revoked = true },
    s => { s.grant.expiresAtMs = s.nowMs },
    s => { s.grant.startsAtMs = s.nowMs + 1 },
    s => { s.grant.actions = [] },
    s => { s.bookingId = id(9) },
    s => { s.facts.booking.tenantId = id(9) },
    s => { s.facts.booking.regionId = id(9) },
    s => { s.facts.booking.operatorId = id(9) },
    s => { s.facts.booking.routedOperatorId = id(9) },
    s => { s.facts.verifiedAtMs = nowMs - 120_001 },
    s => { s.facts.verifiedAtMs = nowMs + 1 },
    s => { s.action = 'unknown_action' },
  ]) assert.equal(run(mutate).decision, 'deny')
})

test('a shared road request is a planning decision without a vehicle or fixed capacity', () => {
  for (const peopleCount of [1, 201, 100_000]) {
    const r = run(s => { s.facts.booking.peopleCount = peopleCount })
    assert.equal(r.decision, 'shadow_eligible')
  }
})

test('legacy and ambiguous requests do not bypass verification', () => {
  for (const change of [{ agendaOnly: false }, { serviceType: 'transfer' }, { bookingMode: 'private' },
    { orderGroupId: id(9) }, { modal: 'aereo' }, { status: 'paid' }, { peopleCount: 0 }]) {
    assert.equal(run(s => Object.assign(s.facts.booking, change)).reason, 'shared_agenda_not_verified')
  }
  assert.equal(run(s => { s.facts.scheduleVerified = undefined }).decision, 'escalate')
  assert.equal(run(s => { s.facts.hasPaymentDiscrepancy = true }).decision, 'escalate')
  assert.equal(run(s => { s.facts.hasConflict = true }).decision, 'escalate')
  assert.equal(run(s => { s.facts.stateUnambiguous = undefined }).decision, 'escalate')
})

test('draft quotes need verified pricing, and no customer communication is authorized', () => {
  assert.equal(run(s => { s.action = 'prepare_quote' }).decision, 'shadow_eligible')
  assert.equal(run(s => { s.action = 'prepare_quote'; s.facts.priceVerified = false }).reason, 'quote_not_verified')
  assert.equal(run(s => { s.action = 'review_followup' }).decision, 'shadow_eligible')
  for (const action of ['send_quote', 'send_message', 'charge', 'refund', 'accept_booking',
    'cancel_booking', 'reschedule_booking', 'reassign_operator']) {
    assert.equal(run(s => { s.action = action }).reason, 'human_approval_required')
  }
})

test('shared physical dispatch is forbidden, other dispatch still needs human approval', () => {
  assert.equal(run(s => { s.action = 'dispatch' }).reason, 'shared_logistics_off_platform')
  assert.equal(run(s => { s.action = 'dispatch'; s.facts.booking.bookingMode = 'private' }).reason,
    'human_approval_required')
})
