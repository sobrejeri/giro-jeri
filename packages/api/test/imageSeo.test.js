import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {imageSitemapEntry,renderImageSitemap,createCatalogSeoRouter,guideImageSitemapEntries} from '../src/routes/catalogSeo.js';
const origin='https://conteudo.turivabrasil.com';
const storage='https://poqiioyadddbuxcohwjy.supabase.co/storage/v1/object/public/';
const ids=Array.from({length:8},(_,i)=>'12345678-1234-4234-8234-123456789ab'+i);
test('image sitemap uses the official namespace, public images and valid landing pages',()=>{
  const item=imageSitemapEntry(origin+'/passeios/'+ids[0],storage+'tours/a&b.jpg');
  assert.ok(item.includes('<image:loc>'));
  assert.ok(item.includes('a&amp;b.jpg'));
  assert.ok(renderImageSitemap([item,'']).includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'));
  for(const url of ['http://example.com/a.jpg','https://example.com/a.jpg',storage+'a.jpg?token=secret',storage+'a.mp4',storage.replace('/public/','/sign/')+'a.jpg','javascript:alert(1)']){
    assert.equal(imageSitemapEntry(origin+'/passeios/'+ids[0],url),'');
  }
  for(const page of ['https://example.com/passeios/'+ids[0],origin+'/passeios/invalid',origin+'/passeios/extra/'+ids[0],origin+'/passeios/'+ids[0]+'?x=1']){
    assert.equal(imageSitemapEntry(page,storage+'a.jpg'),'');
  }
});
test('sitemap follows indexability and publication flags without leaking draft data',async()=>{
  const data={
    tours:[{id:ids[0],name:'Leste',is_active:true,cover_image_url:storage+'leste.jpg'},{id:ids[1],name:'Inativo',is_active:false,cover_image_url:storage+'draft.jpg'}],
    transfer_routes:[{id:ids[2],origin_name:'Fortaleza',destination_name:'Jeri',is_active:true,cover_image_url:storage+'rota.jpg',transfers:{name:'Transfer',is_active:true}},{id:ids[3],origin_name:'X',destination_name:'Y',is_active:true,cover_image_url:storage+'inactive.jpg',transfers:{name:'Transfer',is_active:false}}],
    feed_posts:[{id:ids[4],title:'Praia',is_published:true,image_url:storage+'praia.webp'},{id:ids[5],title:'Rascunho',is_published:false,image_url:storage+'private.jpg'},{id:ids[6],title:'Vídeo',is_published:true,image_url:storage+'poster.jpg',video_url:storage+'video.mp4'}]
  };
  const db={from(table){
    let rows=[...data[table]];
    const q={select(fields){assert.ok(!fields.includes('*'));return q;},eq(key,val){rows=rows.filter(r=>key.split('.').reduce((o,p)=>o?.[p],r)===val);return q;},order(key){rows.sort((a,b)=>a[key].localeCompare(b[key]));return q;},limit(n){rows=rows.slice(0,n);return q;},gt(key,val){rows=rows.filter(r=>r[key]>val);return q;},then(resolve,reject){return Promise.resolve({data:rows,error:null}).then(resolve,reject);}};
    return q;
  }};
  const oldCatalog=process.env.PUBLIC_CATALOG_SEO_ENABLED, oldFeed=process.env.PUBLIC_SEO_ENABLED;
  const app=express();
  app.use(createCatalogSeoRouter(db));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/sitemap-imagens.xml';
    // Node fetch may override Host; use the native HTTP client to exercise the actual host guard.
    const request=()=>new Promise((resolve,reject)=>{
      http.get(url,{headers:{Host:'conteudo.turivabrasil.com'}},res=>{
        let body='';
        res.setEncoding('utf8');
        res.on('data',chunk=>{body+=chunk;});
        res.on('end',()=>resolve({status:res.statusCode,text:async()=>body}));
        res.on('error',reject);
      }).on('error',reject);
    });
    process.env.PUBLIC_CATALOG_SEO_ENABLED='true';process.env.PUBLIC_SEO_ENABLED='true';
    let res=await request();assert.equal(res.status,200);
    let xml=await res.text();
    for(const id of [ids[0],ids[2],ids[4]])assert.ok(xml.includes(id));
    for(const id of [ids[1],ids[3],ids[5],ids[6]])assert.ok(!xml.includes(id));
    assert.equal((await fetch(url)).status,404);
    process.env.PUBLIC_CATALOG_SEO_ENABLED='false';
    xml=await (await request()).text();
    assert.ok(xml.includes(ids[4]));assert.ok(!xml.includes(ids[0]));assert.ok(!xml.includes(ids[2]));
    process.env.PUBLIC_SEO_ENABLED='false';assert.equal((await request()).status,503);
  }finally{
    if(oldCatalog===undefined)delete process.env.PUBLIC_CATALOG_SEO_ENABLED;else process.env.PUBLIC_CATALOG_SEO_ENABLED=oldCatalog;
    if(oldFeed===undefined)delete process.env.PUBLIC_SEO_ENABLED;else process.env.PUBLIC_SEO_ENABLED=oldFeed;
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.();});
  }
});

test('guide images are grouped on valid public dynamic destinations only',()=>{
  const slug='mirante-teste-seo';
  const place={slug,name:'Mirante de teste',municipality:'Cruz',region:'regiao',type:'Mirante',summary:'Descrição de teste válida para o mirante.',sections:[{title:'História',text:'Descrição de teste.'},{title:'Visita',text:'Informações de teste.'}],source_url:'https://example.org/fonte',image_url:null,is_published:true};
  const photo={id:ids[0],destination_slug:slug,object_path:slug+'/'+ids[0]+'.png',media_type:'image'};
  const photo2={...photo,id:ids[1],object_path:slug+'/'+ids[1]+'.jpg'};
  const xml=renderImageSitemap(guideImageSitemapEntries([place],[photo,photo,photo2,{...photo,id:ids[2],object_path:slug+'/'+ids[2]+'.mp4',media_type:'video'},{...photo,id:ids[3],object_path:'private.png'}]));
  assert.equal((xml.match(/<url>/g)||[]).length,1);
  assert.equal((xml.match(/<image:image>/g)||[]).length,2);
  assert.ok(xml.includes(origin+'/destinos/'+slug+'/'));
  assert.ok(xml.includes(origin+'/midia-guia/'+slug+'/'+ids[0]));
  assert.ok(!xml.includes(ids[2])&&!xml.includes(ids[3]));
  assert.deepEqual(guideImageSitemapEntries([{...place,is_published:false}],[photo]),[]);
});
