import assert from 'node:assert/strict';
import {guidePlaces,placePath} from '../packages/turista/src/lib/guidePlaces.mjs';
const site='https://turivabrasil.com',api='https://conteudo.turivabrasil.com';
const expected=process.env.EXPECTED_RENDER_COMMIT;
const mode=process.env.GUIDE_DYNAMIC_MODE||'disabled';
let count=0;
async function get(url,status=200){
 const res=await fetch(url,{redirect:'follow',signal:AbortSignal.timeout(30000),headers:{'User-Agent':'Turiva-Guide-Smoke/1.0','Cache-Control':'no-cache'}});
 assert.equal(res.status,status,url);
 count++;
 console.log('OK',res.status,url);
 return {res,body:await res.text()};
}
function canonical(html,url){assert.ok(html.includes('rel="canonical" href="'+url+'"'),'Canonical: '+url);}
// Allow the existing Render deploy to finish, without altering any production data.
for(let attempt=0;attempt<24;attempt++){
 try {
  const [h,d]=await Promise.all([fetch(api+'/health',{signal:AbortSignal.timeout(10000)}),fetch(api+'/api/guide-destinations',{signal:AbortSignal.timeout(10000)})]);
  if(h.ok&&d.ok&&(await h.json()).commit===expected&&(await d.json()).available===(mode==='enabled'))break;
 }catch{}
 if(attempt===23)throw Error('Expected deployment or flag not available');
 await new Promise(resolve=>setTimeout(resolve,10000));
}
const health=JSON.parse((await get(api+'/health')).body);
assert.equal(health.status,'ok');assert.equal(health.commit,expected);assert.equal(health.rls_bypass,true);
const sitemap=(await get(site+'/sitemap.xml')).body;
for(const route of ['/jericoacoara/','/prea/','/eventos/',...guidePlaces.map(p=>placePath(p.slug))]){
 const url=site+route;
 const {body}=await get(url);canonical(body,url);
 assert.ok(sitemap.includes('<loc>'+url+'</loc>'),'Sitemap: '+route);
 assert.match(body,/<h1[ >]/i,'HTML rastreável: '+route);
}
for(const route of ['/api/guide-destinations/admin','/api/guide-content/admin','/api/guide-resources/admin/pedra-furada'])await get(api+route,401);
const resources=JSON.parse((await get(api+'/api/guide-resources/pedra-furada')).body);
assert.ok(Array.isArray(resources.media)&&Array.isArray(resources.tours));
const articles=JSON.parse((await get(api+'/api/guide-content?destination=pedra-furada')).body);
assert.ok(Array.isArray(articles.data));
assert.ok(articles.data.every(a=>a.is_published===true));
const list=JSON.parse((await get(api+'/api/guide-destinations')).body);
const missing=await get(api+'/destinos/guia-smoke-nao-existe-20261202/',404);
assert.match(missing.res.headers.get('x-robots-tag')||'',/noindex/i);
if(mode==='disabled'){
 assert.equal(list.available,false);assert.deepEqual(list.data,[]);
 await get(api+'/sitemap-destinos.xml',404);
}else{
 assert.equal(list.available,true);assert.ok(list.data.length>=1);
 const xml=(await get(api+'/sitemap-destinos.xml')).body;
 for(const place of list.data){
  assert.equal(place.is_published,true);
  const url=api+placePath(place.slug);
  const {body}=await get(url);canonical(body,url);
  assert.ok(xml.includes('<loc>'+url+'</loc>'));
  assert.ok(!guidePlaces.some(p=>p.slug===place.slug));
 }
}
console.log('SMOKE OK',count,'HTTP requests; mode:',mode,'commit:',expected);
