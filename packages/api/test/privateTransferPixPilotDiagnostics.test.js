import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectPrivateTransferPix} from '../src/services/privateTransferPixPilotDiagnostics.js'
const bookingId='81000000-0000-4000-8000-000000000188',buyerId='81000000-0000-4000-8000-000000000189'
const at=(m,s=0)=>new Date(Date.UTC(2099,0,5,10,m,s)).toISOString()
const env={TURIVA_TRANSFER_PIX_PRIVATE_PILOT:'true',TURIVA_TRANSFER_PIX_PILOT_DIAGNOSTIC_ON_START:'true',
  TURIVA_TRANSFER_PIX_PILOT_BOOKING_ID:bookingId,TURIVA_TRANSFER_PIX_PILOT_BUYER_ID:buyerId,TURIVA_TRANSFER_PIX_PILOT_COLLECTOR_ID:'500000',
  TURIVA_TRANSFER_PIX_PILOT_ENDS_AT:at(50),MP_ACCESS_TOKEN:'APP_USR-fixture'}
test('read-only diagnostic is disabled without explicit scope',async()=>{
  const r=await inspectPrivateTransferPix({env:{...env,TURIVA_TRANSFER_PIX_PILOT_DIAGNOSTIC_ON_START:'false'}})
  assert.equal(r.state,'disabled')
})
test('bound pilot diagnostic performs one GET and returns only safe summaries',async()=>{
  const db={rpc:async(name,args)=>{
    assert.equal(name,'read_private_transfer_pix_pilot_attempt');assert.deepEqual(args,{p_booking:bookingId,p_buyer:buyerId})
    return {data:{bookingId,paymentId:'123400',collectorId:'500000',provider:'mercadopago',currency:'BRL',
      amountCents:100,plannedAt:at(0),pixExpiresAt:at(31),holdUntil:at(36)}}
  }}
  let calls=0
  const fetchFn=async(url,opt)=>{
    calls++;assert.equal(opt.method,'GET');assert.match(url,/\/123400$/)
    return {ok:true,json:async()=>({id:123400,collector_id:500000,external_reference:'turiva-transfer-private-r1:'+bookingId,
      live_mode:true,payment_method_id:'pix',currency_id:'BRL',transaction_amount:1,transaction_amount_refunded:0,refunds:[],
      status:'pending',status_detail:'pending_waiting_transfer',date_created:at(0,10),date_of_expiration:at(30),
      date_approved:null,date_last_updated:at(0,20),payer:{email:'private@example.test'},point_of_interaction:{qr_code:'secret-code'}})}
  }
  const r=await inspectPrivateTransferPix({db,env,fetchFn,clock:()=>Date.parse(at(4))})
  assert.equal(calls,1);assert.equal(r.reason,'expiry_mismatch');assert.equal(r.expiryAfterIssueMs,1790000)
  assert.doesNotMatch(JSON.stringify(r),/123400|private@example|APP_USR|secret-code|500000/)
})
