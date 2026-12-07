import assert from 'node:assert/strict'
import test from 'node:test'
import {makeDispatchProviderReaders} from '../src/services/dispatchProviderReaders.js'
import {readVerifiedDispatchReceipt} from '../src/services/dispatchReceiptProof.js'

const now=Date.parse('2026-12-07T01:00:00Z'), approved='2026-12-07T00:00:00Z'
const mc={accessToken:'APP_USR-fixture',platformCollectorId:'123456'}
const pc={secretKey:'sk_fixture',platformRecipientId:'re_platform'}
const mpExpected={provider:'mercado_pago',transactionId:'42',collectorId:'123456',bookingReference:'BK-42',capturedAmountCents:3000}
const pgExpected={provider:'pagarme',transactionId:'or_J56',merchantId:'re_platform',bookingReference:'BK-56',capturedAmountCents:3000}
const mpPayment={id:42,collector_id:123456,captured:true,sponsor_id:null,live_mode:true,currency_id:'BRL',status:'approved',
  status_detail:'accredited',external_reference:'BK-42',transaction_amount:30,transaction_amount_refunded:0,refunds:[],
  date_approved:approved,fee_details:[{type:'mercadopago_fee',fee_payer:'collector',amount:1}],payer:{email:'hidden@example.invalid'}}
const order={id:'or_J56',code:'BK-56',status:'paid',currency:'BRL',items:[{amount:3000,quantity:1}],charges:[{
  id:'ch_X56',status:'paid',currency:'BRL',payment_method:'credit_card',amount:3000,paid_amount:3000,paid_at:approved,
  canceled_amount:0,canceled_at:null,last_transaction:{status:'captured',success:true,amount:3000,card:{number:'hidden'}}}]}
const payable={id:81,recipient_id:'re_platform',charge_id:'ch_X56',type:'credit',status:'waiting_funds',
  payment_method:'credit_card',originator_model:null,amount:3000}
const page=(data,forward_cursor=null)=>({data,paging:{forward_cursor}})

function fixture({account={id:123456,site_id:'MLB',tags:[]},payment=mpPayment,pgOrder=order,
  pages=[page([payable])],mp=mc,pg=pc}={}) {
  const calls=[]
  let pageIndex=0
  const fetchFn=async(url,options)=>{
    const u=new URL(url), auth=options.headers.Authorization
    assert.equal(options.method,'GET')
    assert.equal(options.redirect,'error')
    assert.equal(options.headers['Cache-Control'],'no-cache')
    assert.ok(options.signal instanceof AbortSignal)
    calls.push(u.pathname)
    if (u.hostname==='api.mercadopago.com') {
      assert.equal(auth,'Bearer APP_USR-fixture')
      if(u.pathname==='/users/me') return Response.json(account)
      if(u.pathname==='/v1/payments/42') return Response.json(payment)
    }
    if (u.hostname==='api.pagar.me') {
      assert.equal(auth,'Basic '+Buffer.from('sk_fixture:').toString('base64'))
      if(u.pathname==='/core/v5/orders/or_J56') return Response.json(pgOrder)
      if(u.pathname==='/core/v5/payables') {
        assert.deepEqual([...u.searchParams.keys()].sort(),pageIndex===0?['charge_id','size']:['charge_id','forward_cursor','size'])
        assert.equal(u.searchParams.get('charge_id'),'ch_X56')
        if (pageIndex>0) assert.equal(u.searchParams.get('forward_cursor'),'cursor-1')
        return Response.json(pages[pageIndex++]??{}, {status:pageIndex<=pages.length?200:503})
      }
    }
    assert.fail('unapproved provider endpoint')
  }
  const readers=makeDispatchProviderReaders({mercadoPago:mp,pagarme:pg,fetchFn})
  return {readers,calls,verify:expected=>readVerifiedDispatchReceipt({expected,readers,clock:()=>now})}
}

