import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { directoryPlaces } from '../../turista/src/lib/jeriGuideSearch.mjs';
const read=path=>readFile(new URL('../../turista/src/'+path,import.meta.url),'utf8');
test('Discover retains feed and publisher entry while adding guide tab',async()=>{
 const [app,discover,feed,guide]=await Promise.all(['App.jsx','pages/DiscoverVillage.jsx','pages/Feed.jsx','pages/JeriGuide.jsx'].map(read));
 assert.match(app, /path="eventos"\s+element=\{<DiscoverVillage \/>\}/);
 assert.ok(discover.includes("params.get('novo')!=='1'"));
 assert.ok(discover.includes(':<Feed/>'));
 assert.ok(discover.includes("initialDestination={guiaLocal==='jericoacoara/'?'jeri':guiaLocal==='prea/'?'prea':'todos'}"));
 assert.ok(discover.includes("t('feedPg.guideOtherDestinations')"));
 assert.ok(feed.includes('guideQuery:searchQuery.trim().slice(0,200)'));
 assert.ok(feed.includes('<FeedPublisher'));
 assert.ok(guide.includes('useState(initialQuery.trim())'));
 assert.ok(guide.includes('directoryPlaces(destinations.data)'));
 assert.match(guide, /directory\.map\(p => <GuideLink item=\{\{ \.\.\.p, profile: true \}\}/);
 assert.match(guide, /if \(item\.external\) return <a href=\{item\.external\}/);
 assert.equal(directoryPlaces().find(p=>p.slug==='pedra-furada').link,'/destinos/pedra-furada/');
});

test('Itinerary uses the same public directory and excludes drafts and duplicate slugs', async()=>{
 const resources=await read('components/GuideResources.jsx');
 assert.ok(resources.includes('directoryPlaces(destinations)'));
 const published={slug:'enseada-teste',name:'Enseada de teste',summary:'Perfil de teste',region:'regiao',source_url:'https://example.org/fonte',is_published:true};
 const places=directoryPlaces([published,{...published,slug:'rascunho',is_published:false},{...published,slug:'pedra-furada'}]);
 assert.equal(places.filter(p=>p.slug==='pedra-furada').length,1);
 assert.equal(places.find(p=>p.slug==='enseada-teste').external,'https://conteudo.turivabrasil.com/destinos/enseada-teste/');
 assert.ok(!places.some(p=>p.slug==='rascunho'));
 assert.ok(!directoryPlaces({available:false,data:[published]}).some(p=>p.slug===published.slug));
});
