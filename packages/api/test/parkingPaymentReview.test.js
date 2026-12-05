import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'

const id='00000000-0000-4000-8000-000000000001'
const customer='00000000-0000-4000-8000-000000000002'
const origin='https://parking-reconcile.invalid'
const approved={id:101,status:'approved',transaction_amount:35,currency_id:'BRL',external_reference:'parking:'+id}

test('a confirmação registra só o Pix certo, retém revisão e evita outro pagamento',async()=>{
  const receipt={id:'aaa',reservation_id:id,gateway:'mercadopago',external_ref:'101',amount:35,status:'pending'}
  const unrelated={id:'bbb',reservation_id:id,gateway:'mercadopago',external_ref:'102',amount:35,status:'pending'}
  const reserve={id,user_id:customer,lot_id:'lot',status:'accepted_awaiting_payment',payment_status:'pending',total_amount:35,
    payment_deadline_at:new Date(Date.now()+900_000).toISOString()}
  const native=globalThis.fetch
  let rpcCalls=0, checks=0
  process.env.SUPABASE_URL=origin
  process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-only'
  process.env.SUPABASE_ANON_KEY='fixture-only'
  process.env.MERCADO_PAGO_ACCESS_TOKEN='TEST-fixture-do-not-send'
  globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init)
    const u=new URL(req.url)
    if (u.origin==='https://api.mercadopago.com'&&u.pathname==='/v1/payments/101'&&req.method==='GET') {
      checks++; return Response.json(approved)
    }
    assert.equal(u.origin,origin,'outbound requests in fixture are forbidden')
    if (u.pathname==='/auth/v1/user') return Response.json({id:customer,email:'user@example.invalid'})
    const path=u.pathname.slice('/rest/v1/'.length)
    if (path==='rpc/parking_confirm_payment') { rpcCalls++; return Response.json({ok:false,error:'no_capacity'}) }
    if (path==='users') return Response.json({id:customer,auth_id:customer,user_type:'tourist',is_active:true})
    let rows=path==='parking_payments'?[receipt,unrelated]:path==='parking_reservations'?[reserve]:[]
    rows=rows.filter(row=>[...u.searchParams].every(([k,v])=>!v.startsWith('eq.')||String(row[k])===v.slice(3)))
    if (u.searchParams.get('order')?.startsWith('created_at')) rows=rows.slice(0,1)
    if (req.method==='PATCH') {
      const patch=await req.json()
      for (const row of rows) Object.assign(row,patch)
    } else assert.equal(req.method,'GET','fixture must not create a charge')
    return Response.json(req.headers.get('accept')?.includes('vnd.pgrst.object+json') ? (rows[0]||null) : rows)
  }
  let server
  try {
    const {confirmarPixAprovado,conferirPix}=await import('../src/services/parking/pix.js')
    for (const bad of [
      {...approved,transaction_amount:34.99}, {...approved,currency_id:'USD'},
      {...approved,external_reference:'parking:other'}, {...approved,id:404},
    ]) assert.deepEqual(await confirmarPixAprovado(id,bad),{ok:false,error:'unmatched_payment'})
    assert.equal(rpcCalls,0)
    assert.equal(receipt.status,'pending')
    assert.deepEqual(await conferirPix(id),{paid:false,payment_review_required:true})
    assert.equal(checks,1)
    assert.equal(receipt.status,'approved')
    assert.equal(unrelated.status,'pending')
    assert.equal(rpcCalls,1)
    assert.deepEqual(await conferirPix(id),{paid:false,payment_review_required:true})
    assert.equal(checks,1)
    assert.equal(rpcCalls,1)

    const {default:app}=await import('../src/index.js')
    server=app.listen(0,'127.0.0.1')
    await once(server,'listening')
    const url='http://127.0.0.1:'+server.address().port+'/api/parking/reservations/'+id
    const headers={authorization:'Bearer fixture-customer','content-type':'application/json'}
    for(const [path,body] of [['/pay-pix',{}],['/pay',{card_token:'tok_fixture',idempotency_key:'fixture-key-1'}]]){
      const reply=await native(url+path,{method:'POST',headers,body:JSON.stringify(body)})
      assert.equal(reply.status,409)
      assert.equal((await reply.json()).payment_review_required,true)
    }
    const view=await native(url,{headers})
    assert.equal((await view.json()).payment_review_required,true)
    reserve.payment_status='paid'
    assert.deepEqual(await conferirPix(id),{paid:true})
  } finally {
    if (server) await new Promise(resolve=>server.close(resolve))
    globalThis.fetch=native
  }
})

test('tela encerra o polling e esconde novas formas de pagamento quando precisa de revisão',()=>{
  const page=readFileSync(new URL('../../turista/src/pages/EstacionamentoPagamento.jsx',import.meta.url),'utf8')
  assert.match(page,/if \(s\?\.payment_review_required \|\| s\?\.paid\)[\s\S]*?clearInterval/)
  assert.match(page,/role="alert"[\s\S]*?Não pague de novo/)
  assert.match(page,/emRevisao = paymentReview \|\| r\.payment_review_required/)
})
