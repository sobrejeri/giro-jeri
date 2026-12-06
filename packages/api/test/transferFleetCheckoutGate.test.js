import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkTransferFleetCheckout } from '../src/services/transferFleetCheckoutGate.js'

const transfer = { id: 'transfer-a', service_type: 'transfer' }
const tour = { id: 'tour-a', service_type: 'tour' }
const mock = (result) => {
  const calls = []
  return { calls, rpc: async (...args) => { calls.push(args); return result } }
}

test('legacy tours and unmanaged transfers continue unchanged', async () => {
  const db = mock({ data: { state: 'unmanaged' } })
  assert.equal(await checkTransferFleetCheckout(db, [tour, transfer], 'owner-session'), null)
  assert.deepEqual(db.calls, [['read_transfer_fleet_checkout_gate', {
    p_booking_id: transfer.id, p_buyer_id: 'owner-session',
  }]])
})

test('managed or expired transfer blocks individual and mixed checkout before payment', async () => {
  for (const [state, code] of [
    ['hold_active', 'TRANSFER_FLEET_PAYMENT_UNAVAILABLE'],
    ['manual_review', 'TRANSFER_FLEET_PAYMENT_UNAVAILABLE'],
    ['hold_expired', 'TRANSFER_FLEET_HOLD_EXPIRED'],
  ]) {
    for (const records of [[transfer], [tour, transfer]]) {
      const db = mock({ data: { state, hold_expires_at: '2099-01-05T20:00:00Z' } })
      const response = await checkTransferFleetCheckout(db, records, 'owner-session')
      assert.equal(response.status, 409)
      assert.equal(response.body.code, code)
      assert.equal(db.calls.length, 1)
    }
  }
})

test('failed checks never let a transfer reach the payment gateway', async () => {
  for (const db of [
    mock({ error: { message: 'private diagnostics' } }),
    mock({ data: { state: 'unknown' } }),
    { rpc: async () => { throw new Error('private diagnostics') } },
  ]) {
    const response = await checkTransferFleetCheckout(db, [transfer], 'owner-session')
    assert.equal(response.status, 503)
    assert.doesNotMatch(JSON.stringify(response), /private diagnostics/)
  }
  assert.equal((await checkTransferFleetCheckout(mock({ data: { state: 'not_found' } }), [transfer], 'non-owner')).status, 404)
})
