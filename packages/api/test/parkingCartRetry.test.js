import assert from 'node:assert/strict'
import test from 'node:test'
import { actors, sites, parkingLifecycleFixture } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

test('estacionamento devolve a reserva existente no reenvio e protege o escopo do comprador', async () => {
  const fixture = await parkingLifecycleFixture()
  try {
    const start = new Date(Date.now() + 5 * 86400000).toISOString()
    const end = new Date(Date.parse(start) + 86400000).toISOString()
    const base = { lot_id: sites.a.id, vehicle_type: 'moto', plate:'TST0A00', start_at: start, end_at: end }
    const key = '189c4044-6783-48d9-847d-b78bb4f50575'
    const send = (body, actor = 'customer') => fixture.request('/api/parking/reservations', { actor, method:'POST', body })
    const firstBody = { ...base, request_key: key + ':1' }
    const first = await send(firstBody)
    assert.equal(first.status, 201)
    const result = await first.json()
    const replay = await send(firstBody)
    assert.equal(replay.status, 200)
    assert.equal((await replay.json()).id, result.id)
    assert.equal((await send({...firstBody, lot_id:sites.b.id})).status, 409)
    assert.equal((await send({...firstBody, plate:'TST0B00'})).status, 409)
    assert.equal(fixture.reservations.length, 1)

    const secondVehicle = {...base, request_key:key + ':2', plate:'TST0B00'}
    const race = await Promise.all([send(secondVehicle), send(secondVehicle)])
    assert.deepEqual(race.map(r=>r.status).sort(), [200,201])
    assert.equal((await race[0].json()).id, (await race[1].json()).id)
    assert.equal(fixture.reservations.length, 2)
    assert.equal((await send(firstBody, 'outsider')).status, 201)
    assert.equal(fixture.reservations.at(-1).user_id, actors.outsider.id)
    assert.equal((await send(base)).status, 201, 'old clients still work without a key')
    assert.equal(fixture.gateway.length, 0)
    assert.deepEqual(fixture.rejectedNetwork, [])
  } finally { await fixture.close() }
})
