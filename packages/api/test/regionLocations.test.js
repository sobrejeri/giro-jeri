import test from 'node:test'
import assert from 'node:assert/strict'
import { buscarMunicipios, municipioPorCodigo, fusoCompativel, buscarLocalOnline, slugLocal } from '../src/services/regionLocations.js'

test('busca de municípios usa coordenadas reais e funciona sem Google',()=>{
 const [ba]=buscarMunicipios('Salvador - Bahia')
 assert.equal(ba.code,'2927408');assert.equal(ba.name,'Salvador');assert.equal(ba.uf,'BA')
 assert.equal(ba.lat,-12.9718);assert.equal(ba.lon,-38.5011);assert.equal(ba.timezone,'America/Bahia')
 assert.equal(buscarMunicipios('Jijoca de Jericoacoara')[0].code,'2307254')
 assert.equal(buscarMunicipios('Acaraú')[0].code,'2300200')
 assert.equal(buscarMunicipios('ACARAU')[0].code,'2300200')
 assert.equal(buscarMunicipios('Belém PA')[0].uf,'PA')
 assert.equal(slugLocal('São Luís'),'sao-luis')
 assert.deepEqual(buscarMunicipios('zzzz-inexistente'),[])
 assert.equal(municipioPorCodigo('9999999'),null)
})
test('não ativa automaticamente região de fuso incompatível com agenda de Fortaleza',()=>{
 assert.equal(fusoCompativel('America/Fortaleza'),true)
 assert.equal(fusoCompativel('America/Bahia'),true)
 assert.equal(fusoCompativel('America/Rio_Branco'),false)
 assert.equal(fusoCompativel('America/Noronha'),false)
 assert.equal(fusoCompativel('Fake/Zone'),false)
})
test('busca online só usa fonte configurada e valida país e coordenadas',async()=>{
 assert.deepEqual(await buscarLocalOnline('Salvador',{key:'',fetcher:()=>{throw new Error('não consultar')}}),{unavailable:true,results:[]})
 const r=await buscarLocalOnline('Praia fictícia',{key:'teste',fetcher:async()=>({ok:true,json:async()=>({results:[
  {place_id:'abc',country_code:'br',lat:-3,lon:-40,formatted:'Praia fictícia, Ceará',name:'Praia fictícia',city:'Cruz',state:'Ceará'},
  {place_id:'def',country_code:'uy',lat:-3,lon:-40,formatted:'fora'},
  {place_id:'bad',country_code:'br',lat:999,lon:0,formatted:'inválido'}
 ]})})})
 assert.equal(r.results.length,1);assert.equal(r.results[0].place_id,'geo:abc')
})
