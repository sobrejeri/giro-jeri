import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { assertParkingSandbox, parkingSandboxProblems } from '../src/lib/parkingSandbox.js'

const ref='abcdefghijklmnopqrst'
const cfg={
  TURIVA_PARKING_SANDBOX:'true',
  TURIVA_SANDBOX_SUPABASE_REF:ref,
  SUPABASE_URL:'https://'+ref+'.supabase.co',
  SUPABASE_ANON_KEY:'sb_publishable_fixture',
  SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fixture',
  TURIVA_SANDBOX_APP_ORIGIN:'https://turiva-staging-app.example.invalid',
  TURIVA_SANDBOX_API_ORIGIN:'https://turiva-staging-api.example.invalid',
  TURISTA_URL:'https://turiva-staging-app.example.invalid',
  API_BASE_URL:'https://turiva-staging-api.example.invalid',
  PAGARME_API_KEY:'sk_test_sandbox_fixture',
  PAGARME_PUBLIC_KEY:'pk_test_sandbox_fixture',
  MERCADO_PAGO_ACCESS_TOKEN:'TEST-sandbox-fixture',
  MERCADO_PAGO_WEBHOOK_SECRET:'fake-signature-key',
}

test('homologação falha com hosts, chaves, assinatura ou notificações inadequados e não mostra segredos',()=>{
  assert.deepEqual(parkingSandboxProblems(cfg),[])
  assert.equal(assertParkingSandbox(cfg),true)
  assert.equal(assertParkingSandbox({}),false)
  assert.equal(assertParkingSandbox({TURIVA_PARKING_SANDBOX:'false'}),false)
  assert.throws(()=>assertParkingSandbox({...cfg,TURIVA_PARKING_SANDBOX:'TRUE'}),/TURIVA_PARKING_SANDBOX/)
  const capture=parkingSandboxProblems({...cfg,
    PAGARME_API_KEY:'sk_real_fixture_do_not_show',
    PAGARME_PUBLIC_KEY:'pk_real_fixture_do_not_show',
    MP_ACCESS_TOKEN:'APP_USR-FIXTURE',
    TURIVA_SANDBOX_SUPABASE_REF:'poqiioyadddbuxcohwjy',
    SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co',
    RENDER_SERVICE_ID:'srv-d7jnvqiqqhas738iu8ig',
    RENDER_EXTERNAL_URL:'https://turivabrasil.com',
    CORS_ORIGINS:'https://turivabrasil.com',
    SUPABASE_SERVICE_ROLE_KEY:'sb_publishable_fixture',
    MERCADO_PAGO_WEBHOOK_SECRET:'',
    BREVO_API_KEY:'fake-mail-credential',
    ZAPI_INSTANCE_TOKEN:'fake-whatsapp-credential',
  }).join('\n')
  for(const field of ['PAGARME_API_KEY','PAGARME_PUBLIC_KEY','MERCADO_PAGO_ACCESS_TOKEN','MERCADO_PAGO_WEBHOOK_SECRET',
    'TURIVA_SANDBOX_SUPABASE_REF','RENDER_SERVICE','RENDER_EXTERNAL_URL','CORS_ORIGINS',
    'SUPABASE_SERVICE_ROLE_KEY','BREVO_API_KEY','ZAPI_INSTANCE_TOKEN']){
    assert.match(capture,new RegExp(field))
  }
  assert.doesNotMatch(capture,/fixture_do_not_show|fake-mail-credential|fake-whatsapp-credential|APP_USR-FIXTURE/)
})

test('o ambiente isolado não inicia junto do piloto de pagamento real',()=>{
  assert.throws(()=>assertParkingSandbox({...cfg,TURIVA_PARKING_PRIVATE_PILOT:'true'}),/TURIVA_PARKING_PRIVATE_PILOT/)
  assert.throws(()=>assertParkingSandbox({...cfg,TURIVA_PARKING_PRIVATE_PILOT:'TRUE'}),/TURIVA_PARKING_PRIVATE_PILOT/)
  assert.equal(assertParkingSandbox({...cfg,TURIVA_PARKING_PRIVATE_PILOT:'false'}),true)
})

