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

