import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gerarLojas, generateSeo, publicPosts } from './generate-feed-seo.mjs';
const id='12345678-1234-4234-8234-123456789abc';
const draft='12345678-1234-4234-8234-123456789abd';
test('only published posts with valid IDs, sanitized media and nonempty title',()=>{
  const rows=[{id,title:'Noites de Jeri',is_published:true,image_url:'javascript:alert(1)'},{id:draft,title:'Rascunho',is_published:false},{id:'../../admin',title:'Inválido',is_published:true}];
  assert.equal(publicPosts(rows).length,1);
  assert.equal(publicPosts(rows)[0].image,'');
  assert.throws(()=>publicPosts({data:[]}));
});
test('actual HTML, sitemap and robots use canonical paths and escape user content',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'turiva-seo-'));
  try{
    const origin='https://turivabrasil.com';
    const path='/descubra/publicacao/'+id+'/';
    const n=await generateSeo({dist:dir,origin,rows:[
      {id,is_published:true,title:'Noites <script>alert(1)</script>',body:'Jeri & amigos',video_url:'https://example.com/video.mp4',image_url:'https://example.com/cover.jpg'},
      {id:draft,is_published:false,title:'Rascunho privado'}
    ]});
    assert.equal(n,1);
    const html=await readFile(join(dir,path,'index.html'),'utf8');
    assert.ok(html.includes('<link rel="canonical" href="'+origin+path+'">'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('Jeri &amp; amigos'));
    assert.ok(html.includes('<video controls'));
    const sitemap=await readFile(join(dir,'sitemap.xml'),'utf8');
    assert.ok(sitemap.includes(origin+path));
    assert.ok(!sitemap.includes(draft));
    assert.ok((await readFile(join(dir,'descubra/index.html'),'utf8')).includes(origin+path));
    assert.ok((await readFile(join(dir,'robots.txt'),'utf8')).includes(origin+'/sitemap.xml'));
    await assert.rejects(access(join(dir,'descubra/publicacao',draft,'index.html')));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('public React routes receive physical entry documents without changing the app bundle',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'turiva-routes-'));
  try{
    const origin='https://turivabrasil.com';
    const appHtml='<!doctype html><html><head><title>Turiva</title><meta name="description" content="Original" /><meta property="og:url" content="https://turivabrasil.com/" /></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>';
    await generateSeo({dist:dir,origin,rows:[],appHtml});
    const sitemap=await readFile(join(dir,'sitemap.xml'),'utf8');
    for(const path of ['eventos','passeios','transfers','estacionamento','jericoacoara','prea']){
      const html=await readFile(join(dir,path,'index.html'),'utf8');
      assert.ok(html.includes('href="'+origin+'/'+path+'/"'));
      assert.ok(html.includes('src="/assets/index.js"'));
      assert.ok(!html.includes('<title>Turiva</title>'));
      assert.ok(!html.includes('content="Original"'));
      assert.equal((html.match(/name="description"/g)||[]).length,1);
      assert.ok(sitemap.includes(origin+'/'+path+'/'));
    }
    const home=await readFile(join(dir,'index.html'),'utf8');
    assert.ok(home.includes('<title>Jericoacoara: passeios, transfers e experiências | Turiva</title>'));
    assert.ok(home.includes('href="'+origin+'/"'));
    await assert.rejects(access(join(dir,'checkout/index.html')));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('production phase one excludes post snapshots and their index',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'turiva-phase1-'));
  try {
    const origin='https://turivabrasil.com';
    const appHtml='<html><head><title>Turiva</title></head><body><div id="root"></div></body></html>';
    await generateSeo({dist:dir,origin,rows:[{id,title:'Publicação',is_published:true}],appHtml,includePosts:false});
    const sitemap=await readFile(join(dir,'sitemap.xml'),'utf8');
    assert.ok(sitemap.includes(origin+'/eventos/'));
    assert.ok(!sitemap.includes('/descubra/'));
    await assert.rejects(access(join(dir,'descubra/index.html')));
    await assert.rejects(access(join(dir,'descubra/publicacao',id,'index.html')));
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('each tourist point has an independent canonical URL and visible HTML content',async()=>{
 const {guidePlaces,placePath}=await import('../packages/turista/src/lib/guidePlaces.mjs');
 const dir=await mkdtemp(join(tmpdir(),'turiva-places-'));
 try{
  const origin='https://turivabrasil.com';
  const appHtml='<html><head><title>Turiva</title></head><body><div id="root"></div></body></html>';
  await generateSeo({dist:dir,origin,rows:[],appHtml,includePosts:false});
  const sitemap=await readFile(join(dir,'sitemap.xml'),'utf8');
  assert.equal(new Set(guidePlaces.map(p=>p.slug)).size,guidePlaces.length);
  for(const p of guidePlaces){
   const path=placePath(p.slug);
   const html=await readFile(join(dir,path,'index.html'),'utf8');
   assert.ok(html.includes('<h1>'+p.name+'</h1>'));
   assert.ok(html.includes('href="'+origin+path+'"'));
   assert.ok(html.includes(p.source.replaceAll('&','&amp;')));
   assert.ok(sitemap.includes(origin+path));
   assert.ok(p.related.every(slug=>guidePlaces.some(x=>x.slug===slug)));
   const schema=JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
   assert.deepEqual([schema.name,schema.url,schema.description], [p.name,origin+path,p.summary]);
   assert.equal(schema['@type'],'TouristAttraction');
   assert.equal((html.match(/rel="canonical"/g)||[]).length,1);
   for(const section of p.sections.filter(s=>s.source)) assert.ok(html.includes(section.source.replaceAll('&','&amp;')));
  }
  const directory=await readFile(join(dir,'eventos','index.html'),'utf8');
  for(const p of guidePlaces) assert.ok(directory.includes('href="'+placePath(p.slug)+'"'));
  assert.ok(directory.includes('href="https://conteudo.turivabrasil.com/destinos/"'));
  for(const [path,region] of [['prea','prea'],['jericoacoara','jeri']]){
   const hub=await readFile(join(dir,path,'index.html'),'utf8');
   assert.ok(hub.includes('<h1>'));
   assert.ok(hub.includes('<noscript><style>#splash'));
   for(const place of guidePlaces.filter(p=>p.region===region)) assert.ok(hub.includes('href="'+placePath(place.slug)+'"'));
  }
  await assert.rejects(access(join(dir,'destinos','desconhecido','index.html')));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('cada loja recebe a própria prévia, com foto que o WhatsApp aceita',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'turiva-lojas-'));
  const appHtml='<html><head><title>Turiva</title><meta property="og:image" content="https://x/turiva.png"></head><body><div id="root"></div></body></html>';
  const lojas=[{slugs:['agencia.exemplo'],nome:'Agência <Exemplo>',texto:null,cidade:'Preá',foto:'https://cdn.test/pesada.jpg',capa:'https://cdn.test/capa.jpg'},{slugs:['../fora'],nome:'Inválida'}];
  const buscar=async(u)=>u.includes('/api/')?{ok:true,json:async()=>lojas}:{ok:true,headers:new Headers({'content-type':'image/jpeg','content-length':u.includes('pesada')?'900000':'90000'})};
  try{
    assert.equal(await gerarLojas({api:'https://api.test',origin:'https://turivabrasil.com',dist:dir,appHtml,buscar}),1);
    const html=await readFile(join(dir,'loja/agencia.exemplo/index.html'),'utf8');
    assert.match(html,/<title>Agência &lt;Exemplo&gt;<\/title>/);
    assert.match(html,/og:image" content="https:\/\/cdn\.test\/capa\.jpg"/);
    assert.ok(!html.includes('turiva.png'));
    assert.match(html,/og:url" content="https:\/\/turivabrasil\.com\/loja\/agencia\.exemplo\/"/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
