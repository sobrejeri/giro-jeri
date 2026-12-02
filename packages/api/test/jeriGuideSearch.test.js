import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, searchGuide } from '../../turista/src/lib/jeriGuideSearch.mjs';
const id='12345678-1234-4234-8234-123456789abc';
const hidden='12345678-1234-4234-8234-123456789abd';
const index=buildIndex({
  tours:{tours:[{id,name:'Litoral Leste',short_description:'Lagoa do Paraíso',tags:['buggy']},{id:hidden,name:'Passeio secreto',is_active:false}]},
  transfers:{routes:[{id,origin_name:'Fortaleza',destination_name:'Jericoacoara'},{id:hidden,origin_name:'Oculto',destination_name:'Jeri',is_active:false}]},
  posts:[{id,title:'Noites de Jeri',body:'Restaurantes',is_published:true},{id:hidden,title:'Rascunho',is_published:false}]
});
test('search matches accents, synonyms, queries and filters',()=>{
  assert.equal(searchGuide(index,'lagoa do paraiso','passeio')[0].title,'Litoral Leste');
  assert.equal(searchGuide(index,'translado Fortaleza','transfer')[0].title,'Transfer de Fortaleza para Jericoacoara');
  assert.equal(searchGuide(index,'Como estacionar?','guia')[0].id,'parking');
  assert.ok(searchGuide(index,'O que fazer em Jeri?').length>0);
  assert.equal(searchGuide(index,'restaurantes','publicacao')[0].title,'Noites de Jeri');
  assert.equal(searchGuide(index,'astronomia quântica').length,0);
});
test('inactive or draft entries never appear; URLs cannot be overridden by input',()=>{
  assert.ok(!index.some(x=>x.id.endsWith(hidden)));
  assert.equal(index.find(x=>x.kind==='transfer').external,'https://conteudo.turivabrasil.com/transfers/'+id);
  const malicious=buildIndex({posts:[{id,title:'Evento',is_published:true,public_url:'https://evil.example/',image_url:'javascript:alert(1)'}]});
  const post=malicious.find(x=>x.kind==='publicacao');
  assert.equal(post.external,null);
  assert.equal(post.image,'');
});

test('Preá has its own knowledge and explicit destination searches',()=>{
  const idx=buildIndex();
  const prea=searchGuide(idx,'kitesurf no Preá');
  assert.ok(prea.some(x=>x.id==='prea-kite'));
  assert.ok(prea.every(x=>['prea','ambos'].includes(x.destination)));
  assert.ok(searchGuide(idx,'','historia','jeri').some(x=>x.id==='igreja'));
  assert.ok(searchGuide(idx,'','curiosidade','prea').some(x=>x.id==='prea-mundial'));
  assert.ok(searchGuide(idx,'roteiro Preá e Jericoacoara').some(x=>x.id==='prea-jeri'));
  assert.ok(idx.find(x=>x.id==='prea-kite').source.startsWith('https://'));
});

test('tourist attractions are first-class results with distinct local identities',()=>{
 const idx=buildIndex();
 const r=searchGuide(idx,'Buraco Azul de Caiçara','local','todos');
 assert.equal(r[0].placeSlug,'buraco-azul-caicara');
 assert.equal(r[0].link,'/destinos/buraco-azul-caicara/');
 assert.equal(searchGuide(idx,'Buraco Azul de Castelhano','local','todos')[0].placeSlug,'buraco-azul-castelhano');
 assert.ok(searchGuide(idx,'Tatajuba','local','jeri').some(x=>x.placeSlug==='tatajuba'));
 assert.ok(searchGuide(idx,'Pedra Furada','local','todos').some(x=>x.placeSlug==='pedra-furada'));
});

test('linked posts are searchable by their exact attraction without exposing drafts',()=>{
 const idx=buildIndex({posts:[{id,title:'Novo evento',body:'Confira a programação',is_published:true,destination_slug:'tatajuba'},{id:hidden,title:'Rascunho vinculado',is_published:false,destination_slug:'tatajuba'}]});
 const results=searchGuide(idx,'Tatajuba','publicacao','jeri');
 assert.equal(results.length,1);
 assert.equal(results[0].destinationSlug,'tatajuba');
 assert.equal(results[0].title,'Novo evento');
});

test('published editorial knowledge is searchable by destination and drafts remain private',()=>{
 const idx=buildIndex({articles:{data:[
 {id,destination_slug:'tatajuba',category:'historia',title:'Memória da comunidade',body:'Relatos históricos',source_url:'https://example.org/fonte',is_published:true},
 {id:hidden,destination_slug:'tatajuba',category:'historia',title:'Rascunho',body:'Não publicado',is_published:false},
 {id:'12345678-1234-4234-8234-123456789abe',destination_slug:'inexistente',category:'historia',title:'Inválido',body:'Local desconhecido',is_published:true}
 ]}});
 const found=searchGuide(idx,'Tatajuba memória','historia','todos');
 assert.equal(found[0].id,'article-'+id);
 assert.equal(found[0].link,'/destinos/tatajuba/#conteudo-'+id);
 assert.ok(!idx.some(x=>x.id==='article-'+hidden));
 assert.ok(!idx.some(x=>x.title==='Inválido'));
});
