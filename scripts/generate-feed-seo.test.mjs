import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSeo, publicPosts } from './generate-feed-seo.mjs';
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
