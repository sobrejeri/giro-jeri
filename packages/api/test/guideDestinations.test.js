import test from 'node:test';
import assert from 'node:assert/strict';
import { destinationSchema,publicDestination,renderDestination,destinationUrl } from '../src/lib/guideDestination.js';
import { buildIndex,searchGuide } from '../../turista/src/lib/jeriGuideSearch.mjs';
const draft={slug:'mirante-exemplo',name:'Mirante Exemplo',municipality:'Município Exemplo',region:'regiao',type:'Mirante',summary:'Descrição de teste, não publicada.',sections:[],source_url:null,image_url:null,is_published:false};
const published={...draft,is_published:true,source_url:'https://example.org/fonte',sections:[{title:'História',text:'Texto de exemplo para teste.'},{title:'Visitação',text:'Outro texto de exemplo.'}]};
test('new destinations have stable unique slugs and editorial publication rules',()=>{
 assert.ok(destinationSchema.safeParse(draft).success);
 assert.equal(destinationSchema.safeParse({...draft,is_published:true}).success,false);
 for(const slug of ['pedra-furada','prea','../admin','a','X'])assert.equal(destinationSchema.safeParse({...draft,slug}).success,false);
 assert.ok(destinationSchema.safeParse(published).success);
 assert.equal(destinationSchema.safeParse({...published,source_url:'javascript:alert(1)'}).success,false);
});
test('drafts never render and public destination HTML escapes content',()=>{
 assert.equal(publicDestination(draft),null);
 const p=publicDestination({...published,name:'Mirante <script>',private_field:'não expor'});
 assert.equal(p.url,destinationUrl(p.slug));
 assert.equal(p.private_field,undefined);
 const html=renderDestination(p);
 assert.ok(html.includes('&lt;script&gt;'));
 assert.ok(!html.includes('<script>'));
 assert.ok(html.includes('href="'+p.url+'"'));
});
test('public dynamic profiles are searchable without draft leakage or unsafe links',()=>{
 const index=buildIndex({destinations:{data:[published,{...draft,slug:'oculto',name:'Oculto'}]}});
 const result=searchGuide(index,'Mirante Exemplo','local','todos')[0];
 assert.equal(result.external,destinationUrl(published.slug));
 assert.ok(!index.some(x=>x.id==='dynamic-place-oculto'));
});