test('Mercado Pago authenticates the collector then reads an exact captured payment; no payer is exposed',async()=>{
  const f=fixture()
  assert.equal((await f.verify(mpExpected)).verified,true)
  assert.deepEqual(f.calls,['/users/me','/v1/payments/42'])
  assert.equal((await f.readers.mercado_pago('42')).payer,undefined)
})
test('Mercado Pago fails on mismatched collector, split, missing capture, refunds or sandbox',async()=>{
  const wrong=fixture({account:{id:123457,site_id:'MLB'}})
  assert.equal((await wrong.verify(mpExpected)).verified,false)
  assert.deepEqual(wrong.calls,['/users/me'])
  for(const patch of [{collector_id:123457},{captured:false},{sponsor_id:123457},{application_fee:1},
    {disbursements:[{}]},{fee_details:[{type:'application_fee',fee_payer:'collector',amount:1}]},
    {charges_details:[{type:'fee',accounts:{from:'collector',to:'third_party'}}]},
    {live_mode:false},{refunds:[{id:12}]}]) {
    assert.equal((await fixture({payment:{...mpPayment,...patch}}).verify(mpExpected)).verified,false)
  }
})
test('Pagar.me verifies all pages and one full recipient; no card is exposed',async()=>{
  const f=fixture({pages:[page([{...payable,amount:1000}],'cursor-1'),page([{...payable,id:82,amount:2000}])]})
  const proof=await f.verify(pgExpected)
  assert.equal(proof.verified,true)
  assert.equal(proof.merchantId,'re_platform')
  assert.deepEqual(f.calls,['/core/v5/orders/or_J56','/core/v5/payables','/core/v5/payables'])
  assert.equal((await fixture().readers.pagarme('or_J56')).order.charges[0].last_transaction.card,undefined)
})
test('Pagar.me fails on extra recipient, reversal, incomplete, ambiguous and duplicate rows',async()=>{
  for(const pages of [[page([{...payable,recipient_id:'re_other'}])],
    [page([payable,{...payable,id:82,type:'refund'}])],
    [page([payable,{...payable,id:82,originator_model:'chargeback'}])],
    [page([{...payable,charge_id:null}])],[page([{...payable,amount:2999}])],
    [{data:[payable],paging:{}}],[page([payable],'cursor-1'),page([],'cursor-1')],
    [page([{...payable,amount:1000}],'cursor-1'),page([{...payable,amount:2000}])]]) {
    assert.equal((await fixture({pages}).verify(pgExpected)).verified,false)
  }
  assert.equal((await fixture({pgOrder:{...order,charges:[order.charges[0],order.charges[0]]}}).verify(pgExpected)).verified,false)
})
test('sandbox credentials cannot call either provider',async()=>{
  const f=fixture({mp:{...mc,accessToken:'TEST-fixture'},pg:{...pc,secretKey:'sk_test_fixture'}})
  assert.deepEqual(f.readers,{})
  assert.equal((await f.verify(mpExpected)).verified,false)
  assert.equal((await f.verify(pgExpected)).verified,false)
  assert.deepEqual(f.calls,[])
})

test('live legacy Pagar.me shape requires the second page empty and a precisely matching independent charge',async()=>{
  const first=structuredClone(order)
  delete first.charges[0].canceled_amount
  const verifiedCharge=structuredClone(first.charges[0])
  first.charges[0].last_transaction.id='tran_fixture56'
  verifiedCharge.last_transaction.id='tran_fixture56'
  const run=async(second,charge=verifiedCharge)=>{
    const requests=[]
    const readers=makeDispatchProviderReaders({pagarme:pc,fetchFn:async address=>{
      const u=new URL(address)
      assert.equal(u.hostname,'api.pagar.me')
      requests.push(u.pathname+u.search)
      if(u.pathname.endsWith('/orders/or_J56')) return Response.json(first)
      if(u.pathname.endsWith('/charges/ch_X56')) return Response.json(charge)
      if(u.pathname.endsWith('/payables')){
        assert.equal(u.searchParams.get('charge_id'),'ch_X56')
        return Response.json(u.searchParams.get('page')==='2'?second:{data:[payable]})
      }
      assert.fail('unexpected provider read')
    }})
    return {proof:await readVerifiedDispatchReceipt({expected:pgExpected,readers,clock:()=>now}),requests}
  }
  const ok=await run({data:[]})
  assert.equal(ok.proof.verified,true)
  assert.equal(ok.requests.length,4)
  assert.equal((await run({data:[payable]})).proof.verified,false)
  assert.equal((await run({})).proof.verified,false)
  assert.equal((await run({data:[],paging:{next:'more'}})).proof.verified,false)
  for(const patch of [{canceled_amount:1},{canceled_at:approved},{status:'chargedback'},{id:'ch_other'},
    {last_transaction:{...verifiedCharge.last_transaction,id:'tran_mismatch'}}]){
    assert.equal((await run({data:[]},{...verifiedCharge,...patch})).proof.verified,false)
  }
})
