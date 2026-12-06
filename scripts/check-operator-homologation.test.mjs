import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkOperatorHomologation,operatorHomologationOrigin,requiredCapabilities} from './check-operator-homologation.mjs'
const origin='https://turiva-operador-homologacao.onrender.com'
const ready={status:'ok',environment:'operator-sandbox',isolated_database:true,
  payment_mode:'simulated',notifications_enabled:false,capabilities:requiredCapabilities}
const fake=(body,code=200)=>async()=>new Response(JSON.stringify(body),{status:code})
test('live production and non-Render origins are never eligible',()=>{
  for(const input of ['https://turivabrasil.com','https://giro-jeri-api.onrender.com','http://turiva-operador-homologacao.onrender.com',
    origin+'/api',origin+'/?auth=unsafe','https://attacker.invalid@turiva-operador-homologacao.onrender.com','https://evil-turiva-operador-homologacao.onrender.com'])
    assert.throws(()=>operatorHomologationOrigin(input),/homologação/)
})
test('parking health remains distinct from operator readiness',async()=>{
  const r=await checkOperatorHomologation(origin,fake({status:'ok',environment:'parking-sandbox'}))
  assert.deepEqual(r,{ready:false,endpoint:origin+'/health',reason:'parking_only',environment:'parking-sandbox'})
})
test('HTTP, incomplete isolation, live side effects and missing inventory fail closed',async()=>{
  for(const [body,status,reason] of [[ready,503,'health_unavailable'],[{...ready,environment:'unknown'},200,'environment_not_verified'],
    [{...ready,isolated_database:false},200,'isolated_database_not_verified'],[{...ready,payment_mode:'live'},200,'side_effects_not_disabled'],
    [{...ready,notifications_enabled:true},200,'side_effects_not_disabled'],[{...ready,capabilities:[]},200,'operator_capabilities_missing']]){
    const result=await checkOperatorHomologation(origin,fake(body,status))
    assert.equal(result.ready,false);assert.equal(result.reason,reason)
  }
})
test('only one safe GET is sent and no redirect or credential can cross origin',async()=>{
  let calls=0
  const r=await checkOperatorHomologation(origin,async(url,opts)=>{
    calls++
    assert.equal(url,origin+'/health')
    assert.equal(opts.method,'GET')
    assert.equal(opts.redirect,'error')
    assert.deepEqual(opts.headers,{Accept:'application/json'})
    return fake(ready)()
  })
  assert.equal(calls,1)
  assert.equal(r.ready,true)
  const redirect=await checkOperatorHomologation(origin,async()=>new Response(null,{status:307,headers:{location:'https://turivabrasil.com'}}))
  assert.equal(redirect.ready,false)
})
