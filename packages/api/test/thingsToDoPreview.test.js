import test from 'node:test';
import assert from 'node:assert/strict';
import {buildThingsToDoPreview} from '../src/services/thingsToDoPreview.js';
const id='0910fa3a-2ff4-4101-b918-2c6e2a31068b',v='44fa29e4-ed41-48a6-b54c-f09811c368b0';
const tour={id,name:'Litoral Leste',full_description:'Roteiro <b>local</b>',cover_image_url:'https://example.org/photo.jpg',tags:['praia'],is_active:true,is_shared_enabled:true,is_private_enabled:true,shared_price_per_person:'80',region_id:'r1',categories:{name:'Passeios',modal:'terrestre'}};
const rule={service_id:id,service_type:'tour',is_active:true,base_price:'450',region_id:'r1',vehicles:{id:v,name:'Buggy',seat_capacity:4,is_active:true,is_tour_allowed:true,is_transport:true,modal:'terrestre'}};
test('preview separates shared adult and whole vehicle prices without claiming checkout validation',()=>{
 const p=buildThingsToDoPreview([tour],[rule]);
 assert.equal(p.mode,'preview_only');
 assert.equal(p.items[0].ready_to_submit,false);
 assert.deepEqual(p.items[0].options.map(o=>[o.base_price,o.unit]),[[80,'adulto'],[450,'veiculo']]);
 assert.equal(p.items[0].link,'https://turivabrasil.com/passeios/?passeio='+id);
 assert.equal(p.items[0].description,'Roteiro local');
});
test('inactive tours and unrelated, disabled or incompatible vehicles never become offers',()=>{
 assert.equal(buildThingsToDoPreview([{...tour,is_active:false}],[rule]).count,0);
 for(const r of [{...rule,region_id:'r2'},{...rule,is_active:false},{...rule,vehicles:{...rule.vehicles,is_transport:false}},{...rule,vehicles:{...rule.vehicles,modal:'aereo'}}]){
  assert.equal(buildThingsToDoPreview([tour],[r]).items[0].options.length,1);
 }
 assert.equal(buildThingsToDoPreview([{...tour,quote_only:true}],[rule]).items[0].options.length,0);
 assert.equal(buildThingsToDoPreview([{...tour,shared_price_per_person:0}],[]).items[0].options.length,0);
 assert.equal(buildThingsToDoPreview([{...tour,cover_image_url:'javascript:alert(1)'}],[]).items[0].image,null);
});
