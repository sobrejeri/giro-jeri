import test from 'node:test';
import assert from 'node:assert/strict';
import { guideContentSchema } from '../src/routes/guideContent.js';
const base={destination_slug:'pedra-furada',category:'historia',title:'História',body:'Texto',is_published:false};
test('editor accepts drafts and requires a source for publication',()=>{
 assert.ok(guideContentSchema.safeParse(base).success);
 assert.equal(guideContentSchema.safeParse({...base,is_published:true}).success,false);
 assert.ok(guideContentSchema.safeParse({...base,is_published:true,source_url:'https://example.org/fonte'}).success);
});
test('editor rejects unknown places, unsafe URLs, and unknown fields',()=>{
 for(const patch of [{destination_slug:'../../admin'},{source_url:'javascript:alert(1)'},{video_url:'https://user:pass@example.org'},{category:'outro'},{user_id:'123'}])assert.equal(guideContentSchema.safeParse({...base,...patch}).success,false);
});
