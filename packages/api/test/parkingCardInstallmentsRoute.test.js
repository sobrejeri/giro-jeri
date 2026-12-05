import assert from 'node:assert/strict'
import test from 'node:test'
import { parkingLifecycleFixture, sites } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

test('cartão à vista e parcelado mantêm preço do pátio e split correto', async () => {
  const rig = await parkingLifecycleFixture({ split: true })
  try {
    const start = Date.now() + 5 * 86400000
    for (const [site, owner, recipient, installments, base, cents, partnerCents] of [
      [sites.a, 'ownerA', 're_fixture_a', 1, 35, 3500, 2975],
      [sites.b, 'ownerB', 're_fixture_b', 2, 55, 5668, 4675],
    ]) {
      const created = await rig.request('/api/parking/reservations', { actor: 'customer', method: 'POST', body: {
        lot_id: site.id, vehicle_type: 'moto',
        start_at: new Date(start).toISOString(), end_at: new Date(start + 86400000).toISOString(),
      } })
      assert.equal(created.status, 201)
      const { id, code, total_amount } = await created.json()
      assert.equal(total_amount, base)
      const route = '/api/parking/reservations/' + id
      const sent = () => rig.gateway.filter(order => order.code === code)
      const pay = (quantity, actor = 'customer') => rig.request(route + '/pay', { actor, method: 'POST', body: {
        card_token: 'tok_fixture_never_sent', parcelas: quantity, idempotency_key: 'card-test-' + id,
        amount: 0.01,
      } })
      assert.equal((await pay(installments)).status, 409)
      assert.equal((await rig.request(route + '/accept', { actor: owner, method: 'POST', body: {} })).status, 200)
      assert.equal((await pay(installments, owner)).status, 404)
      assert.equal((await pay(13)).status, 400)
      assert.equal(sent().length, 0)
      const paid = await pay(installments)
      assert.equal(paid.status, 200)
      assert.equal((await paid.json()).confirmed, true)
      assert.equal(sent().length, 1)
      const [order] = sent()
      assert.equal(order.installments, installments)
      assert.equal(order.amount, cents)
      assert.deepEqual(order.split.map(x => [x.recipient_id, x.type, x.amount]),
        [['re_fixture_platform', 'flat', cents - partnerCents], [recipient, 'flat', partnerCents]])
      assert.equal(order.split.reduce((total, row) => total + row.amount, 0), cents)
      assert.deepEqual(order.split[0].options, { liable: true, charge_processing_fee: true, charge_remainder_fee: true })
      assert.deepEqual(order.split[1].options, { liable: false, charge_processing_fee: false, charge_remainder_fee: false })
      const receipt = rig.attempts.find(attempt => attempt.reservation_id === id)
      assert.equal(receipt.amount, cents / 100)
      assert.equal(receipt.status, 'approved')
      assert.deepEqual(await (await pay(installments)).json(), { ok: true, already: true })
      assert.equal(sent().length, 1)
    }
    assert.equal(rig.pixGateway.length, 0)
    assert.deepEqual(rig.rejectedNetwork, [])
  } finally { await rig.close() }
})
