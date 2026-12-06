import assert from 'node:assert/strict'
import test from 'node:test'
import { actors, sites, parkingLifecycleFixture } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

test('cada cliente e parceiro vê apenas a reserva correspondente ao seu escopo', async () => {
  const app=await parkingLifecycleFixture()
  try {
    const request=(path,actor)=>app.request('/api/parking'+path,{actor})
    const start_at=new Date(Date.now()+6*86400000).toISOString()
    const end_at=new Date(Date.parse(start_at)+86400000).toISOString()
    const cases=[
      {buyer:'customer',owner:'ownerA',lot:sites.a,cost:35},
      {buyer:'outsider',owner:'ownerB',lot:sites.b,cost:55},
    ]
    for (const f of cases) {
      const r=await app.request('/api/parking/reservations',{actor:f.buyer,method:'POST',
        body:{lot_id:f.lot.id,vehicle_type:'moto',start_at,end_at}})
      assert.equal(r.status,201)
      f.reservation=await r.json()
      assert.equal(f.reservation.total_amount,f.cost)
    }
    for (const f of cases) {
      const ownList=await request('/reservations',f.buyer)
      assert.equal(ownList.status,200)
      assert.deepEqual((await ownList.json()).data.map(x=>x.id),[f.reservation.id])
      const queue=await request('/partner/reservations',f.owner)
      assert.equal(queue.status,200)
      assert.deepEqual((await queue.json()).data.map(r=>[r.id,r.lot_id]),[[f.reservation.id,f.lot.id]])
      const [other]=cases.filter(x=>x!==f)
      for (const allowed of [f.buyer,f.owner]) {
        const detail=await request('/reservations/'+f.reservation.id,allowed)
        assert.equal(detail.status,200)
        assert.equal((await detail.json()).id,f.reservation.id)
      }
      for (const unrelated of [other.buyer,other.owner]) {
        const blocked=await request('/reservations/'+f.reservation.id,unrelated)
        assert.equal(blocked.status,404)
        assert.deepEqual(await blocked.json(),{error:'Reserva não encontrada.'})
      }
      const blocked=await app.request('/api/parking/reservations/'+f.reservation.id+'/accept',{
        actor:other.owner,method:'POST',body:{}})
      assert.equal(blocked.status,403)

      const own=await app.request('/api/parking/reservations/'+f.reservation.id+'/accept',{
        actor:f.owner,method:'POST',body:{}})
      assert.equal(own.status,200)
      assert.equal(app.reservations.find(row=>row.id===f.reservation.id).user_id,actors[f.buyer].id)
    }
    assert.equal(app.reservations.length,2)
    assert.equal(app.attempts.length,0)
    assert.equal(app.gateway.length+app.pixGateway.length,0)
    assert.deepEqual(app.rejectedNetwork,[])
  } finally { await app.close() }
})
