import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../../../'+path,import.meta.url),'utf8');
test('destination presentation uses published gallery, actual catalog images and responsive layout',async()=>{
 const [place,resources,admin,editor]=await Promise.all(['packages/turista/src/pages/GuidePlace.jsx','packages/turista/src/components/GuideResources.jsx','packages/admin/src/components/GuideDestinationResources.jsx','packages/admin/src/pages/GuideContent.jsx'].map(read));
 assert.match(place,/gallery\.data\?\.media\?\.find/);
 assert.match(place,/max-w-\[1440px\]/);
 assert.match(place,/lg:grid-cols-\[/);
 assert.match(resources,/cover_image_url/);
 assert.match(resources,/preload="metadata"/);
 assert.match(resources,/galeria-destino/);
 assert.match(admin,/text-sm text-gray-200"><input type="checkbox"/);
 assert.match(admin,/text-gray-100">\{tour.name/);
 assert.match(editor,/setDestination\(form.destination_slug\)/);
});
