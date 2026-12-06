import test from 'node:test'
import assert from 'node:assert/strict'
import { privateCardRoutes } from '../src/services/parking/pilotCardCheckout.js'

const buyer={id:'pilot-buyer',user_type:'tourist',is_active:true}
const ref='TURIVA-CARD-PILOT-0123456789AB'
const recipient='re_platform01'
const card={card_token:'token_synthetic01',billing_address:{
  line_1:'1, Synthetic',zip_code:'00000000',city:'Example',state:'CE',country:'BR'
}}
function setup(overrides={},provider={}) {
  const env={RENDER_SERVICE_ID:'srv-d7jnvqiqqhas738iu8ig',TURIVA_PRIVATE_CARD:'true',
    TURIVA_PILOT_BUYER_ID:buyer.id,TURIVA_PRIVATE_CARD_RECIPIENT:recipient,TURIVA_PRIVATE_CARD_ISSUE:'true',
    TURIVA_PRIVATE_CARD_UNTIL:new Date(Date.now()+3600000).toISOString(),...overrides}
  const calls=[], writes=[]
  let slot
  const cfg=[['payment_pagarme_api_key','sk_live_synthetic_01'],['payment_pagarme_public_key','pk_live_synthetic_01'],
    ['payment_pagarme_platform_recipient_id',recipient]].map(([setting_key,setting_value])=>({setting_key,setting_value}))
  const db={
    from(table) {
      return {select(){return this},eq(){return this},in(){return {data:cfg}},
        maybeSingle(){return {data:table==='users'?{full_name:'Fixture',email:'fixture@example.test',document_number:'00000000000'}:slot}}
      }
    },
    async rpc(proc,params) {
      if (proc==='parking_private_card_authorized') return {data:params.p_buyer===buyer.id}
      writes.push({proc,params})
      if (proc==='parking_claim_private_card') {
        if (slot) return {data:{state:'already_claimed'}}
        slot={recipient_id:recipient,code:ref,claimed_at:new Date().toISOString()}
        return {data:{state:'claimed',code:ref,key:'claim-key-fixture'}}
      }
      if(proc==='parking_record_private_card_order') {slot.order_id=params.p_order;return {data:true}}
      throw Error('unexpected RPC')
    },
  }
  const request=async(url,opts)=>{
    calls.push({url,opts})
    if(opts.method==='POST'){
      if(provider.drop) throw Error('private provider payload')
      return {ok:true,json:async()=>({id:'or_fixture01',code:ref,customer:{document:'should-not-leak'}})}
    }
    if(url.includes('/recipients/'))return {ok:true,json:async()=>({id:recipient,status:provider.recipientStatus||'active'})}
    return {ok:false,json:async()=>({})}
  }
  const routes=privateCardRoutes({db,env:()=>env,request})
  const run=async(action,input=card,user=buyer)=>{
    const r={status(n){this.code=n;return this},json(body){this.body=body;return this},set(){}}
    await routes(action)({body:input,user},r)
    return {code:r.code,body:r.body}
  }
  return {run,calls,writes}
}
test('disabled, wrong buyer, sandbox or reopened Pix cannot charge',async()=>{
  for (const e of [{TURIVA_PRIVATE_CARD_ISSUE:'false'},{TURIVA_PRIVATE_CARD_UNTIL:'2001-01-01'}, {TURIVA_PARKING_SANDBOX:'true'},{TURIVA_PARKING_PRIVATE_PIX_ISSUE:'true'},{TURIVA_PRIVATE_CARD:'false'}]){
    const h=setup(e)
    assert.equal((await h.run('charge')).code,404)
    assert.equal(h.calls.length,0)
    assert.equal(h.writes.length,0)
  }
  const h=setup()
  assert.equal((await h.run('preview',null,{...buyer,id:'someone-else'})).code,404)
})
test('preview with issuance off checks account but cannot start a payment',async()=>{
  const h=setup({TURIVA_PRIVATE_CARD_ISSUE:'false'})
  const r=await h.run('preview')
  assert.deepEqual(r.body,{state:'disabled',amount_cents:100,currency:'BRL',installments:1,recipient_verified:true})
  assert.equal(h.calls.length,1)
  assert.equal(h.calls[0].opts.method,'GET')
  assert.equal(h.writes.length,0)
})
test('inactive or different platform recipient cannot claim, and client cannot supply amount or installments',async()=>{
  const inactive=setup({},{recipientStatus:'registration'})
  assert.equal((await inactive.run('charge')).code,503)
  assert.equal(inactive.writes.length,0)
  const other=setup({TURIVA_PRIVATE_CARD_RECIPIENT:'re_otheraccount'})
  assert.equal((await other.run('charge')).code,503)
  assert.equal(other.calls.length,0)
  const x=setup()
  for(const extra of [{amount_cents:200},{installments:2},{recipient_id:'re_other'},{cpf:'0'}]){
    assert.equal((await x.run('charge',{...card,...extra})).code,400)
  }
  assert.equal(x.calls.length,0)
})
test('concurrent requests submit one provider order, centavos fixed, only the platform receives',async()=>{
  const h=setup()
  const rs=await Promise.all([h.run('charge'),h.run('charge')])
  assert.deepEqual(rs.map(x=>x.body.state).sort(),['claimed','manual_review'])
  const posts=h.calls.filter(c=>c.opts.method==='POST')
  assert.equal(posts.length,1)
  const {url,opts}=posts[0]
  assert.equal(url,'https://api.pagar.me/core/v5/orders')
  assert.equal(opts.headers['Idempotency-Key'],'claim-key-fixture')
  const order=JSON.parse(opts.body)
  assert.equal(order.code,ref)
  assert.equal(order.items[0].amount,100)
  assert.equal(order.payments[0].credit_card.installments,1)
  assert.deepEqual(order.payments[0].split.map(({amount,recipient_id})=>[amount,recipient_id]),[[100,recipient]])
  assert.equal(h.writes.filter(x=>x.proc==='parking_record_private_card_order').length,1)
  assert.ok(!JSON.stringify(rs).includes('private'))
})
test('provider loses response and later requests cannot charge again',async()=>{
  const h=setup({},{drop:true})
  const a=await h.run('charge'), b=await h.run('charge')
  assert.deepEqual(a.body,{state:'manual_review'})
  assert.deepEqual(b.body,{state:'claimed',proof:{state:'manual_review'}})
  assert.equal(h.calls.filter(c=>c.opts.method==='POST').length,1)
})
