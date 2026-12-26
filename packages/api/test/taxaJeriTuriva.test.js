import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {prepararPedidoTaxa} from '../src/services/taxaJeri/validation.mjs'
import {taxaJeriHabilitada,avisoTaxaJeri,createTaxaJeriRouter} from '../src/routes/taxaJeri.js'
import express from 'express'
const lists=JSON.parse(readFileSync(new URL('../src/services/taxaJeri/portal-lists.json',import.meta.url)))
const valid={arrival:'2027-01-02',departure:'2027-01-05',consent:true,shared:{countryId:'76',state:'CE',city:lists.cities.CE[0],streetType:'RUA',street:'FICTICIA',number:'1',hotelId:'0',hotelOther:'HOTEL TESTE',phone:'00000000000'},travelers:[{name:'PESSOA TESTE',birth:'1990-01-01',docType:'PASSAPORTE',docNumber:'TESTE1234'}]}
const prep=(d=valid)=>prepararPedidoTaxa(d,lists,'5588999990000',Date.parse('2026-12-26T15:00:00Z'))
test('only explicit HML flag activates module',()=>{assert.equal(taxaJeriHabilitada({}),false);assert.equal(taxaJeriHabilitada({TAXA_JERI_HOMOLOGACAO:'true'}),true)})
test('server decides value and verified WhatsApp',()=>{const r=prep();assert.equal(r.total,4150);assert.equal(r.visitors[0].phone,'5588999990000')})
test('rejects invalid dates, duplicate docs, no consent and renewal exceeding 10 days',()=>{for(const d of [{...valid,arrival:'2027-02-30'},{...valid,departure:'2027-01-20'},{...valid,consent:false},{...valid,travelers:[valid.travelers[0],valid.travelers[0]]}])assert.ok(prep(d).error)})
test('possible exemption does not open paid guide',()=>{assert.equal(prep({...valid,travelers:[{...valid.travelers[0],birth:'2020-01-01'}]}).exemptOnly,true)})
test('notice is explicit simulation',()=>{assert.match(avisoTaxaJeri('voucher','abc'),/TESTE/);assert.match(avisoTaxaJeri('voucher','abc'),/Sem validade fiscal e sem cobrança/)})
test('disabled endpoint has no access to DB',async()=>{const app=express();app.use('/api/taxa-jeri',createTaxaJeriRouter({db:{rpc(){throw Error('unexpected DB')}},authenticate:()=>{throw Error('unexpected auth')},requireAdmin:()=>{},enabled:false}));const srv=app.listen(0);try{const r=await fetch('http://127.0.0.1:'+srv.address().port+'/api/taxa-jeri/config');assert.equal(r.status,404)}finally{srv.close()}})

import {simularEnvioTaxa} from '../src/services/taxaJeri/noticeMock.js'
test('uses the Turiva WhatsApp sender contract only with mock transport',async()=>{
 const result=await simularEnvioTaxa(avisoTaxaJeri('boleto','test'))
 assert.equal(result.mode,'simulated');assert.equal(result.accepted,true)
 assert.match(result.message,/TESTE/)
})

test('all demo endpoints reject visitors, tourists and operators before DB access',async()=>{
 let queries=0
 const app=express()
 app.use(express.json())
 app.use('/api/taxa-jeri',createTaxaJeriRouter({
   db:{rpc(){queries++;throw Error('unexpected DB')},from(){queries++;throw Error('unexpected DB')}},
   authenticate(req,res,next){const type=req.get('x-test-role');if(!type)return res.status(401).end();req.user={user_type:type};next()},
   requireAdmin(req,res,next){if(req.user.user_type!=='admin')return res.status(403).end();next()},
   enabled:true
 }))
 const srv=app.listen(0)
 try{
   const base='http://127.0.0.1:'+srv.address().port+'/api/taxa-jeri'
   for(const role of [null,'tourist','operator'])for(const [method,path] of [['GET','/config'],['GET','/me'],['POST','/me/whatsapp/request'],['POST','/me/whatsapp/verify'],['GET','/pedidos'],['POST','/pedidos'],['GET','/documentos/id/boleto'],['GET','/admin/pedidos'],['POST','/admin/pedidos/id/simular-boleto']]){
     const res=await fetch(base+path,{method,headers:role?{'x-test-role':role}:{}})
     assert.equal(res.status,role?403:401)
   }
   const cfg=await fetch(base+'/config',{headers:{'x-test-role':'admin'}})
   assert.equal(cfg.status,200);assert.equal((await cfg.json()).officialEmission,false)
   assert.equal(queries,0)
 }finally{srv.close()}
})

