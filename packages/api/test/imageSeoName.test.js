import test from 'node:test';
import assert from 'node:assert/strict';
import {imageSeoName} from '../../admin/src/lib/imageSeoName.mjs';
import {catalogItem,renderCatalogItem} from '../src/routes/catalogSeo.js';
test('new catalog image names fit existing upload limits and preserve brand',()=>{
  assert.equal(imageSeoName('tours','Litoral Leste Tradicional'),'passeio-litoral-leste-tradicional-turiva');
  assert.equal(imageSeoName('routes','Fortaleza','Jericoacoara'),'transfer-fortaleza-jericoacoara-turiva');
  for(const name of [imageSeoName('tours','Árvore da Preguiça — Jeri'),imageSeoName('routes','../../ São Luís','Jericoacoara'.repeat(10)),imageSeoName('tours',null)]){
    assert.match(name,/^[a-z0-9]+(?:-[a-z0-9]+)*-turiva$/);
    assert.ok(name.length<=40);
  }
});
test('catalog page describes cover context, preserves image URL and escapes HTML',()=>{
  const image='https://example.com/original.jpg';
  const row={id:'12345678-1234-4234-8234-123456789abc',name:'Leste <Jeri>',cover_image_url:image};
  const item=catalogItem('passeios',row);
  const html=renderCatalogItem(item);
  assert.equal(item.image,image);
  assert.ok(html.includes('alt="Foto de capa do passeio Leste &lt;Jeri&gt;"'));
  assert.ok(html.includes('<figcaption>Leste &lt;Jeri&gt; — Turiva Brasil</figcaption>'));
});
