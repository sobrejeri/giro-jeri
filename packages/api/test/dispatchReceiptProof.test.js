import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amountToCents, verifyMercadoPagoDispatchReceipt, verifyPagarmeDispatchReceipt, readVerifiedDispatchReceipt } from '../src/services/dispatchReceiptProof.js'

const retrievedAt = Date.parse('2090-01-05T12:01:00Z')
const fixture = () => ({
  now:retrievedAt+100, retrievedAt,
  expected:{transactionId:'12519',bookingReference:'fixture-order',collectorId:'457123',capturedAmountCents:9600},
  payment:{id:12519,external_reference:'fixture-order',collector_id:457123,status:'approved',status_detail:'accredited',
    transaction_amount:96,currency_id:'BRL',live_mode:true,transaction_amount_refunded:0,refunds:[],date_approved:'2090-01-05T12:00:00Z'},
})
test('receipt from exact booking, recipient and amount can be attested',()=>{
  const r=verifyMercadoPagoDispatchReceipt(fixture())
  assert.equal(r.verified,true)
  assert.equal(r.capturedAmountCents,9600)
  assert.equal(r.collectorId,'457123')
})
for(const [label,change,reason] of [
  ['unknown receipt',x=>{delete x.payment},'receipt_missing'],
  ['stale',x=>{x.now+=360000},'verification_stale'],
  ['clock future',x=>{x.retrievedAt=x.now+1},'verification_stale'],
  ['other booking',x=>{x.payment.external_reference='other'},'wrong_booking'],
  ['other transaction',x=>{x.payment.id=345},'wrong_transaction'],
  ['test identifier',x=>{x.payment.id=x.expected.transactionId='TEST-7'},'wrong_transaction'],
  ['different receiver',x=>{x.payment.collector_id=457124},'wrong_receiver'],
  ['missing trusted receiver',x=>{delete x.expected.collectorId},'wrong_receiver'],
  ['wrong currency',x=>{x.payment.currency_id='USD'},'wrong_environment_or_currency'],
  ['sandbox receipt',x=>{x.payment.live_mode=false},'wrong_environment_or_currency'],
  ['pending',x=>{x.payment.status='pending'},'not_captured'],
  ['authorized without capture',x=>{x.payment.status_detail='pending_capture'},'not_captured'],
  ['chargeback',x=>{x.payment.status='charged_back'},'not_captured'],
  ['underpaid',x=>{x.payment.transaction_amount=95.99},'wrong_capture_amount'],
  ['unexpected higher payment',x=>{x.payment.transaction_amount=97},'wrong_capture_amount'],
  ['partial refund',x=>{x.payment.transaction_amount_refunded=1},'refund_unknown_or_present'],
  ['metadata refund unknowable',x=>{delete x.payment.refunds},'refund_unknown_or_present'],
  ['refund in list',x=>{x.payment.refunds=[{}]},'refund_unknown_or_present'],
  ['missing approval time',x=>{delete x.payment.date_approved},'missing_approval_time'],
]) test(label,()=>{const x=fixture();change(x);assert.deepEqual(verifyMercadoPagoDispatchReceipt(x),{verified:false,reason})})
test('precise cent conversion rejects rounding, strings with grouping, NaN and negatives',()=>{
  assert.equal(amountToCents('0.01'),1)
  assert.equal(amountToCents('99999999.99'),9999999999)
  for(const n of ['-1','1.333','1,50','1e2',NaN,Infinity,'100000000.00',null]) assert.equal(amountToCents(n),null)
})

