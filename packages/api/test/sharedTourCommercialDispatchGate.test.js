import test from 'node:test'
import assert from 'node:assert/strict'
import {ensureSharedTourCommercialDispatch} from '../src/services/sharedTourCommercialDispatch.js'

const booking={id:'test-booking', operator_id:'owner', shared_tour_agenda_only:false,
  shared_tour_commercial_ready:true, service_type:'tour', booking_mode:'shared',
  status_commercial:'paid', total_amount:'96.00',order_group_id:null}
const runtime={SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED:'true'}
const valid={verified:true,paymentId:'test-payment',provider:'mercado_pago',transactionId:'123',
  bookingReference:booking.id,collectorId:'567',capturedAmountCents:9600,currency:'BRL',
  approvedAt:Date.parse('2026-12-07T02:04:00Z')}
const never=async()=>{assert.fail('unexpected provider call')}
function database({verified=false,disabled=false,recordOk=true}={}){
  const calls=[]
  return {calls, async rpc(name,args){
    calls.push([name,args])
    if (name==='record_shared_tour_provider_attestation') {
      if (recordOk) verified=true
      return {data:{ok:recordOk,state:recordOk?'verified':'conflict'},error:null}
    }
    if (name==='check_shared_tour_commercial_dispatch') {
      return {data:{eligible:verified&&!disabled,state:disabled?'disabled':verified?'verified':'payment_required'},error:null}
    }
    assert.fail('unknown RPC')
  }}
}

test('legacy unchanged; private is absolute deny; commercial runtime off by default',async()=>{
  const common={env:{},prepareProof:never}
  assert.equal((await ensureSharedTourCommercialDispatch({...common,booking:{...booking,shared_tour_commercial_ready:false}})).ok,true)
  assert.equal((await ensureSharedTourCommercialDispatch({...common,booking:{...booking,shared_tour_agenda_only:true},env:runtime})).state,'private')
  assert.equal((await ensureSharedTourCommercialDispatch({...common,booking})).state,'disabled')
})
test('other operator and unassigned bookings reject before querying either system',async()=>{
  const common={booking,env:runtime,prepareProof:never}
  assert.equal((await ensureSharedTourCommercialDispatch({...common,actor:{id:'intruder',user_type:'operator'}})).status,403)
  assert.equal((await ensureSharedTourCommercialDispatch({...common,booking:{...booking,operator_id:null},actor:{id:'intruder',user_type:'operator'}})).status,403)
})
test('database kill switch blocks provider lookup and record',async()=>{
  const supabase=database({disabled:true})
  assert.equal((await ensureSharedTourCommercialDispatch({supabase,booking,env:runtime,prepareProof:never})).state,'disabled')
  assert.equal(supabase.calls.length,1)
})
test('group or unpaid booking denies before reading gateway',async()=>{
  for (const mismatch of [{order_group_id:'combo'},{status_commercial:'awaiting_payment'}]) {
    assert.equal((await ensureSharedTourCommercialDispatch({booking:{...booking,...mismatch},env:runtime,prepareProof:never})).state,'payment_required')
  }
})
test('fresh exact provider reading persists proof and rechecks database',async()=>{
  const supabase=database()
  const result=await ensureSharedTourCommercialDispatch({supabase,booking,env:runtime,prepareProof:async()=>valid})
  assert.equal(result.ok,true)
  assert.deepEqual(supabase.calls.map(([name])=>name),[
    'check_shared_tour_commercial_dispatch','record_shared_tour_provider_attestation','check_shared_tour_commercial_dispatch'])
  assert.deepEqual(supabase.calls[1][1],{
    p_booking_id:booking.id,p_payment_id:valid.paymentId,p_gateway:'mercado_pago',p_transaction_id:'123',
    p_booking_reference:booking.id,p_collector:'567',p_amount_cents:9600,p_currency:'BRL',p_paid_at:'2026-12-07T02:04:00.000Z'})
})
test('stale, wrong booking, wrong amount, unspecified currency and unconfirmed proof do not reach record RPC',async()=>{
  for (const candidate of [{verified:false},{bookingReference:'other'},{capturedAmountCents:9599},{currency:undefined}]) {
    const supabase=database({verified:true})
    const result=await ensureSharedTourCommercialDispatch({supabase,booking,env:runtime,prepareProof:async()=>({...valid,...candidate})})
    assert.equal(result.ok,false)
    assert.equal(supabase.calls.length,1)
  }
})
test('an explicitly refused record cannot reuse an earlier attestation',async()=>{
  const supabase=database({verified:true,recordOk:false})
  const result=await ensureSharedTourCommercialDispatch({supabase,booking,env:runtime,prepareProof:async()=>valid})
  assert.equal(result.ok,false)
  assert.equal(supabase.calls.length,2)
})
test('read-only check neither consults payment gateway nor records',async()=>{
  const supabase=database({verified:true})
  const result=await ensureSharedTourCommercialDispatch({supabase,booking,env:runtime,requireFresh:false,prepareProof:never})
  assert.equal(result.ok,true)
  assert.equal(supabase.calls.length,1)
})
test('if a DB RPC errors, dispatch remains blocked',async()=>{
  const supabase={rpc:async()=>({error:{code:'PGRST202'}})}
  assert.equal((await ensureSharedTourCommercialDispatch({supabase,booking,env:runtime,prepareProof:never})).status,503)
})
