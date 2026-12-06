import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkPagarmeInstallmentEvidence} from '../src/payments/pagarmeInstallmentEvidence.js'

const checkout={gateway:'pagarme',method:'credit_card',currency:'BRL',orderId:'or_ExampleForTests',
  reference:'82000000-0000-4000-8000-000000000031',amountReais:'70.50',requestedInstallments:2}
const receipt={
  id:checkout.orderId,code:checkout.reference,currency:'BRL',status:'paid',amount:7050,
  charges:[{id:'ch_fixture',status:'paid',payment_method:'credit_card',amount:7050,paid_amount:7050,
    last_transaction:{status:'captured',success:true,amount:7050,installments:2,card:{id:'not_for_output'}}}],
  customer:{document:'not_for_output'},
}
const check=(order=receipt,record=checkout,expectedInstallments=2)=>checkPagarmeInstallmentEvidence({
  checkout:record,expectedInstallments,getOrder:async id=>{assert.equal(id,checkout.orderId);return order},
})

test('one read confirms actual captured 2x against the exact checkout without returning raw data',async()=>{
  const called=[]
  const r=await checkPagarmeInstallmentEvidence({checkout,expectedInstallments:2,getOrder:async id=>{called.push(id);return receipt}})
  assert.deepEqual(called,[checkout.orderId])
  assert.deepEqual(r,{state:'verified',amountCents:7050,installments:2})
  assert.doesNotMatch(JSON.stringify(r),/not_for_output|or_|ch_/)
})
test('without a trusted checkout reference there is no provider lookup',async()=>{
  for(const record of [null,{...checkout,orderId:'https://unsafe.invalid'},{...checkout,amountReais:'7e2'},
    {...checkout,reference:''},{...checkout,method:'pix'}]){
    let calls=0
    const r=await checkPagarmeInstallmentEvidence({checkout:record,expectedInstallments:2,getOrder:async()=>{calls++;return receipt}})
    assert.equal(calls,0)
    assert.deepEqual(r,{state:'review',reason:'checkout_not_linked'})
  }
})
test('a different order, checkout, currency or amount cannot provide evidence',async()=>{
  for(const changes of [{id:'or_DifferentExample'},{code:'other-checkout'},{currency:'USD'}])
    assert.deepEqual(await check({...receipt,...changes}),{state:'review',reason:'order_mismatch'})
  assert.deepEqual(await check({...receipt,amount:7150}),{state:'review',reason:'amount_mismatch'})
  assert.deepEqual(await check({...receipt,charges:[{...receipt.charges[0],paid_amount:7000}]}),{state:'review',reason:'amount_mismatch'})
})
test('the number of installments requested cannot stand in for the recorded capture',async()=>{
  for(const [installments,reason] of [[undefined,'installments_not_reported'],['2','installments_not_reported'],[1,'installments_mismatch']]){
    const c=receipt.charges[0]
    assert.deepEqual(await check({...receipt,charges:[{...c,last_transaction:{...c.last_transaction,installments}}]}),{state:'review',reason})
  }
  assert.deepEqual(await check(receipt,{...checkout,requestedInstallments:1}),{state:'review',reason:'installments_mismatch'})
})
test('reprocessed orders, uncaptured or reversed payments are not accepted automatically',async()=>{
  assert.deepEqual(await check({...receipt,charges:[receipt.charges[0],{status:'failed'}]}),{state:'review',reason:'ambiguous_charges'})
  assert.deepEqual(await check({...receipt,status:'pending'}),{state:'review',reason:'not_paid'})
  assert.deepEqual(await check({...receipt,charges:[{...receipt.charges[0],status:'chargedback'}]}),
    {state:'review',reason:'not_captured_card'})
  assert.deepEqual(await check(null),{state:'review',reason:'gateway_unavailable'})
})
