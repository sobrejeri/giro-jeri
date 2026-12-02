import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../../admin/src/'+path,import.meta.url),'utf8');
test('admin guide exposes confirmed deletion of drafts and retains unpublished profiles',async()=>{
 const [api,destinations,articles]=await Promise.all(['lib/api.js','pages/GuideDestinations.jsx','pages/GuideContent.jsx'].map(read));
 assert.match(api,/deleteGuideDestination:.*method:'DELETE'/);
 assert.match(api,/deleteGuideContent:.*method:'DELETE'/);
 for(const ui of [destinations,articles]){
   assert.match(ui,/!row\.is_published&&<Button variant="danger"/);
   assert.match(ui,/Confirmar exclusão/);
   assert.match(ui,/removal\.isError/);
   assert.match(ui,/removal\.isPending/);
 }
 assert.match(destinations,/removal\.mutate\(removing\.slug\)/);
 assert.match(articles,/removal\.mutate\(removing\.id\)/);
});
