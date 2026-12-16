import test from 'node:test'
import assert from 'node:assert/strict'
import { operatorQuoteRows, transferLegLabel } from '../../operador/src/lib/operatorQuoteGroups.mjs'

const transfer = (id, group_id, group_leg, status = 'pending_quote') => ({
  id, group_id, group_leg, status, _kind: 'transfer',
})

test('groups only matching transfer IDs and preserves independent quote order, price and status', () => {
  const volta = { ...transfer('q2', 'g1', 'volta', 'quoted'), quoted_price: 123 }
  const ida = transfer('q1', 'g1', 'ida')
  const other = transfer('q3', 'g2', 'volta')
  const sameClient = { ...transfer('q4'), client_name: 'Mesmo cliente' }
  const tour = { ...transfer('q5', 'g1', 'ida'), _kind: 'tour' }
  const rows = operatorQuoteRows([volta, sameClient, other, ida, tour, volta])
  assert.deepEqual(rows.map(({ quotes }) => quotes.map(({ id }) => id)), [['q1', 'q2'], ['q4'], ['q3'], ['q5']])
  assert.deepEqual(rows[0].quotes, [ida, volta])
  assert.equal(rows[0].quotes[1].quoted_price, 123)
  assert.equal(rows[0].quotes[0].status, 'pending_quote')
  assert.equal(rows[0].quotes[1].status, 'quoted')
  assert.equal(transferLegLabel(ida), 'Ida')
  assert.equal(transferLegLabel(volta), 'Volta')
})

test('legacy notes, incomplete metadata, and unavailable counterpart do not create another quote', () => {
  const legacy = { ...transfer('q1'), special_notes: 'Volta nas observações' }
  const badLeg = transfer('q2', 'g1', 'return')
  const partial = transfer('q3', 'g1', 'volta')
  const rows = operatorQuoteRows([legacy, badLeg, partial])
  assert.deepEqual(rows.map(({ groupId }) => groupId), [undefined, undefined, 'g1'])
  assert.deepEqual(rows.map(({ quotes }) => quotes.length), [1, 1, 1])
  assert.equal(rows[0].quotes[0].special_notes, 'Volta nas observações')
  assert.equal(transferLegLabel(legacy), null)
  assert.equal(transferLegLabel(badLeg), null)
})
