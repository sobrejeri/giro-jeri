import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {telefoneAvisoPagamento,enviarTextoPagamento,registrarAvisoPagamento} from '../src/services/avisoPagamentoWhatsapp.js'
const admin='00000000-0000-4000-8000-000000000001', contato='00000000-0000-4000-8000-000000000002', cliente='00000000-0000-4000-8000-000000000003', terceiro='00000000-0000-4000-8000-000000000004'
const exemplo='5588999990000', normalizar=v=>String(v??'').replace(/\D/g,'')
const env={TURIVA_COTACAO_WHATSAPP_ADMIN_ID:admin,TURIVA_COTACAO_WHATSAPP_CONTATO_ID:contato,TURIVA_COTACAO_WHATSAPP_CONTATO_HASH:createHash('sha256').update(exemplo).digest('hex')}
function fakeDb(rows, recorded=[]) {return {from(table){const filters=[];let updates;return {select(){return this},eq(k,v){filters.push([k,v]);return this},maybeSingle(){return {data:rows.find(r=>filters.every(([k,v])=>r[k]===v))||null,error:null}},update(v){updates=v;return this},then(ok){recorded.push({table,filters,updates});return Promise.resolve(ok({error:null}))}}}}}
const rows=[{id:admin,user_type:'admin',is_active:true},{id:contato,user_type:'tourist',is_active:true,phone_verified:true,phone_e164:'+'+exemplo},{id:cliente,user_type:'tourist',is_active:true,phone_e164:'+5588999990001',phone:'5588999990002'},{id:terceiro,user_type:'admin',is_active:true}]
test('cliente usa telefone canônico e administrador exato usa apenas contato de avisos verificado',async()=>{
  const db=fakeDb(rows)
  assert.equal(await telefoneAvisoPagamento(db,cliente,{normalizar,env}), '5588999990001')
  assert.equal(await telefoneAvisoPagamento(db,admin,{normalizar,env,operador:true}), exemplo)
  assert.equal(await telefoneAvisoPagamento(db,admin,{normalizar,env}), null)
  assert.equal(await telefoneAvisoPagamento(db,terceiro,{normalizar,env,operador:true}),null)
})
test('contato desativado, não verificado ou hash trocado falha de forma segura',async()=>{
  assert.equal(await telefoneAvisoPagamento(fakeDb(rows.map(r=>r.id===contato?{...r,phone_verified:false}:r)),admin,{normalizar,env,operador:true}),null)
  assert.equal(await telefoneAvisoPagamento(fakeDb(rows.map(r=>r.id===contato?{...r,is_active:false}:r)),admin,{normalizar,env,operador:true}),null)
  assert.equal(await telefoneAvisoPagamento(fakeDb(rows),admin,{normalizar,env:{...env,TURIVA_COTACAO_WHATSAPP_CONTATO_HASH:'a'.repeat(64)},operador:true}),null)
})
const params={phone:exemplo,message:'TESTE FICTÍCIO',base:'https://example.invalid',instance:'local',token:'teste-local',clientToken:'teste-local'}
test('texto simples usa send-text; aceita ID sem declarar entrega',async()=>{
  let chamadas=0
  const r=await enviarTextoPagamento({...params,fetchImpl:async(url,opts)=>{chamadas++;assert.ok(url.endsWith('/send-text'));assert.deepEqual(JSON.parse(opts.body),{phone:exemplo,message:'TESTE FICTÍCIO'});return {ok:true,status:200,json:async()=>({messageId:'abc123',zaapId:'xyz987',body:'nao registrar'})}}})
  assert.deepEqual(r,{accepted:true,http_status:200,message_id:'abc123',zaap_id:'xyz987'})
  assert.equal(chamadas,1)
  assert.equal('delivered' in r,false)
})
test('recusa, resposta ambígua e rede não repetem nem vazam corpo ou token',async()=>{
  let n=0
  const res=await enviarTextoPagamento({...params,fetchImpl:async()=>{n++;return {ok:false,status:400,json:async()=>({error:'segredo proibido'})}}})
  assert.deepEqual(res,{accepted:false,http_status:400,reason:'provedor_recusou'})
  assert.equal(n,1)
  const a=await enviarTextoPagamento({...params,fetchImpl:async()=>({ok:true,status:200,json:async()=>({foo:'bar'})})})
  assert.equal(a.reason,'resposta_sem_id')
  const b=await enviarTextoPagamento({...params,fetchImpl:async()=>{throw Error('url-token-secreto')}})
  assert.deepEqual(b,{accepted:false,reason:'falha_rede'})
})
test('sem contato ou credenciais não chama provedor',async()=>{
  const fetchImpl=async()=>{throw Error('não deveria enviar')}
  assert.deepEqual(await enviarTextoPagamento({...params,phone:null,fetchImpl}),{accepted:false,reason:'sem_contato'})
  assert.deepEqual(await enviarTextoPagamento({...params,token:null,fetchImpl}),{accepted:false,reason:'sem_configuracao'})
})
test('registro fica só na notificação interna da reserva e destinatário exatos',async()=>{
 const recorded=[]
 await registrarAvisoPagamento(fakeDb([],recorded),{bookingId:'reserva-ficticia',userId:cliente,templateKey:'payment_confirmed',resultado:{accepted:true,message_id:'abc123'}})
 assert.equal(recorded.length,1);assert.equal(recorded[0].table,'notifications')
 assert.deepEqual(recorded[0].filters,[['booking_id','reserva-ficticia'],['user_id',cliente],['template_key','payment_confirmed'],['channel','internal']])
 assert.equal(recorded[0].updates.provider_response.whatsapp.accepted,true)
 assert.equal('send_status' in recorded[0].updates,false)
})
