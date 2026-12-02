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
