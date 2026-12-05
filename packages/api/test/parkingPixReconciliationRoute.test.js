import assert from 'node:assert/strict'
import test from 'node:test'
import { parkingLifecycleFixture, sites } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

test('Pix fictício de R$ 1 só confirma a reserva com cobrança correspondente', async () => {
  let providerReply
  let reads = 0
  const rig = await parkingLifecycleFixture({ testRate: 1, pixStatus: () => {
    reads++
    return providerReply
  } })
  try {
    const start = Date.now() + 5 * 86400000
    const created = await rig.request('/api/parking/reservations', {
      actor: 'customer', method: 'POST', body: {
        lot_id: sites.a.id, vehicle_type: 'moto', start_at: new Date(start).toISOString(),
        end_at: new Date(start + 86400000).toISOString(),
      },
    })
    assert.equal(created.status, 201)
    const { id } = await created.json()
    const route = '/api/parking/reservations/' + id
    assert.equal((await rig.request(route + '/accept', { actor: 'ownerA', method: 'POST', body: {} })).status, 200)
    const checkout = await rig.request(route + '/pay-pix', { actor: 'customer', method: 'POST', body: {} })
    assert.equal(checkout.status, 200)
    assert.equal((await checkout.json()).pix_code, 'pix-fixture')
    assert.equal(rig.pixGateway[0].transaction_amount, 1)
    const official = { id: 1234, currency_id: 'BRL', external_reference: 'parking:' + id, transaction_amount: 1 }
    const poll = actor => rig.request(route + '/pix-status', { actor })
    const status = async () => {
      const response = await poll('customer')
      assert.equal(response.status, 200)
      return response.json()
    }
    const row = rig.reservations.find(r => r.id === id)
    providerReply = { ...official, status: 'pending' }
    assert.equal((await poll('ownerB')).status, 404)
    assert.equal(reads, 0)
    assert.deepEqual(await status(), { paid: false, status: 'pending' })

    for (const mismatch of [{ transaction_amount: 2 }, { currency_id: 'USD' },
      { external_reference: 'parking:another-fixture' }, { id: 5678 }]) {
      providerReply = { ...official, status: 'approved', ...mismatch }
      assert.equal((await status()).paid, false)
      assert.equal(row.status, 'accepted_awaiting_payment')
      assert.equal(rig.attempts[0].status, 'pending')
      assert.equal(row.entry_code ?? null, null)
    }

    providerReply = { ...official, status: 'approved' }
    assert.deepEqual(await status(), { paid: true })
    assert.equal(row.status, 'confirmed')
    assert.equal(row.payment_status, 'paid')
    assert.equal(rig.attempts[0].status, 'approved')
    const code = row.entry_code
    assert.ok(code)
    assert.equal(reads, 6)
    assert.deepEqual(await status(), { paid: true })
    assert.equal(reads, 6)
    assert.equal(row.entry_code, code)
    assert.equal(rig.pixGateway.length, 1)
    assert.equal(rig.attempts.length, 1)
    assert.deepEqual(rig.rejectedNetwork, [])
  } finally { await rig.close() }
})
