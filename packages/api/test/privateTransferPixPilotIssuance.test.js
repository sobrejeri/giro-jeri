import assert from 'node:assert/strict'
import {test} from 'node:test'
import {issuePrivateTransferPixPilot,confirmPrivateTransferPixPilot} from '../src/services/privateTransferPixPilotIssuance.js'
import {privateTransferPixReference} from '../src/services/transferFleetPixVerification.js'
const bookingId='81000000-0000-4000-8000-000000000188', buyerId='81000000-0000-4000-8000-000000000189'
const key='81000000-0000-4000-8000-000000000190', ref=privateTransferPixReference(bookingId)
const at=(m,s=0)=>new Date(Date.UTC(2099,0,5,10,m,s)).toISOString()
const response=data=>({ok:true,json:async()=>data})
function fixture({collector='500000',lose=false,receipt={},authoritativeAmount=100}={}){
  const calls=[];let claimed=false
  const db={rpc:async(name,args)=>{
    calls.push([name,args])
    if(name==='claim_private_transfer_pix_pilot'){
      if(claimed)return {data:{state:'already_claimed'}}
      claimed=true
      return {data:{state:'claimed',request_key:key,amount_cents:authoritativeAmount,
        planned_at:at(0),pix_expires_at:at(31),hold_until:at(36)}}
    }
    return {data:'bound'}
  }}
  const fetchFn=async(url,opt)=>{
    calls.push([opt.method,url,opt])
    if(url.endsWith('/users/me')) return response({id:collector,site_id:'MLB',tags:[]})
    if(url.endsWith('/payment_methods')) return response([{id:'pix',status:'active'}])
    if(opt.method==='POST'){
      assert.ok(claimed)
      if(lose)throw Error('mock timeout')
      return response({id:123400,live_mode:true,external_reference:ref})
    }
    assert.ok(calls.some(c=>c[0]==='bind_transfer_pix_agenda'))
    return response({id:123400,collector_id:'500000',external_reference:ref,live_mode:true,payment_method_id:'pix',
      currency_id:'BRL',transaction_amount:1,transaction_amount_refunded:0,refunds:[],status:'pending',
      status_detail:'pending_waiting_transfer',date_created:at(0,10),date_last_updated:at(0,12),date_approved:null,
      date_of_expiration:at(31),point_of_interaction:{transaction_data:{qr_code:'000201fixture-only'}},...receipt})
  }
  const input={db,fetchFn,token:'APP_USR-fixture',now:()=>Date.parse(at(0,15)),
    config:{enabled:true,bookingId,buyerId,collectorId:'500000',authorizationEnds:Date.parse(at(45))},
    buyer:{id:buyerId,user_type:'tourist',is_active:true},payer:{userId:buyerId,email:'test@example.test',document:'01010101010'}}
  return {calls,input}
}
test('requires explicit scope; wrong recipient and wrong total never cause a POST',async()=>{
  const a=fixture()
  assert.deepEqual(await issuePrivateTransferPixPilot({...a.input,config:{...a.input.config,enabled:false}}),{state:'unavailable'})
  assert.equal(a.calls.length,0)
  const b=fixture({collector:'500001'})
  assert.deepEqual(await issuePrivateTransferPixPilot(b.input),{state:'unavailable'})
  assert.ok(!b.calls.some(c=>c[0]==='claim_private_transfer_pix_pilot'))
  const c=fixture({authoritativeAmount:200})
  assert.deepEqual(await issuePrivateTransferPixPilot(c.input),{state:'manual_review'})
  assert.ok(!c.calls.some(c=>c[0]==='POST'))
})
test('issues one Pix using exact price and deadline, and validates official response',async()=>{
  const f=fixture()
  assert.deepEqual(await issuePrivateTransferPixPilot(f.input),{state:'awaiting_payment',pixCode:'000201fixture-only',expiresAt:at(31)})
  assert.deepEqual(await issuePrivateTransferPixPilot(f.input),{state:'check_existing_attempt'})
  assert.equal(f.calls.filter(c=>c[0]==='POST').length,1)
  const request=f.calls.find(c=>c[0]==='POST')[2]
  assert.equal(request.headers['X-Idempotency-Key'],key)
  assert.equal(JSON.parse(request.body).transaction_amount,1)
  assert.equal(JSON.parse(request.body).date_of_expiration,at(31).replace('Z','+00:00'))
})
test('timeout cannot trigger another POST; mismatched receipt never exposes a QR',async()=>{
  const a=fixture({lose:true})
  assert.deepEqual(await issuePrivateTransferPixPilot(a.input),{state:'manual_review'})
  assert.deepEqual(await issuePrivateTransferPixPilot(a.input),{state:'check_existing_attempt'})
  assert.equal(a.calls.filter(c=>c[0]==='POST').length,1)
  for (const receipt of [{transaction_amount:2},{live_mode:false},{collector_id:'500001'},{date_of_expiration:at(32)}]){
    assert.deepEqual(await issuePrivateTransferPixPilot(fixture({receipt}).input),{state:'manual_review'})
  }
})
test('a pilot can verify after issuance is paused, without another POST',async()=>{
  const f=fixture()
  const calls=[]
  const db={rpc:async(name,args)=>{
    calls.push([name,args])
    return name==='read_private_transfer_pix_pilot_attempt' ? {data:{bookingId,paymentId:'123400',collectorId:'500000',
      amountCents:100,currency:'BRL',provider:'mercadopago',plannedAt:at(0),pixExpiresAt:at(31),holdUntil:at(36)}} :
      {data:'verified_paid'}
  }}
  const transport=async(url,opts)=>{
    assert.equal(opts.method,'GET')
    assert.match(url,/\/123400$/)
    return response({id:123400,collector_id:'500000',external_reference:ref,live_mode:true,payment_method_id:'pix',
      currency_id:'BRL',transaction_amount:1,transaction_amount_refunded:0,refunds:[],status:'approved',
      status_detail:'accredited',date_created:at(0,10),date_last_updated:at(21),date_approved:at(20),
      date_of_expiration:at(31)})
  }
  const result=await confirmPrivateTransferPixPilot({...f.input,db,fetchFn:transport,now:()=>Date.parse(at(22)),
    config:{...f.input.config,enabled:false,verificationEnabled:true}})
  assert.deepEqual(result,{state:'verified_paid'})
  assert.deepEqual(calls[1],['settle_transfer_pix_agenda',{
    p_booking:bookingId,p_payment_id:'123400',p_outcome:'verified_paid',p_paid_at:at(20)}])
})

