import assert from 'node:assert/strict'
import test from 'node:test'
import { parkingLifecycleFixture, sites } from '../../../e2e/helpers/parking-lifecycle-fixture.mjs'

test('operador em teste distingue duas unidades, split por parceiro e pagamento sem vaga', async () => {
  const rig=await parkingLifecycleFixture({split:true,rejectConfirmationForLot:sites.b.id})
  try {
    const start_at=new Date(Date.now()+5*86400000).toISOString()
    const end_at=new Date(Date.parse(start_at)+86400000).toISOString()
    const views=[]
    for(const [site,actor,cents,payout] of [[sites.a,'ownerA',3500,'re_fixture_a'],[sites.b,'ownerB',5500,'re_fixture_b']]){
      const created=await rig.request('/api/parking/reservations',{
        actor:'customer',method:'POST',body:{lot_id:site.id,vehicle_type:'moto',start_at,end_at},
      })
      assert.equal(created.status,201)
      const r=await created.json()
      assert.equal(r.total_amount*100,cents)
      const accept=async actor=>rig.request('/api/parking/reservations/'+r.id+'/accept',{actor,method:'POST',body:{}})
      assert.equal((await accept(actor==='ownerA'?'ownerB':'ownerA')).status,403)
      assert.equal((await accept(actor)).status,200)
      const paid=await rig.pay(r.id)
      const payment=await paid.json()
      assert.equal(paid.status,actor==='ownerA'?200:409)
      assert.equal(actor==='ownerA'?payment.confirmed:payment.payment_review_required,true)
      const item=rig.reservations.find(row=>row.id===r.id)
      const receipt=rig.attempts.find(row=>row.reservation_id===r.id)
      assert.equal(receipt?.status,'approved')
      const charge=rig.gateway.find(order=>order.code===r.code)
      assert.equal(charge.amount,cents)
      assert.deepEqual(charge.split.map(x=>[x.recipient_id,x.amount]),[['re_fixture_platform',Math.round(cents*0.15)],[payout,Math.round(cents*0.85)]])
      // Feed only synthetic aliases and minimum facts observed in the real test routes.
      views.push({eventId:'test_event_'+actor.toLowerCase(),subjectId:'test_subject_'+actor.toLowerCase(),
        kind:'payment.verified',service:'parking',fixture:{
          priceSource:'authorized_catalog',approvedPriceCents:cents,paidCents:Math.round(receipt.amount*100),
          paymentVerified:receipt.status==='approved',parkingReservationConfirmed:item.status==='confirmed',
        },
      })
      const retry=await rig.pay(r.id)
      assert.equal(retry.status,paid.status)
    }
    const r=await rig.replay(views)
    assert.equal(r.status,200)
    const data=await r.json()
    assert.equal(data.effects,0)
    assert.deepEqual(data.decisions.map(x=>[x.action,x.reason]),[
      ['continue_parking_flow','paid_and_parking_confirmed'],['human_review','parking_reservation_not_confirmed'],
    ])
    assert.equal(rig.gateway.length,2)
    assert.deepEqual(rig.rejectedNetwork,[])
  } finally {await rig.close()}
})
