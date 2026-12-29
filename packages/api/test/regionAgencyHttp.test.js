import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import express from 'express'
process.env.SUPABASE_URL='http://127.0.0.1:1'
process.env.SUPABASE_SERVICE_ROLE_KEY='local-fixture-only'
const {supabase}=await import('../src/supabase.js')
const {regionsRouter}=await import('../src/routes/regions.js')
const agencia='10000000-0000-4000-8000-000000000001', existente='10000000-0000-4000-8000-000000000002'
test('busca real de municípios e ativação identificada pela conta; não confia nos dados do navegador',async t=>{
 let role='operator',calls=[]
 supabase.auth.getUser=async()=>({data:{user:{id:'auth-fixture'}}})
 supabase.from=(table)=>{
  const b={select(){return this},eq(){return this},order(){return this},
   async single(){return {data:{id:agencia,user_type:role,is_active:true,region_ids:[existente]}}},
   async maybeSingle(){return {data:null}},
   then(resolve,reject){return Promise.resolve({data:table==='regions'?[{id:existente,name:'Jericoacoara',slug:'jericoacoara',city:'Jijoca de Jericoacoara',state:'Ceará',center_latitude:-2.79,center_longitude:-40.51,timezone:'America/Fortaleza',service_radius_km:20}]:[]}).then(resolve,reject)}
  };return b
 }
 supabase.rpc=async(n,args)=>{calls.push({n,args});return {data:{estado:'ok',id:existente,name:'Salvador',novo:true}}}
 const app=express();app.use(express.json());app.use('/api/regions',regionsRouter)
 app.use((err,_req,res,_next)=>res.status(500).json({error:err.message}))
 const server=app.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 const base='http://127.0.0.1:'+server.address().port+'/api/regions'
 const call=(url,body,auth=true,method=body?'POST':'GET')=>fetch(base+url,{method,headers:{...(auth?{Authorization:'Bearer fixture'}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})})
 const s=await call('/locations?q=Salvador%20Bahia')
 assert.equal(s.status,200);const first=(await s.json()).results[0];assert.equal(first.code,'2927408');assert.equal(first.lat,-12.9718)
 const j=await call('/locations?q=Jericoacoara');assert.equal((await j.json()).results[0].region_id,existente)
 assert.equal((await call('/mine',null,false)).status,401)
 role='tourist';assert.equal((await call('/mine',{municipio_id:'2927408',raio_km:50})).status,403)
 role='admin';assert.equal((await call('/mine',{municipio_id:'2927408',raio_km:50})).status,403)
 role='operator'
 assert.equal((await call('/mine',{municipio_id:'nope',raio_km:50})).status,400)
 assert.equal((await call('/mine',{municipio_id:'2927408',raio_km:251})).status,400)
 assert.equal((await call('/mine',{municipio_id:'1200401',raio_km:50})).status,409)
 assert.equal(calls.length,0)
 const r=await call('/mine',{municipio_id:'2927408',raio_km:50,lat:77,longitude:0,p_agencia:'other',name:'invented'})
 assert.equal(r.status,200);assert.equal(calls[0].n,'turiva_regiao_agencia')
 assert.equal(calls[0].args.p_agencia,agencia);assert.equal(calls[0].args.p_nome,'Salvador');assert.equal(calls[0].args.p_lat,-12.9718)
 assert.equal(calls[0].args.p_timezone,'America/Bahia')
 assert.equal((await call('/mine',{region_id:existente})).status,200)
 assert.equal(calls[1].args.p_regiao,existente)
 assert.equal((await call('/mine',{region_ids:[existente],p_agencia:'fraud'},true,'PUT')).status,200)
 assert.equal(calls[2].n,'turiva_definir_regioes_agencia');assert.equal(calls[2].args.p_agencia,agencia)
 assert.deepEqual(calls[2].args.p_regioes,[existente])
 assert.equal((await call('/mine',{region_ids:['invalid']},true,'PUT')).status,400)
})

