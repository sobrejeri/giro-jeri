import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read=path=>readFile(new URL('../../turista/src/'+path,import.meta.url),'utf8');
test('Discover retains feed and publisher entry while adding guide tab',async()=>{
 const [app,discover,feed,guide]=await Promise.all(['App.jsx','pages/DiscoverVillage.jsx','pages/Feed.jsx','pages/JeriGuide.jsx'].map(read));
 assert.match(app, /path="eventos"\s+element=\{<DiscoverVillage \/>\}/);
 assert.ok(discover.includes("params.get('novo')!=='1'"));
 assert.ok(discover.includes(':<Feed/>'));
 assert.ok(discover.includes('initialDestination="todos"'));
 assert.ok(feed.includes('guideQuery:searchQuery.trim().slice(0,200)'));
 assert.ok(feed.includes('<FeedPublisher'));
 assert.ok(guide.includes('useState(initialQuery.trim())'));
 assert.ok(guide.includes('placePath(p.slug)'));
});
