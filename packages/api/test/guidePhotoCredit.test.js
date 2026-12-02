import test from 'node:test';
import assert from 'node:assert/strict';
import {guidePhotoCredit} from '../../turista/src/lib/guidePhotoCredit.mjs';
import {renderGuideResources} from '../src/lib/guideResources.js';
const source='https://commons.wikimedia.org/wiki/File:Pedra_Furada_de_Jericoacoara_2026.jpg';
const license='https://creativecommons.org/publicdomain/zero/1.0/';
const text='Foto: Daniel BP BR — CC0 1.0 — Wikimedia Commons';
test('complete credit renders source and license links without breaking older credits',()=>{
  const credit=[text,source,license].join(' | ');
  assert.deepEqual(guidePhotoCredit(credit),{text,source,license});
  assert.deepEqual(guidePhotoCredit('Autora original'),{text:'Autora original'});
  const html=renderGuideResources({media:[{id:'x',media_type:'image',caption:'Pedra Furada',credit,url:'https://example.org/foto.webp'}]});
  assert.ok(html.includes('href="'+source+'"'));
  assert.ok(html.includes('href="'+license+'"'));
  assert.ok(html.includes(text));
});
test('rejects unsafe or lookalike attribution URLs and escapes arbitrary text',()=>{
  for(const url of ['javascript:alert(1)','https://commons.wikimedia.org.evil.test/wiki/File:a.jpg','https://evil.test@commons.wikimedia.org/wiki/File:a.jpg','https://commons.wikimedia.org/wiki/File:a.jpg?token=abc']){
    const raw=[text,url,license].join(' | ');
    assert.deepEqual(guidePhotoCredit(raw),{text:raw});
  }
  const raw='<script>alert(1)</script> | '+source+' | '+license;
  const html=renderGuideResources({media:[{id:'x',media_type:'image',caption:'A',credit:raw,url:'https://example.org/a.webp'}]});
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});
