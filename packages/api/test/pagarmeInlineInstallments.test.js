import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validarParcelasPagarmeInline,totalComJuros,tabelaDeParcelas} from '../src/services/parcelas.js'
import {criarCobrancaCartao} from '../src/payments/pagarmeCheckout.js'
import {checkPagarmeInstallmentEvidence} from '../src/payments/pagarmeInstallmentEvidence.js'
import {totalComJuros as totalNaTela} from '../../turista/src/lib/parcelamento.js'

test('credit card inline follows the configured limit; invalid explicit configuration fails closed',()=>{
  const two={payment_max_installments:'2'}
  for(const n of [1,2])assert.equal(validarParcelasPagarmeInline(n,two),null)
  for(const n of [0,1.5,3,'2',12])assert.equal(validarParcelasPagarmeInline(n,two).status,422)
  assert.equal(validarParcelasPagarmeInline(2,{payment_max_installments:1}).status,422)
  for(const limit of ['0','13','2.5','x',true,{},false,[2]])assert.equal(validarParcelasPagarmeInline(2,{payment_max_installments:limit}).status,503)
  assert.equal(validarParcelasPagarmeInline(12,{}),null)
})
test('inline endpoint rejects the installment before making any reservation or payment attempt',()=>{
  const text=readFileSync(new URL('../src/routes/payments.js',import.meta.url),'utf8')
  const fn=text.slice(text.indexOf("router.post('/intent'"))
  const guard=fn.match(/if \(gateway === 'pagarme' && payment_method === 'credit_card' && card_token\) \{[\s\S]+?\n    \}/)
  assert.ok(guard)
  assert.match(guard[0],/validarParcelasPagarmeInline\(installments, cfg\)/)
  assert.match(guard[0],/return res.status\(limiteParcelas.status\)/)
  assert.ok(guard.index < fn.indexOf('let booking, bookingCode'))
  assert.ok(guard.index < fn.indexOf('await inserirPagamento('))
  assert.ok(guard.index < fn.indexOf('() => criarCobrancaCartao('))
})
test('simulated 2x wires the same amount from display and server into the Pagar.me adapter and checks the captured response',async t=>{
  const settings={payment_max_installments:'2',payment_installment_fees:'{"2":2.75}'}
  const fee=tabelaDeParcelas(settings.payment_installment_fees)
  const expected=totalComJuros(100,2,fee)
  assert.deepEqual(expected,totalNaTela(100,2,fee))
  assert.equal(expected.total,102.75)
  const orderId='or_FixtureCardEvidence'
  const bookingId='82000000-0000-4000-8000-000000000031'
  const fakeOrder={
    id:orderId,code:bookingId,currency:'BRL',status:'paid',amount:10275,
    charges:[{amount:10275,paid_amount:10275,status:'paid',payment_method:'credit_card',
      last_transaction:{status:'captured',amount:10275,success:true,installments:2}}],
  }
  const mock=t.mock.method(globalThis,'fetch',async (url,opt)=>{
    assert.equal(url,'https://api.pagar.me/core/v5/orders')
    assert.equal(opt.method,'POST')
    const request=JSON.parse(opt.body)
    assert.equal(request.code,bookingId)
    assert.equal(request.items[0].amount,10275)
    assert.equal(request.payments[0].credit_card.installments,2)
    assert.equal(request.payments[0].credit_card.card_token,'fixture-token')
    return new Response(JSON.stringify(fakeOrder))
  })
  const r=await criarCobrancaCartao({apiKey:'sk_test_fixture_only',amount:expected.total,bookingId,
    clienteEmail:'teste@example.invalid',clienteNome:'Fixture',cardToken:'fixture-token',parcelas:2})
  assert.equal(mock.mock.callCount(),1)
  assert.equal(r.estado,'approved')
  const e=await checkPagarmeInstallmentEvidence({checkout:{gateway:'pagarme',method:'credit_card',currency:'BRL',
    orderId,reference:bookingId,requestedInstallments:2,amountReais:expected.total},expectedInstallments:2,
    getOrder:async requested=>{assert.equal(requested,orderId);return r.raw}})
  assert.deepEqual(e,{state:'verified',amountCents:10275,installments:2})
})

test('HTTP intent rejects 3x when the configured limit is 2x, before reading the booking or contacting a gateway',async t=>{
  process.env.SUPABASE_URL='http://127.0.0.1:1'
  process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-only'
  process.env.SUPABASE_ANON_KEY='fixture-only'
  const [{default:express},{once},{supabase},{default:payments}]=await Promise.all([
    import('express'),import('node:events'),import('../src/supabase.js'),import('../src/routes/payments.js'),
  ])
  const uid='82000000-0000-4000-8000-000000000001',calls=[]
  t.mock.method(supabase.auth,'getUser',async token=>{
    assert.equal(token,'fixture-user')
    return {data:{user:{id:uid}}}
  })
  t.mock.method(supabase,'from',table=>{
    calls.push(table)
    const q={select:()=>q,eq:()=>q,single:async()=>({data:{id:uid,user_type:'tourist',is_active:true}}),
      like:async()=>({data:[{setting_key:'payment_gateway_card',setting_value:'pagarme'},
        {setting_key:'payment_max_installments',setting_value:'2'}]}),
      maybeSingle:async()=>({data:null})}
    assert.ok(['users','system_settings','bookings'].includes(table),table)
    return q
  })
  const nativeFetch=globalThis.fetch
  const app=express()
  app.use(express.json(),payments)
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  const origin='http://127.0.0.1:'+server.address().port
  t.mock.method(globalThis,'fetch',(url,options)=>{
    assert.equal(new URL(url).origin,origin,'no calls to banks or external servers')
    return nativeFetch(url,options)
  })
  const request=installments=>fetch(origin+'/intent',{
    method:'POST',headers:{authorization:'Bearer fixture-user','content-type':'application/json'},
    body:JSON.stringify({existing_booking_id:'82000000-0000-4000-8000-000000000031',
      payment_method:'credit_card',card_acquirer:'pagarme',card_token:'fixture-card',installments}),
  })
  const blocked=await request(3)
  assert.equal(blocked.status,422)
  assert.deepEqual(await blocked.json(),{error:'Escolha entre 1 e 2 parcelas.'})
  assert.deepEqual(calls,['users','system_settings'])
  // A valid 2x reaches the lookup (the fixture booking deliberately doesn't
  // exist), proving the restriction doesn't reject the allowed option.
  const allowed=await request(2)
  assert.equal(allowed.status,404)
  await allowed.json()
  assert.deepEqual(calls.slice(2),['users','system_settings','bookings'])
})
