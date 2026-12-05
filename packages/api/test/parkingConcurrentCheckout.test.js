import assert from 'node:assert/strict'
import test from 'node:test'
import { parkingLifecycleFixture, sites } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

const deferred=()=>{ let resolve; const promise=new Promise(done=>{resolve=done}); return {promise,resolve} }
test('uma única cobrança inicial mesmo com cartões concorrentes e troca para Pix',async()=>{
  const firstAtGateway=deferred()
  const release=deferred()
  const rig=await parkingLifecycleFixture({gatewayBeforeReply:async ({gateway,count})=>{
    if (gateway==='pagarme' && count===1) {
      firstAtGateway.resolve()
      await release.promise
    }
    if (gateway==='pagarme' && count===2) throw new TypeError('Simulated lost gateway response')
  }})
  let first
  try {
    const open=async days=>{
      const start_at=new Date(Date.now()+days*86400000).toISOString()
      const end_at=new Date(Date.parse(start_at)+86400000).toISOString()
      const response=await rig.request('/api/parking/reservations',{actor:'customer',method:'POST',
        body:{lot_id:sites.a.id,vehicle_type:'moto',start_at,end_at}})
      assert.equal(response.status,201)
      const {id}=await response.json()
      assert.equal((await rig.request('/api/parking/reservations/'+id+'/accept',{actor:'ownerA',method:'POST',body:{}})).status,200)
      return id
    }
    const pix=id=>rig.request('/api/parking/reservations/'+id+'/pay-pix',{actor:'customer',method:'POST',body:{}})
    const card=(id,key)=>rig.request('/api/parking/reservations/'+id+'/pay',{actor:'customer',method:'POST',
      body:{card_token:'tok_fixture_never_sent',parcelas:1,idempotency_key:key}})
    const id=await open(5)
    first=card(id,'card-key-first')
    await Promise.race([firstAtGateway.promise,first.then(r=>assert.fail('A primeira chamada encerrou com '+r.status))])
    for (const response of await Promise.all([card(id,'card-key-second'),pix(id)])) {
      assert.equal(response.status,409)
      assert.equal((await response.json()).checkout_in_progress,true)
    }
    assert.equal(rig.gateway.length,1)
    assert.equal(rig.pixGateway.length,0)
    release.resolve()
    assert.equal((await first).status,200)

    const pixId=await open(8)
    const original=await pix(pixId)
    assert.equal(original.status,200)
    const pixData=await original.json()
    const replay=await pix(pixId)
    assert.equal(replay.status,200)
    assert.deepEqual(await replay.json(),pixData)
    assert.equal((await card(pixId,'card-key-after-pix')).status,409)
    assert.equal(rig.pixGateway.length,1)
    assert.equal(rig.gateway.length,1)
    assert.equal(rig.attempts.length,2)

    const uncertain=await open(11)
    const initialUncertain=await card(uncertain,'uncertain-initial-payment')
    assert.equal(initialUncertain.status,409)
    assert.equal((await initialUncertain.json()).checkout_in_progress,true)
    const uncertainRetry=await pix(uncertain)
    assert.equal(uncertainRetry.status,409)
    assert.equal((await uncertainRetry.json()).checkout_in_progress,true)
    assert.equal((await card(uncertain,'uncertain-new-key')).status,409)
    assert.equal(rig.gateway.length,2)
    assert.equal(rig.pixGateway.length,1)
    assert.equal(rig.attempts.find(a=>a.reservation_id===uncertain).status,'pending')
    assert.deepEqual(rig.rejectedNetwork,[])
  } finally { release.resolve(); if (first) await first.catch(()=>{}); await rig.close() }
})
