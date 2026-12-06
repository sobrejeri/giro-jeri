import assert from 'node:assert/strict'
import { test } from 'node:test'
import { simulateTransferFleetPixIssuance } from '../src/services/transferFleetPixIssuanceFixture.js'
import { transferFleetPixReference } from '../src/services/transferFleetPixVerification.js'

const bookingId='81000000-0000-4000-8000-000000000188', buyerId='81000000-0000-4000-8000-000000000189'
const requestKey='81000000-0000-4000-8000-000000000190', ref=transferFleetPixReference(bookingId)
const at=(m,s=0)=>new Date(Date.UTC(2099,0,5,10,m,s)).toISOString()
const a={bookingId,requestKey,amountCents:15975,currency:'BRL',provider:'mercadopago',collectorId:'500000',
  plannedAt:at(0),pixExpiresAt:at(31),holdUntil:at(36)}
const fixtureReceipt={id:123400,collector_id:'500000',external_reference:ref,live_mode:false,payment_method_id:'pix',
  currency_id:'BRL',transaction_amount:159.75,transaction_amount_refunded:0,refunds:[],status:'pending',
  status_detail:'pending_waiting_transfer',date_created:at(0,10),date_last_updated:at(0,12),date_approved:null,
  date_of_expiration:at(31), point_of_interaction:{transaction_data:{qr_code:'000201fixture-only'}}}

function scenario({receipt=fixtureReceipt, create, instant=at(0,15), state='planned', context=a}={}) {
  let armed=false; let bound=false
  const calls=[]
  const db={rpc:async(name,args)=>{
    calls.push([name,args])
    switch(name){
      case 'plan_transfer_fleet_pix_window': return {data:{state,request_key:requestKey,pix_expires_at:at(31)}}
      case 'arm_transfer_pix_agenda': if (armed) return {data:'already_armed'}; armed=true; return {data:'armed'}
      case 'read_transfer_pix_test_issuance': return {data:context}
      case 'bind_transfer_pix_agenda': bound=true; return {data:'bound'}
      default: throw Error('Unexpected RPC')
    }
  }}
  const transport={kind:'disposable-fixture',createPix:async payload=>{
    assert.ok(armed)
    calls.push(['create',payload])
    return create ? await create() : {id:123400,live_mode:false,external_reference:ref}
  },getPayment:async id=>{assert.ok(bound);assert.equal(id,'123400');calls.push(['lookup']);return receipt}}
  const opts={enabled:true,db,bookingId,buyerId,transport,now:()=>Date.parse(instant)}
  return {calls,opts,run:()=>simulateTransferFleetPixIssuance(opts)}
}

test('rehearses one issue with the trusted expiry, amount and idempotency key',async()=>{
  const h=scenario()
  assert.deepEqual(await h.run(),{state:'test_qr_validated',expiresAt:at(31)})
  assert.deepEqual(h.calls[0][1],{p_booking_id:bookingId,p_buyer_id:buyerId})
  assert.deepEqual(h.calls.find(([name])=>name==='create')[1],{
    idempotencyKey:requestKey,external_reference:ref,transaction_amount:159.75,
    payment_method_id:'pix',date_of_expiration:at(31),
  })
  assert.deepEqual(await h.run(),{state:'check_existing_attempt'})
  assert.equal(h.calls.filter(([name])=>name==='create').length,1)
})
test('lost provider reply does not retry or expose a QR',async()=>{
  const h=scenario({create:async()=>{throw Error('simulated timeout')}})
  assert.deepEqual(await h.run(),{state:'manual_review'})
  assert.deepEqual(await h.run(),{state:'check_existing_attempt'})
  assert.equal(h.calls.filter(([name])=>name==='create').length,1)
  assert.ok(!h.calls.some(([name])=>name==='lookup'))
})
test('does not issue when checkout time is too short or fixture is not authorized',async()=>{
  const expired=scenario({instant:at(1,1)})
  assert.deepEqual(await expired.run(),{state:'manual_review'})
  assert.ok(!expired.calls.some(([name])=>name==='create'))
  const h=scenario()
  assert.deepEqual(await simulateTransferFleetPixIssuance({...h.opts,transport:{kind:'live'}}),{state:'disabled'})
  assert.equal(h.calls.length,0)
})
test('refuses a QR whose receipt does not match the reservation',async()=>{
  for(const receipt of [{...fixtureReceipt,live_mode:true},{...fixtureReceipt,transaction_amount:1},
    {...fixtureReceipt,point_of_interaction:{}}]){
    assert.deepEqual(await scenario({receipt}).run(),{state:'manual_review'})
  }
})