test('novos serviços herdam locais ativos por padrão e aceitam seleção limitada à agência',async()=>{
 const {regioesDaAgencia}=await import('../src/routes/agencyServices.js')
 const another='10000000-0000-4000-8000-000000000003'
 const disabled='10000000-0000-4000-8000-000000000004'
 let ids=[existente,another,disabled,existente]
 const mock={from(table){return {select(){return this},eq(){return this},in(){return this},async maybeSingle(){return {data:{region_ids:ids}}},then(resolve,reject){return Promise.resolve({data:[{id:another},{id:existente}]}).then(resolve,reject)}}}}
 assert.deepEqual(await regioesDaAgencia(agencia,mock),[existente,another])
 ids=[]
 assert.deepEqual(await regioesDaAgencia(agencia,mock),[])
 const {readFile}=await import('node:fs/promises')
 const api=await readFile(new URL('../src/routes/agencyCatalog.js',import.meta.url),'utf8')
 const ui=await readFile(new URL('../../operador/src/components/catalogo/formularios.jsx',import.meta.url),'utf8')
 assert.match(api,/criar\('tours', \{ id, \.\.\.regiao,/)
 assert.match(api,/regioesSelecionadas\(await regioesDaAgencia\(req.user.id\), f.region_ids\)/)
 assert.match(api,/criar\('transfers', \{ id: idPai, \.\.\.regiao,/)
 assert.match(ui,/Cidades de atendimento deste serviço/)
 assert.match(api,/criar\('vehicles', \{ id, region_id, region_ids,/)
 assert.match(ui,/O serviço recebe automaticamente os locais salvos pela agência/)
})

test('catálogo de expansão não aparece ao turista até existir serviço na região; equipe só vê seus locais',async t=>{
 const legado={id:existente,name:'Jericoacoara',is_active:true,catalog_only:false}
 const litoral={id:'10000000-0000-4000-8000-000000000005',name:'Salvador',state:'Bahia',is_active:true,catalog_only:true}
 const noronha={id:'10000000-0000-4000-8000-000000000006',name:'Fernando de Noronha',state:'Pernambuco',timezone:'America/Noronha',is_active:false,catalog_only:true}
 let role='operator',visiveis=[]
 supabase.auth.getUser=async()=>({data:{user:{id:'auth-fixture'}}})
 supabase.from=(table)=>{
  let all=false
  return {select(){return this},eq(k){if(k==='is_active')all=true;return this},order(){return this},async single(){return {data:{id:agencia,user_type:role,is_active:true}}},async maybeSingle(){return {data:{region_ids:[litoral.id]}}},then(resolve,reject){return Promise.resolve({data:table==='regions'?[legado,litoral,...(all?[]:[noronha])]:[]}).then(resolve,reject)}}
 }
 supabase.rpc=async n=>{assert.equal(n,'turiva_regioes_litoral_vitrine');return {data:visiveis}}
 const app=express();app.use('/api/regions',regionsRouter)
 const server=app.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 const url='http://127.0.0.1:'+server.address().port+'/api/regions'
 const auth={headers:{Authorization:'Bearer fixture'}}
 assert.deepEqual((await (await fetch(url)).json()).map(r=>r.id),[legado.id])
 visiveis=[{region_id:litoral.id}]
 assert.deepEqual((await (await fetch(url)).json()).map(r=>r.id),[legado.id,litoral.id])
 assert.equal((await fetch(url+'/catalog')).status,401)
 assert.deepEqual((await (await fetch(url+'/catalog',auth)).json()).map(r=>r.id),[litoral.id])
 role='admin'
 assert.deepEqual((await (await fetch(url+'/catalog',auth)).json()).map(r=>r.id),[legado.id,litoral.id])
 role='operator'
 const mine=await (await fetch(url+'/mine',auth)).json()
 assert.equal(mine.regioes.find(r=>r.id===noronha.id).ativavel,false)
 assert.equal(mine.regioes.find(r=>r.id===litoral.id).ativavel,true)
})
