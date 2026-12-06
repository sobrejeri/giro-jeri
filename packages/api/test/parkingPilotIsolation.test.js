import test from 'node:test'
import assert from 'node:assert/strict'
import { actors, sites, parkingLifecycleFixture } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'
import { PARKING_PILOT_FIELD, PARKING_PILOT_MARKER } from '../src/services/parking/pilotIsolation.js'

test('private pilot stays out of notifications and commercial accounting and cannot open a payment', async () => {
  const f = await parkingLifecycleFixture({ testRate: 1, testVehicle: 'carro', split: true, pilotReceiver: true })
  try {
    const create = async (actor, start) => {
      const r = await f.request('/api/parking/reservations', { actor, method: 'POST', body: {
        lot_id: sites.a.id, vehicle_type: 'carro', start_at: new Date(start).toISOString(),
        end_at: new Date(start + 24 * 3_600_000).toISOString(),
        policy_snapshot: { [PARKING_PILOT_FIELD]: PARKING_PILOT_MARKER },
      } })
      assert.equal(r.status, 201)
      const { id } = await r.json()
      const result = f.reservations.find(x => x.id === id)
      assert.equal(result.policy_snapshot[PARKING_PILOT_FIELD], undefined, 'client cannot impersonate the pilot')
      return result
    }
    const commercial = await create('outsider', Date.now() + 72 * 3_600_000)
    const pilot = await create('customer', Date.now() + 3_600_000)
    // Simulate a server-marked row, without any live fixture or gateway access.
    pilot.policy_snapshot[PARKING_PILOT_FIELD] = PARKING_PILOT_MARKER
    const accept = (id) => f.request('/api/parking/reservations/' + id + '/accept', { actor: 'ownerA', method: 'POST', body: {} })
    assert.equal((await accept(commercial.id)).status, 200)
    assert.equal((await accept(pilot.id)).status, 404)
    assert.equal((await f.request('/api/parking/reservations/' + pilot.id + '/reject', {
      actor: 'ownerA', method: 'POST', body: {},
    })).status, 404)
    assert.equal((await f.request('/api/parking/reservations/' + pilot.id + '/cancel', {
      actor: 'customer', method: 'POST', body: {},
    })).status, 409)
    // The one scheduled test reservation is prepared outside public transitions.
    pilot.status = 'accepted_awaiting_payment'
    assert.ok(f.notices.some(n => n.user_id === actors.outsider.id && n.template_key === 'parking_accepted'))
    assert.ok(!f.notices.some(n => n.user_id === actors.customer.id && n.template_key === 'parking_accepted'))

    assert.equal((await f.pay(pilot.id)).status, 409)
    assert.equal((await f.request('/api/parking/reservations/' + pilot.id + '/pay-pix', {
      actor: 'customer', method: 'POST', body: {}
    })).status, 409)
    assert.equal(f.attempts.length, 0)
    assert.deepEqual(f.gateway, [])
    assert.deepEqual(f.pixGateway, [])

    // Simulated historical receipt remains available for reconciliation, but
    // cannot appear as commercial revenue or a parking transfer to release.
    for (const r of [commercial, pilot]) Object.assign(r, { payment_status: 'paid', status: 'completed' })
    for (const r of [commercial, pilot]) f.attempts.push({
      id: r.id, reservation_id: r.id, gateway: 'mercadopago', amount: 1, status: 'approved',
    })
    const list = await f.request('/api/parking/partner/financial', { actor: 'ownerA' })
    assert.equal(list.status, 200)
    const finance = await list.json()
    assert.equal(finance.resumo.bruto, 1)
    assert.deepEqual(finance.itens.map(i => i.id), [commercial.id])
    const adminFinance = await f.request('/api/parking/admin/financial', { actor: 'staff' })
    assert.equal(adminFinance.status, 200)
    assert.deepEqual((await adminFinance.json()).parceiros.map(x => [x.qtd,x.bruto]), [[1,1]])
    const adminList = await f.request('/api/parking/admin/reservations', { actor: 'staff' })
    assert.equal(adminList.status, 200)
    assert.deepEqual((await adminList.json()).data.map(x => x.id), [commercial.id])
    assert.equal(f.attempts.length, 2)
    pilot.status = 'confirmed'
    const listPartner = await f.request('/api/parking/partner/reservations', { actor: 'ownerA' })
    assert.deepEqual((await listPartner.json()).data.map(row => row.id), [commercial.id])
    assert.equal((await f.request('/api/parking/partner/reservations/' + pilot.id + '/entry', {
      actor: 'ownerA', method: 'POST', body: {},
    })).status, 409)
    assert.equal(pilot.entry_code, undefined)
    assert.deepEqual(f.stays, [])
    const refund = await f.request('/api/parking/reservations/' + pilot.id + '/refund-preview', { actor: 'customer' })
    assert.deepEqual(await refund.json(), { pago: true, elegivel: false, valor: 0, manual_review: true })
    assert.equal((await f.request('/api/parking/reservations/' + pilot.id + '/cancel', {
      actor: 'customer', method: 'POST', body: {}
    })).status, 409)
    const { parkingFinanceiro, parkingFinanceiroPorGateway } = await import('../src/services/parking/financial.js')
    assert.equal((await parkingFinanceiro()).brutoC, 100)
    assert.equal((await parkingFinanceiroPorGateway()).mercadopago.brutoC, 100)
    assert.deepEqual(f.rejectedNetwork, [])
  } finally { await f.close() }
})
