import test from 'node:test';
import assert from 'node:assert/strict';
import { procurarLugares, centroDaBusca, municipioPorCoordenadas } from '../src/services/placeSearch.js';
const noOnline = async () => ({ unavailable: true, results: [] });
test('municipality search survives missing providers and accentless text', async () => {
  const hits = await procurarLugares('Jijoca de Jericoacoara', { key: '', online: noOnline });
  assert.equal(hits[0].label, 'Jijoca de Jericoacoara');
  assert.match(hits[0].id, /^ibge:/);
  assert.equal(hits[0].source, 'municipios');
  assert.ok(Number.isFinite(hits[0].lat) && Number.isFinite(hits[0].lon));
  const next = await procurarLugares('sao paulo sp', { key: '', online: noOnline });
  assert.equal(next[0].label, 'São Paulo');
});
test('uses valid Google results when available and does not invoke another provider', async () => {
  const hits = await procurarLugares('Aeroporto', { key: 'fake', center: {lat:-3.7,lng:-38.5}, fetcher: async (url,opts) => {
    assert.equal(JSON.parse(opts.body).locationBias.circle.center.latitude,-3.7);
    return {ok:true,json:async()=>({suggestions:[{placePrediction:{placeId:'place',text:{text:'Aeroporto, Fortaleza'},structuredFormat:{mainText:{text:'Aeroporto'}}}}]})};
  }, online: async()=>{throw Error('must not call')} });
  assert.equal(hits[0].source,'google');
  assert.equal(hits[0].id,'place');
});
test('zero suggestions or blocked Google uses configured Geoapify and local fallback', async () => {
  for (const ok of [true,false]) {
    const hits = await procurarLugares('Fortaleza', {key:'fake',fetcher:async()=>({ok,json:async()=>({suggestions:[]})}),online:async()=>({results:[{
      place_id:'geo:1',name:'Aeroporto',lat:-3.77,lon:-38.5,city:'Fortaleza',display_name:'Aeroporto Fortaleza',source:'geoapify'}]})});
    assert.equal(hits[0].source,'geoapify');
    assert.ok(hits.some(h=>h.label==='Fortaleza'));
  }
});
test('invalid centers and query lengths are rejected without call', async () => {
  assert.deepEqual(centroDaBusca('', ''), centroDaBusca('nan','200'));
  assert.deepEqual(centroDaBusca('-3.7','-38.5'), {lat:-3.7,lng:-38.5});
  assert.deepEqual(await procurarLugares('a',{key:'fake',fetcher:async()=>{throw Error('no call')}}),[]);
});
test('reverse location uses actual provider city, not arbitrary point or Nominatim', async () => {
  const result = await municipioPorCoordenadas(-2.9,-40.3,{key:'',geoKey:'fake',fetcher:async url=>{
    assert.equal(url.hostname,'api.geoapify.com');
    return {ok:true,json:async()=>({results:[{country_code:'br',city:'Cruz',state_code:'CE'}]})};
  }});
  assert.deepEqual(result,{city:'Cruz',label:'Cruz, CE'});
  assert.equal(await municipioPorCoordenadas(100,0,{key:'fake'}),null);
});


test('Buraco Azul Caiçara e Lagun Beach são pontos reais mesmo sem API do Google e sem GPS', async()=>{
 const center={lat:-2.82,lng:-40.41};const busca=q=>procurarLugares(q,{key:'fake',center,fetcher:async()=>{throw new Error('Google indisponível')},online:noOnline});
 const buraco=await busca('buraco azul');assert.ok(buraco.some(p=>p.label==='Buraco Azul Caiçara'&&p.source==='osm'&&p.city==='Cruz'&&Math.abs(p.lat+2.854)<0.002));
 assert.ok(buraco.some(p=>p.label==='Estacionamento do Buraco Azul Caiçara'));assert.ok(buraco.every(p=>p.sublabel.includes('OpenStreetMap')));
 const lagun=await busca('lagun beach');assert.equal(lagun[0].label,'Lagun Beach Club');assert.ok(Math.abs(lagun[0].lon+40.4125)<0.002);
 assert.deepEqual(await busca('buraco azul castelhano'),[],'não inventa o ponto de Castelhano');
});
test('consulta catálogo de praias e estabelecimentos mesmo quando ambos provedores falham',async()=>{
 const hits=await procurarLugares('Barra Grande Piauí',{key:'',online:noOnline,osm:()=>[],catalogo:async()=>[{place_id:'regiao',name:'Barra Grande',city:'Cajueiro da Praia',state:'Piauí',lat:-2.91137,lon:-41.40985,source:'regiao'}]});
 assert.equal(hits[0].label,'Barra Grande');assert.equal(hits[0].lat,-2.91137);assert.equal(hits[0].source,'regiao');
});
