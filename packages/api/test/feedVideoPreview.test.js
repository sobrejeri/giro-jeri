import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('desktop news video without poster requests an initial visible frame, never autoplay',async()=>{
 const source=await readFile(new URL('../../turista/src/pages/Feed.jsx',import.meta.url),'utf8');
 const preview=source.match(/<video key=\{post\.video_url\}[^\n]*?\/>/)?.[0];
 assert.ok(preview);
 assert.match(preview,/preload="metadata" muted playsInline/);
 assert.match(preview,/onLoadedMetadata/);
 assert.match(preview,/Math\.min\(0\.5, video\.duration \/ 2\)/);
 assert.doesNotMatch(preview,/autoPlay/);
 assert.match(source,/post\.image_url \? <img src=\{post\.image_url\}/);
});