test('Admin OTP explicitly requested and bound to profile number; no automated notice',async()=>{
 const app=express();app.use(express.json());let verified=false,requests=0
 app.use('/api/taxa-jeri',createTaxaJeriRouter({
   db:{async rpc(name){assert.equal(name,'turiva_taxa_hml_contact');return {data:{phone:'5588999990001',verified}}}},
   authenticate(req,res,next){req.user={id:'admin',user_type:'admin'};next()},requireAdmin(req,res,next){next()},
   enabled:true,otpProvider:async()=>({requestOtp:async op=>{requests++;assert.equal(op.destination,'+5588999990001');return {delivered:true,retry_after:60}},verifyOtp:async op=>{assert.equal(op.destination,'+5588999990001');assert.equal(op.skipProfileVerification,true);verified=op.code==='123456';return {ok:verified}}})
 }))
 const srv=app.listen(0)
 try{const base='http://127.0.0.1:'+srv.address().port+'/api/taxa-jeri/me';
   assert.equal((await (await fetch(base)).json()).verified,false);assert.equal(requests,0)
   assert.equal((await fetch(base+'/whatsapp/request',{method:'POST'})).status,200);assert.equal(requests,1)
   const r=await fetch(base+'/whatsapp/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:'123456'})})
   assert.equal(r.status,200);assert.equal((await r.json()).verified,true)
 }finally{srv.close()}
})

test('documentos em português claro, sempre como demonstração, e avisos disponíveis para conferência',async()=>{
 const pedido='96179946-38c6-42fe-bd77-953e9c6d03a1',job={id:'10000000-0000-4000-8000-000000000001',name:'CLIENTE TESTE',start:'2026-12-26',end:'2026-12-30',stage:'generate'}
 const app=express();app.use(express.json());let notices=[],docs
 app.use('/api/taxa-jeri',createTaxaJeriRouter({
   db:{async rpc(name,args){if(name==='turiva_taxa_hml_list')return {data:[{id:pedido,snapshot:{},jobs:[job],notices}]};docs=args.p_documents;notices=[...notices,args.p_kind];job.stage=args.p_kind==='boleto'?'payment':'done';return {data:{}}}},
   authenticate(req,res,next){req.user={id:'admin',user_type:'admin'};next()},requireAdmin(req,res,next){next()},enabled:true,
   otpProvider:async()=>({requestOtp:async()=>{throw Object.assign(new Error('x'),{status:429,retry_after:41})}})
 }))
 const srv=app.listen(0)
 try{const base='http://127.0.0.1:'+srv.address().port+'/api/taxa-jeri/admin/pedidos'
   assert.deepEqual((await (await fetch(base)).json()).orders[0].mensagens,[])
   for(const [acao,titulo,alerta] of [['simular-boleto','GUIA','PAGAR'],['simular-baixa','VOUCHER','APRESENTAR']]){
     assert.equal((await fetch(base+'/'+pedido+'/'+acao,{method:'POST'})).status,200)
     const pdf=Buffer.from(docs[0].content,'base64').toString('latin1')
     for(const texto of ['SEM VALIDADE OFICIAL',titulo,alerta,'CLIENTE TESTE','26/12/2026','30/12/2026','5 dias','R$ 41,50','comprovante municipal'])assert.ok(pdf.includes(texto),acao+': '+texto)
     assert.ok(!pdf.includes('2026-12-26'),'data no formato brasileiro');assert.ok(docs[0].content.length<=300000,'cabe no limite do banco')
     assert.equal((await fetch(base+'/'+pedido+'/'+acao,{method:'POST'})).status,409)
   }
   const {mensagens}=(await (await fetch(base)).json()).orders[0]
   assert.deepEqual(mensagens.map(m=>m.tipo),['boleto','voucher']);assert.match(mensagens[1].texto,/TESTE\nSeu voucher de demonstração está pronto/)
 }finally{srv.close()}
})
