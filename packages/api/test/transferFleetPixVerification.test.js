import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assessTransferFleetPix, transferFleetPixReference, verifyTransferFleetPixSandbox, reconcileTransferFleetPixAgendaSandbox,
} from '../src/services/transferFleetPixVerification.js'

const at = (minute, seconds=0) => new Date(Date.UTC(2099,0,5,10,minute,seconds)).toISOString()
const attempt = { bookingId:'81000000-0000-4000-8000-000000000188', provider:'mercadopago',
  paymentId:'123400', collectorId:'500000', amountCents:15975, currency:'BRL',
  plannedAt:at(0), pixExpiresAt:at(31), holdUntil:at(36) }
const paid = { id:123400, collector_id:'500000', external_reference:transferFleetPixReference(attempt.bookingId),
  live_mode:false, payment_method_id:'pix', currency_id:'BRL',
  transaction_amount:'159.75', transaction_amount_refunded:0, refunds:[],
  status:'approved', status_detail:'accredited', date_created:at(0,20), date_of_expiration:at(31),
  date_approved:at(20), date_last_updated:at(20,10) }
const check = (official, observedAt=Date.parse(at(32))) => assessTransferFleetPix({attempt, official, observedAt})

test('checks the exact sandbox Pix and permits a timely, fully paid receipt', () => {
  assert.deepEqual(check(paid), {state:'verified_paid', paidAt:at(20)})
})
test('cannot use a different payment, amount, collector, currency, environment, or reference', () => {
  for (const changes of [
    { id:123401 }, { collector_id:'500001' }, { transaction_amount:159.74 }, { currency_id:'USD' },
    { live_mode:true }, { external_reference:'wrong' }, { payment_method_id:'master' }, { id:1e21 },
  ]) assert.equal(check({...paid,...changes}).reason,'receipt_mismatch')
})
test('an incorrect gateway expiration or a late confirmation requires review', () => {
  assert.equal(check({...paid,date_of_expiration:at(32)}).reason,'expiry_mismatch')
  assert.equal(check({...paid,date_of_expiration:at(29)}).reason,'expiry_mismatch')
  assert.equal(check({...paid,date_approved:at(31,2),date_last_updated:at(31,10)}).reason,'payment_requires_operator')
  assert.equal(check(paid,Date.parse(at(36))).reason,'payment_requires_operator')
})
test('only explicitly expired-and-unpaid is safe; pending, unknown and refunds never release', () => {
  const expired = {...paid,status:'cancelled',status_detail:'expired',date_approved:null,date_last_updated:at(31,1)}
  assert.deepEqual(check(expired),{state:'verified_unpaid'})
  assert.deepEqual(check({...expired,status:'pending'},Date.parse(at(38))),{state:'unresolved'})
  assert.equal(check({...expired,date_last_updated:at(30)}).state,'manual_review')
  assert.equal(check({...expired,date_approved:at(20)}).state,'manual_review')
  assert.equal(check({...paid,transaction_amount_refunded:'0.01'}).state,'manual_review')
  assert.equal(check({...paid,refunds:null}).state,'manual_review')
})
test('only performs a GET with a test credential; unknown provider result does not release', async () => {
  let calls=0
  const fetchFn=async (url,opt)=>{
    ++calls
    assert.equal(url,'https://api.mercadopago.com/v1/payments/123400')
    assert.equal(opt.method,'GET')
    assert.equal(opt.redirect,'error')
    assert.equal(opt.headers.Authorization,'Bearer TEST-example')
    return {ok:true,json:async()=>paid}
  }
  assert.deepEqual(await verifyTransferFleetPixSandbox({enabled:false,token:'TEST-example',attempt,fetchFn}),{state:'disabled'})
  assert.deepEqual(await verifyTransferFleetPixSandbox({enabled:true,token:'APP_USR-example',attempt,fetchFn}),{state:'disabled'})
  assert.equal(calls,0)
  assert.equal((await verifyTransferFleetPixSandbox({enabled:true,token:'TEST-example',attempt,fetchFn,clock:()=>Date.parse(at(32))})).state,'verified_paid')
  assert.equal(calls,1)
  assert.equal((await verifyTransferFleetPixSandbox({enabled:true,token:'TEST-example',attempt,fetchFn:async()=>({ok:false})})).reason,'provider_unavailable')
})

test('the sandbox worker reads a trusted attempt then records only normalized evidence', async () => {
  const calls=[]
  const db={rpc:async (method,args)=>{
    calls.push([method,args])
    return method==='read_transfer_pix_agenda_attempt' ? {data:{ ...attempt,
      plannedAt:at(0).replace('000Z','000017+00:00'), pixExpiresAt:at(31).replace('000Z','000017+00:00'),
      holdUntil:at(36).replace('000Z','000017+00:00'),
    }} : {data:'verified_paid'}
  }}
  const result=await reconcileTransferFleetPixAgendaSandbox({
    enabled:true,db,bookingId:attempt.bookingId,token:'TEST-example',
    fetchFn:async()=>({ok:true,json:async()=>({...paid,payer:{email:'not-persisted@example.test'}})}),
    clock:()=>Date.parse(at(32)),
  })
  assert.deepEqual(result,{state:'verified_paid'})
  assert.deepEqual(calls,[
    ['read_transfer_pix_agenda_attempt',{p_booking:attempt.bookingId}],
    ['settle_transfer_pix_agenda',{p_booking:attempt.bookingId,p_payment_id:attempt.paymentId,
      p_outcome:'verified_paid',p_paid_at:at(20)}],
  ])
})