test('modo somente leitura recusa credenciais de provedores e exige uma opção válida',()=>{
  const off={...cfg,TURIVA_PARKING_SANDBOX_READ_ONLY:'true',PAGARME_API_KEY:'',
    PAGARME_PUBLIC_KEY:'',MERCADO_PAGO_ACCESS_TOKEN:'',MERCADO_PAGO_WEBHOOK_SECRET:''}
  assert.equal(assertParkingSandbox(off),true)
  assert.throws(()=>assertParkingSandbox({...off,MP_ACCESS_TOKEN:'TEST-fixture'}),/MP_ACCESS_TOKEN/)
  assert.throws(()=>assertParkingSandbox({...off,PAGARME_PUBLIC_KEY:'pk_test_fixture'}),/PAGARME_PUBLIC_KEY/)
  assert.throws(()=>assertParkingSandbox({...cfg,TURIVA_PARKING_SANDBOX_READ_ONLY:'TRUE'}),/TURIVA_PARKING_SANDBOX_READ_ONLY/)
})

test('API do sandbox ignora chave do banco e bloqueia repasse, cadastro e disparos',async()=>{
  const previous=Object.fromEntries(Object.keys(cfg).map(k=>[k,process.env[k]]))
  Object.assign(process.env,cfg)
  const nativeFetch=globalThis.fetch
  const visits=[]
  globalThis.fetch=async (resource,init)=>{
    const url=new URL(new Request(resource,init).url)
    visits.push(url.origin)
    assert.equal(url.origin,cfg.SUPABASE_URL)
    assert.equal(url.pathname,'/rest/v1/system_settings')
    return Response.json([
      {setting_key:'payment_pagarme_api_key',setting_value:'sk_live_never_used_fixture'},
      {setting_key:'payment_pagarme_public_key',setting_value:'pk_live_never_used_fixture'},
      {setting_key:'marketing_ga4_id',setting_value:'G-live-dont-send'},
    ])
  }
  let server
  try {
    const {default:app}=await import('../src/index.js')
    const {chaveDoPagarme,getOperatorMp}=await import('../src/routes/payments.js')
    assert.equal(chaveDoPagarme({payment_pagarme_api_key:'sk_live_never_used_fixture'}),cfg.PAGARME_API_KEY)
    assert.equal(await getOperatorMp('fixture-existing-seller'),null,'stage cannot load another seller token')
    server=app.listen(0,'127.0.0.1')
    await once(server,'listening')
    const root='http://127.0.0.1:'+server.address().port
    for(const path of ['/api/auth/register','/api/admin/payouts/pay-all','/api/notifications/test-push',
      '/api/payments/intent','/api/parking/admin/lots','/api/payments/webhook/pagarme']) {
      const r=await nativeFetch(root+path,{method:'POST'})
      assert.equal(r.status,404,path)
      assert.deepEqual(await r.json(),{error:'Rota indisponível neste ambiente de teste.'})
    }
    assert.equal(visits.length,0)
    assert.equal((await nativeFetch(root+'/api/parking/reservations')).status,401,'test route keeps normal authentication')
    const settings=await (await nativeFetch(root+'/api/settings/public')).json()
    assert.equal(settings.payment_pagarme_public_key,cfg.PAGARME_PUBLIC_KEY)
    assert.equal(settings.payment_card_acquirers,'pagarme')
    assert.doesNotMatch(JSON.stringify(settings),/sk_|pk_live|marketing_/)
    assert.equal(visits.length,1)
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve))
    globalThis.fetch=nativeFetch
    for(const [k,v] of Object.entries(previous)) v===undefined?delete process.env[k]:process.env[k]=v
  }
})
