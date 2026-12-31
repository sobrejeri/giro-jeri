import test from 'node:test'
import assert from 'node:assert/strict'
import { padraoPasseio,padraoRota,locaisEfetivos,validarLocais,aceitaLocal,conferirLocal } from '../src/services/locaisServico.js'
import { filtrarPasseiosDaRegiao,filtrarRotasDaRegiao } from '../src/services/regionScope.js'
import { regioesAtendidas } from '../src/services/regioesComServico.js'
const J='10000000-0000-4000-8000-000000000001', P='10000000-0000-4000-8000-000000000002', F='10000000-0000-4000-8000-000000000003'
const tours=[{id:'t',category_id:'c',region_id:J,region_ids:[J],is_active:true}]
const routes=[{id:'r',transfer_id:'pai',origin_name:'Fortaleza',destination_name:'Jericoacoara',is_active:true}]
const base={users:[{id:'a',region_ids:[J,P],is_active:true},{id:'b',region_ids:[J,P],is_active:true}],tours,transfer_routes:routes,categories:[{id:'c',region_ids:[J]}],transfers:[{id:'pai',region_id:J,region_ids:[J]}],regions:[{id:J,is_active:true},{id:P,is_active:true},{id:F,is_active:false}],operator_service_preferences:[{operator_id:'a',entity_type:'tour',entity_id:'t',display_region_ids:[P],is_active:true},{operator_id:'a',entity_type:'transfer',entity_id:'r',display_region_ids:[P],is_active:true}]}
function banco(dados=base){return{from(t){let rows=[...(dados[t]||[])];const q={select(){return q},eq(c,v){rows=rows.filter(x=>x[c]===v);return q},in(c,v){rows=rows.filter(x=>v.includes(x[c]));return q},contains(c,v){rows=rows.filter(x=>v.every(i=>x[c]?.includes(i)));return q},maybeSingle(){return Promise.resolve({data:rows[0]||null})},then(ok){return Promise.resolve({data:rows}).then(ok)}};return q}}}
const a={id:'a',user_type:'operator'},b={id:'b',user_type:'operator'}
test('padrões por serviço substituem a categoria e nulo mantém o legado',()=>{
 assert.deepEqual(padraoPasseio(tours[0],[J]),[J]);assert.deepEqual(padraoPasseio({...tours[0],display_region_ids:[P]},[J]),[P])
 assert.deepEqual(padraoRota(routes[0],base.transfers[0]),[J]);assert.deepEqual(padraoRota({...routes[0],display_region_ids:[P]},base.transfers[0]),[P])
 assert.deepEqual(locaisEfetivos([J],[P,F],new Set([J,P])),[P])
})
test('duas agências com mesmo catálogo: personalização exclusiva vale na vitrine e PDV',async()=>{
 const db=banco()
 for(const [fn,servicos] of [[filtrarPasseiosDaRegiao,tours],[filtrarRotasDaRegiao,routes]]){
  assert.equal((await fn(db,a,servicos,new Set([J]))).length,0)
  assert.equal((await fn(db,a,servicos,new Set([P]))).length,1)
  assert.equal((await fn(db,b,servicos,new Set([P]))).length,0)
  assert.equal((await fn(db,b,servicos,new Set([J]))).length,1)
  assert.deepEqual((await fn(db,a,servicos))[0].regioes_exibicao,[P])
 }
 assert.deepEqual(routes[0].origin_name,'Fortaleza')
})
test('guardar apenas cidade ativa da agência, restaurar o padrão, rejeitar cidade alheia',async()=>{
 assert.equal(await validarLocais(banco(),null,new Set([J])),null)
 assert.deepEqual(await validarLocais(banco(),[P,P],new Set([P])),[P])
 await assert.rejects(validarLocais(banco(),[],new Set([P])))
 await assert.rejects(validarLocais(banco(),[J],new Set([P])))
 await assert.rejects(validarLocais(banco(),[F],new Set([F])))
})
test('pedido na cidade personalizada da agência; outras agências não herdam',async()=>{
 for(const [tipo,id] of [['tour','t'],['transfer','r']]){
  assert.equal(await aceitaLocal(banco(),tipo,id,P,'a'),true)
  assert.equal(await aceitaLocal(banco(),tipo,id,P,'b'),false)
  assert.equal(await aceitaLocal(banco(),tipo,id,P),true)
  assert.equal(await aceitaLocal(banco(),tipo,id,J,'a'),false)
  await assert.rejects(conferirLocal(banco(),tipo,id,F,'a'),{status:409})
 }
 const removida={...base,users:base.users.map(u=>u.id==='a'?{...u,region_ids:[J]}:u)}
 assert.equal(await aceitaLocal(banco(removida),'tour','t',P),false)
})
test('a cidade nova abre somente com agência que atende e serviço ligado',()=>{
 const op={passeiosVisiveis:new Set(['t']),rotasVisiveis:new Set(['r']),passeios:tours,rotas:[{...routes[0],transfers:base.transfers[0]}],categorias:base.categories,agencias:base.users,locaisTour:new Map([['a|t',[P]]]),locaisTransfer:new Map([['a|r',[P]]])}
 assert.deepEqual([...regioesAtendidas(op).atendidas].sort(),[J,P])
 assert.deepEqual([...regioesAtendidas({...op,desligado:id=>id==='a'}).atendidas],[J])
})