test('the existing pilot QR survives subsecond gateway truncation, not earlier or longer receipts',async()=>{
  const f=fixture()
  const calls=[]
  const db={rpc:async(name,args)=>{
    calls.push([name,args])
    if(name==='read_private_transfer_pix_pilot_attempt')return {data:{bookingId,paymentId:'123400',collectorId:'500000',
      amountCents:100,currency:'BRL',provider:'mercadopago',plannedAt:at(0).replace('.000Z','.028784+00:00'),
      pixExpiresAt:at(31).replace('.000Z','.028784+00:00'),holdUntil:at(36).replace('.000Z','.028784+00:00')}}
    return {data:args.p_outcome==='unresolved'?'unresolved':'manual_review'}
  }}
  const official={id:123400,collector_id:'500000',external_reference:ref,live_mode:true,payment_method_id:'pix',
      currency_id:'BRL',transaction_amount:1,transaction_amount_refunded:0,refunds:[],status:'pending',
      status_detail:'pending_waiting_transfer',date_created:at(0),date_last_updated:at(0,1),date_approved:null,
      date_of_expiration:at(31),point_of_interaction:{transaction_data:{qr_code:'000201existing-fixture'}}}
  const verify=async overrides=>confirmPrivateTransferPixPilot({...f.input,db,now:()=>Date.parse(at(4)),
    fetchFn:async (_url,opt)=>{assert.equal(opt.method,'GET');return response({...official,...overrides})},
    config:{...f.input.config,enabled:false,verificationEnabled:true}})
  assert.deepEqual(await verify({}),{state:'unresolved',pixCode:'000201existing-fixture',expiresAt:at(31)})
  assert.deepEqual(await verify({date_created:new Date(Date.parse(at(0))-1000).toISOString()}),{state:'manual_review'})
  assert.deepEqual(await verify({date_of_expiration:at(31,1)}),{state:'manual_review'})
  assert.equal(calls.filter(c=>c[0]==='settle_transfer_pix_agenda').length,3)
})
