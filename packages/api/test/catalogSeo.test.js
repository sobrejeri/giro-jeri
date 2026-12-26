import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {catalogItem,duracaoTexto,renderCatalogItem,createCatalogSeoRouter} from '../src/routes/catalogSeo.js';
const id1='12345678-1234-4234-8234-123456789abc';
const id2='12345678-1234-4234-8234-123456789abd';
const id3='12345678-1234-4234-8234-123456789abe';
const id4='12345678-1234-4234-8234-123456789abf';
const tours=[{id:id1,name:'Passeio Leste',short_description:'Lagoas',duration_hours:7,is_active:true},{id:id2,name:'Inativo',is_active:false}];
const routes=[{id:id3,origin_name:'Fortaleza',destination_name:'Jericoacoara',is_active:true,transfers:{name:'Privativo',is_active:true}},{id:id4,origin_name:'Origem',destination_name:'Destino',is_active:true,transfers:{name:'Inativo',is_active:false}}];
function db(){
  return {from(table){
    assert.ok(['tours','transfer_routes'].includes(table));
    let rows=table==='tours'?tours:routes;
    const q={select(fields){assert.ok(!fields.includes('*'));return q;},eq(k,v){rows=rows.filter(r=>k.split('.').reduce((o,p)=>o?.[p],r)===v);return q;},gt(k,v){rows=rows.filter(r=>r[k]>v);return q;},order(k){rows=[...rows].sort((a,b)=>a[k].localeCompare(b[k]));return q;},limit(n){rows=rows.slice(0,n);return q;},maybeSingle(){return Promise.resolve({data:rows[0]??null,error:null});},then(resolve,reject){return Promise.resolve({data:rows,error:null}).then(resolve,reject);}};
    return q;
  }};
}
test('HTML escapes content and never invents a price or availability',()=>{
  const item=catalogItem('passeios',{...tours[0],name:'<script>alert(1)</script>',cover_image_url:'javascript:alert(1)'});
  const html=renderCatalogItem(item);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('https://turivabrasil.com/passeios/?passeio='+id1));
  assert.ok(!html.includes('R$'));
  assert.equal(catalogItem('transfers',{id:id3,origin_name:'',destination_name:'Jeri'}),null);
});
test('catalog only serves active tours and transfers with active parent; sitemap reflects deactivation',async()=>{
  const app=express();
  app.use(createCatalogSeoRouter(db()));
  app.get('/health',(_req,res)=>res.send('ok'));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const r=await fetch(base+'/passeios/'+id1);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('x-robots-tag'),'noindex');
    assert.ok((await r.text()).includes('Passeio Leste'));
    assert.equal((await fetch(base+'/passeios/'+id2)).status,404);
    assert.equal((await fetch(base+'/transfers/'+id3)).status,200);
    assert.equal((await fetch(base+'/transfers/'+id4)).status,404);
    let xml=await (await fetch(base+'/sitemap-servicos.xml')).text();
    assert.ok(xml.includes(id1)&&xml.includes(id3));
    assert.ok(!xml.includes(id2)&&!xml.includes(id4));
    tours[0].is_active=false;
    assert.equal((await fetch(base+'/passeios/'+id1)).status,404);
    xml=await (await fetch(base+'/sitemap-servicos.xml')).text();
    assert.ok(!xml.includes(id1));
    assert.equal((await fetch(base+'/health')).headers.get('x-robots-tag'),null);
  }finally{
    tours[0].is_active=true;
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.();});
  }
});

test('duração aparece em horas e minutos, nunca em horas decimais',()=>{
  assert.deepEqual([0.08,0.17,0.25,0.42,0.5,1.5,4.5,7,'0.17'].map(duracaoTexto),['5min','10min','15min','25min','30min','1h30','4h30','7h','10min']);
  assert.deepEqual([null,undefined,'',0,-1,'x'].map(duracaoTexto),['','','','','','']);
  assert.ok(renderCatalogItem(catalogItem('passeios',{...tours[0],name:'Voo de 10 min',duration_hours:0.17})).includes('10min'));
});

test('transfer metadata prefers route-specific public text and photo',()=>{
  const item=catalogItem('transfers',{...routes[0],description:'Trecho cadastrado',cover_image_url:'https://example.com/route.jpg',transfers:{name:'Privativo',full_description:'Serviço geral'}});
  assert.equal(item.body,'Trecho cadastrado');
  assert.equal(item.image,'https://example.com/route.jpg');
  assert.equal(item.title,'Transfer de Fortaleza para Jericoacoara');
  assert.equal(item.cta,'https://turivabrasil.com/transfers/?rota='+id3);
  assert.ok(renderCatalogItem(item).includes('Trecho cadastrado'));
});
