import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createPublicSeoRouter,renderPublicPost,publicPostUrl } from '../src/routes/publicSeo.js';
const id='12345678-1234-4234-8234-123456789abc';
const hidden='12345678-1234-4234-8234-123456789abd';
const post={id,title:'Noites de Jeri',body:'Bares e novidades',created_at:'2026-12-02T10:00:00Z',updated_at:'2026-12-02T11:00:00Z',image_url:'https://example.com/cover.jpg',video_url:'https://example.com/video.mp4',is_published:true};
function fakeDb(rows){
  return {from(table){
    assert.equal(table,'feed_posts');
    let list=rows;
    const q={select(fields){assert.ok(!fields.includes('*'));return q;},eq(k,v){list=list.filter(p=>p[k]===v);return q;},gt(k,v){list=list.filter(p=>p[k]>v);return q;},order(k){list=[...list].sort((a,b)=>a[k].localeCompare(b[k]));return q;},limit(n){list=list.slice(0,n);return q;},maybeSingle(){return Promise.resolve({data:list[0]??null,error:null});},then(resolve,reject){return Promise.resolve({data:list,error:null}).then(resolve,reject);}};
    return q;
  }};
}
test('HTML escapes untrusted fields, keeps canonical URL, and emits video schema only with valid required fields',()=>{
  const html=renderPublicPost({...post,title:'Noites </script><script>alert(1)</script>',body:'<img onerror=alert(1)> & Jeri'});
  assert.ok(html.includes('https://conteudo.turivabrasil.com/descubra/publicacao/'+id));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('VideoObject'));
  assert.ok(html.includes('<video controls'));
  assert.ok(!renderPublicPost({...post,image_url:'javascript:alert(1)'}).includes('VideoObject'));
});
test('live routes enforce published status, changes and removal, and leave unrelated API headers alone',async()=>{
  const rows=[{...post},{...post,id:hidden,is_published:false,title:'Rascunho privado'}];
  const app=express();
  app.use(createPublicSeoRouter(fakeDb(rows)));
  app.get('/health',(_req,res)=>res.json({ok:true}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  try {
    const base='http://127.0.0.1:'+server.address().port;
    const url=base+'/descubra/publicacao/'+id;
    let res=await fetch(url);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal(res.headers.get('x-robots-tag'),'noindex');
    assert.ok((await res.text()).includes('Noites de Jeri'));
    assert.equal((await fetch(base+'/descubra/publicacao/'+hidden)).status,404);
    assert.equal((await fetch(base+'/descubra/publicacao/invalido')).status,404);
    rows[0].title='Título editado';
    assert.ok((await (await fetch(url)).text()).includes('Título editado'));
    let xml=await (await fetch(base+'/sitemap-publicacoes.xml')).text();
    assert.ok(xml.includes(id));
    assert.ok(!xml.includes(hidden));
    rows[0].is_published=false;
    assert.equal((await fetch(url)).status,404);
    xml=await (await fetch(base+'/sitemap-publicacoes.xml')).text();
    assert.ok(!xml.includes(id));
    assert.equal((await fetch(base+'/health')).headers.get('x-robots-tag'),null);
  }finally{
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.();});
  }
});

test('public URL is gated until deployment and DNS verification',()=>{
  const old=process.env.PUBLIC_SEO_ENABLED;
  try{
    delete process.env.PUBLIC_SEO_ENABLED;
    assert.equal(publicPostUrl(id),null);
    process.env.PUBLIC_SEO_ENABLED='true';
    assert.equal(publicPostUrl(id),'https://conteudo.turivabrasil.com/descubra/publicacao/'+id);
    assert.equal(publicPostUrl('invalid'),null);
  }finally{
    if(old===undefined) delete process.env.PUBLIC_SEO_ENABLED;
    else process.env.PUBLIC_SEO_ENABLED=old;
  }
});