const pagarme = () => ({
  now:retrievedAt+5,retrievedAt,
  expected:{transactionId:'or_fixture',bookingReference:'fixture-order',merchantId:'platform-fixture',capturedAmountCents:9600},
  origin:{merchantId:'platform-fixture',environment:'production',beneficiaryVerified:true,reversalClear:true},
  order:{id:'or_fixture',code:'fixture-order',currency:'BRL',status:'paid',items:[{amount:4800,quantity:2}],
    charges:[{id:'ch_fixture',status:'paid',payment_method:'credit_card',currency:'BRL',amount:9600,paid_amount:9600,
      paid_at:'2090-01-05T12:00:00Z',canceled_amount:0,last_transaction:{status:'captured',success:true,amount:9600}}]},
})
test('Pagar.me requires exact verified credit capture with provider-bound origin',()=>{
  const r=verifyPagarmeDispatchReceipt(pagarme())
  assert.equal(r.verified,true)
  assert.equal(r.capturedAmountCents,9600)
})
for(const [name,change,reason] of [
  ['wrong bound credential',x=>{x.origin.merchantId='other'},'merchant_unverified'],
  ['sandbox credential',x=>{x.origin.environment='test'},'merchant_unverified'],
  ['beneficiary absent',x=>{delete x.origin.beneficiaryVerified},'beneficiary_or_reversal_unverified'],
  ['chargeback present or status unknown',x=>{x.origin.reversalClear=false},'beneficiary_or_reversal_unverified'],
  ['wrong order id',x=>{x.order.id='or_other'},'wrong_transaction'],
  ['wrong booking code',x=>{x.order.code='other'},'wrong_booking'],
  ['not BRL',x=>{x.order.currency='USD'},'wrong_currency'],
  ['authorization only',x=>{x.order.charges[0].last_transaction.status='authorized'},'capture_unverified'],
  ['failed transaction',x=>{x.order.charges[0].last_transaction.success=false},'capture_unverified'],
  ['wrong transaction amount',x=>{x.order.charges[0].last_transaction.amount=9500},'wrong_capture_amount'],
  ['partial capture',x=>{x.order.charges[0].last_transaction.status='partial_capture'},'capture_unverified'],
  ['multiple charges',x=>{x.order.charges.push(x.order.charges[0])},'capture_unverified'],
  ['paid amount insufficient',x=>{x.order.charges[0].paid_amount=9599},'wrong_capture_amount'],
  ['reversal',x=>{x.order.charges[0].canceled_amount=1},'refund_unknown_or_present'],
  ['refund data absent',x=>{delete x.order.charges[0].canceled_amount},'refund_unknown_or_present'],
  ['price mismatch',x=>{x.order.items[0].quantity=1},'wrong_item_amount'],
]) test('Pagar.me: '+name,()=>{const x=pagarme();change(x);assert.deepEqual(verifyPagarmeDispatchReceipt(x),{verified:false,reason})})

test('candidate uses only the selected trusted provider and exact server-stored transaction',async()=>{
  const x=fixture()
  const out=await readVerifiedDispatchReceipt({expected:{...x.expected,provider:'mercado_pago'}, readers:{
    mercado_pago:async id=>{assert.equal(id,'12519');return x.payment},
    pagarme:async()=>assert.fail('wrong provider'),
  },clock:()=>retrievedAt})
  assert.equal(out.verified,true)
})
test('missing or unsuccessful provider lookup cannot release dispatch',async()=>{
  const x=fixture()
  const expected={...x.expected,provider:'mercado_pago'}
  assert.equal((await readVerifiedDispatchReceipt({expected})).reason,'lookup_unavailable')
  assert.equal((await readVerifiedDispatchReceipt({expected,readers:{mercado_pago:async()=>{throw Error('offline')}},clock:()=>retrievedAt})).reason,'lookup_unavailable')
  assert.equal((await readVerifiedDispatchReceipt({expected,readers:{mercado_pago:async()=>null},clock:()=>retrievedAt})).reason,'receipt_missing')
})
test('Pagar.me lookup cannot implicitly authenticate its own beneficiary',async()=>{
  const x=pagarme()
  const r=await readVerifiedDispatchReceipt({expected:{...x.expected,provider:'pagarme'},readers:{pagarme:async()=>({order:x.order})},clock:()=>retrievedAt})
  assert.equal(r.reason,'merchant_unverified')
})
