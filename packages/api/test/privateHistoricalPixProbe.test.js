import test from 'node:test'
import assert from 'node:assert/strict'
import {probePrivateHistoricalPix} from '../src/services/privateHistoricalPixProbe.js'

const now=Date.parse('2026-12-07T00:05:00Z')
const clock=()=>now
const point='32000000-0000-4000-8000-000000000001'
const config={TURIVA_STAGE11_PIX_READ_ONLY:'true',TURIVA_STAGE11_PIX_READ_ONLY_UNTIL:new Date(now+60_000).toISOString(),
  MP_ACCESS_TOKEN:'APP_USR-credentialFixture'}
const slot={reservation_id:point,collector_id:'9812',payment_id:'78',amount_cents:100,currency:'BRL',confirmed_at:new Date(now-60_000).toISOString()}
const fixture=(data=slot)=>({from(table){
  assert.equal(table,'parking_private_pix_pilot')
  return {select(fields){assert.ok(fields.includes('payment_id'));return this},
    eq(field,value){assert.deepEqual([field,value],['slot','r1-v1']);return this},
    maybeSingle:async()=>({data,error:null})}
}})
const pay={id:78,collector_id:9812,captured:true,live_mode:true,currency_id:'BRL',status:'approved',status_detail:'accredited',
  external_reference:'turiva-parking-pilot-v1:'+point,transaction_amount:1,transaction_amount_refunded:0,
  refunds:[],date_approved:new Date(now-60_000).toISOString(),fee_details:[],payer:{email:'do-not-publish@example.invalid'}}
test('disabled or contradictory flags do not inspect the database or provider',async()=>{
  for(const env of [{},{...config,SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED:'true'},{...config,TURIVA_TRANSFER_PIX_PILOT_ISSUE:'true'},
    {...config,TURIVA_STAGE11_PIX_READ_ONLY_UNTIL:new Date(now).toISOString()},
    {...config,TURIVA_STAGE11_PIX_READ_ONLY_UNTIL:new Date(now+20*60_000+1).toISOString()}]){
    assert.deepEqual(await probePrivateHistoricalPix({env,clock}),{state:'disabled'})
  }
})
test('the proof uses two exact GETs and outputs only safe technical fields',async()=>{
  const paths=[]
  const out=await probePrivateHistoricalPix({db:fixture(),env:config,clock,fetchFn:async(address,options)=>{
    const u=new URL(address)
    assert.equal(u.origin,'https://api.mercadopago.com'); assert.equal(options.method,'GET'); assert.equal(options.redirect,'error')
    paths.push(u.pathname)
    return Response.json(u.pathname==='/users/me'?{id:9812,site_id:'MLB'}:pay)
  }})
  assert.deepEqual(paths,['/users/me','/v1/payments/78'])
  assert.deepEqual(out,{state:'verified',accountHttp:200,paymentHttp:200,reason:null})
})
test('refused credentials stop before the payment lookup and mismatched scope never reaches the gateway',async()=>{
  let calls=0
  const fetchFn=async()=>{calls++;return Response.json({irrelevant:'do not log'},{status:401})}
  assert.deepEqual(await probePrivateHistoricalPix({db:fixture(),env:config,clock,fetchFn}),
    {state:'not_verified',accountHttp:401,reason:'lookup_unavailable'})
  assert.equal((await probePrivateHistoricalPix({db:fixture({...slot,amount_cents:101}),env:config,clock,fetchFn})).state,'sample_unavailable')
  assert.equal(calls,1)
})
