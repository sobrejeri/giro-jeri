import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buscarLocalAdminOnline, buscarLocalidadesConhecidas } from '../src/services/regionLocations.js'
import { interpretarCoordenadas } from '../../admin/src/lib/coordenadasLocal.js'

test('Barrinha de Baixo mantém o ponto local informado; não vira sede de Acaraú',async()=>{
 const [local]=buscarLocalidadesConhecidas('Barrinha de Baixo')
 assert.equal(local.name,'Barrinha de Baixo');assert.equal(local.city,'Acaraú');assert.equal(local.state,'Ceará')
 assert.equal(local.lat,-2.809706);assert.equal(local.lon,-40.357400)
 assert.equal(local.source,'localidade');assert.equal(local.code,undefined)
 const r=await buscarLocalAdminOnline('Barrinha de Baixo',{googleKey:'dummy',fetcher:()=>{throw new Error('não consulta mapa')}})
 assert.deepEqual(r.results,[local])
})
test('coordenadas copiadas do Google Maps selecionam o ponto exato sem geocodificação',()=>{
 const lat=-2.8097058144490834,lon=-40.35754455493139
 assert.deepEqual(interpretarCoordenadas(lat+', '+lon),{lat,lon})
 assert.deepEqual(interpretarCoordenadas('-2,809706; -40,357400'),{lat:-2.809706,lon:-40.3574})
 assert.deepEqual(interpretarCoordenadas('-2.8 -40.35'),{lat:-2.8,lon:-40.35})
 assert.deepEqual(interpretarCoordenadas('91, -40'),{invalid:true})
 assert.deepEqual(interpretarCoordenadas('-2, 181'),{invalid:true})
 assert.equal(interpretarCoordenadas('Barrinha de Baixo'),null)
})
const componentes=[{long_name:'Vila Exemplo',short_name:'Vila Exemplo',types:['sublocality']},{long_name:'Acaraú',short_name:'Acaraú',types:['administrative_area_level_2']},{long_name:'Ceará',short_name:'CE',types:['administrative_area_level_1']},{long_name:'Brasil',short_name:'BR',types:['country']}]
const resposta=(v)=>({ok:true,json:async()=>v})
test('Google Geocoding retorna nome da localidade, município, estado e coordenadas',async()=>{
 const r=await buscarLocalAdminOnline('Vila Exemplo',{googleKey:'fixture',geoKey:'',fetcher:async()=>resposta({status:'OK',results:[{place_id:'ok',geometry:{location:{lat:-2.8,lng:-40.35}},formatted_address:'Vila Exemplo, Acaraú - CE, Brasil',address_components:componentes}]})})
 assert.equal(r.results[0].name,'Vila Exemplo');assert.equal(r.results[0].city,'Acaraú');assert.equal(r.results[0].state,'Ceará');assert.equal(r.results[0].lat,-2.8)
})
test('resultado parcial com nome de outro local não é aceito; tenta Places',async()=>{
 let chamadas=0
 const r=await buscarLocalAdminOnline('Vila Exemplo',{googleKey:'fixture',geoKey:'',fetcher:async(url)=>{
  chamadas++
  if(String(url).includes('geocode'))return resposta({status:'OK',results:[{place_id:'ruim',partial_match:true,formatted_address:'Acaraú, CE, Brasil',geometry:{location:{lat:-2.8854,lng:-40.1207}},address_components:componentes.slice(1)}]})
  return resposta({places:[{id:'bom',displayName:{text:'Vila Exemplo'},formattedAddress:'Vila Exemplo, Acaraú - CE, Brasil',location:{latitude:-2.8,longitude:-40.35},addressComponents:componentes.map(x=>({longText:x.long_name,shortText:x.short_name,types:x.types}))}]})
 }})
 assert.equal(chamadas,2);assert.equal(r.results.length,1);assert.equal(r.results[0].place_id,'google:bom')
})
test('sem chave ou provider negado, não inventa uma localização',async()=>{
 assert.deepEqual(await buscarLocalAdminOnline('Local inexistente',{googleKey:'',geoKey:''}),{unavailable:true,results:[]})
 const r=await buscarLocalAdminOnline('Local inexistente',{googleKey:'fixture',geoKey:'',fetcher:async()=>({ok:false})})
 assert.deepEqual(r,{unavailable:true,results:[]})
})
test('formulário invalida seleção antiga, gera slug próprio e impede cadastro duplicado',()=>{
 const ui=fs.readFileSync(new URL('../../admin/src/pages/Regioes.jsx',import.meta.url),'utf8')
 const picker=fs.readFileSync(new URL('../../admin/src/components/LocationPicker.jsx',import.meta.url),'utf8')
 const route=fs.readFileSync(new URL('../src/routes/regions.js',import.meta.url),'utf8')
 assert.match(ui,/onInvalidate=\{invalidarBusca\}/);assert.match(ui,/center_latitude:'',center_longitude:''/)
 assert.match(ui,/slug:slugify\(name\)/);assert.match(ui,/disabled=\{saveMut.isPending\|\|buscaPendente\|\|regiaoExistente\|\|duplicado/)
 assert.match(picker,/interpretarCoordenadas\(val\)/);assert.match(picker,/localidade.*Localidade de referência Turiva/)
 assert.match(route,/req.user.user_type!=='admin'\|\|req.vendedor/);assert.match(route,/error\?\.code==='23505'/)
})
