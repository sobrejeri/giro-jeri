import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guideMediaSource, seoMediaUrl, mediaSeoForPost, isPublisherImageUrl, videoSitemapEntry } from '../src/lib/publisherMediaSeo.js';
import { renderPublicPost } from '../src/routes/publicSeo.js';
import { imageSitemapEntry } from '../src/routes/catalogSeo.js';
import { createVideoPoster } from '../src/services/publisherVideoPoster.js';
const id='12345678-1234-4234-8234-123456789abc',slug='lagun-beach-club';
const url='https://conteudo.turivabrasil.com/api/guide-resources/'+slug+'/media/'+id;
const poster=seoMediaUrl(slug,id,'capa.jpg');
const post={id,title:'Lagun & Beach',body:'Vídeo autorizado',video_url:url,image_url:poster,is_published:true,created_at:'2026-12-02T10:00:00Z'};
test('descriptive crawlable publication URLs, sitemap and schema for same-post media',()=>{
 assert.deepEqual(guideMediaSource(url,id),{slug,id});
 assert.equal(guideMediaSource(url+'?token=secret',id),null);
 assert.equal(guideMediaSource(url.replace('conteudo.turivabrasil.com','evil.example'),id),null);
 assert.equal(guideMediaSource(url,'12345678-1234-4234-8234-123456789abd'),null);
 assert.equal(mediaSeoForPost(post).video,seoMediaUrl(slug,id,'video'));
 assert.ok(isPublisherImageUrl(poster,id));
 assert.equal(isPublisherImageUrl(poster+'?secret=1',id),false);
 assert.match(videoSitemapEntry(post),/Lagun &amp; Beach/);
 assert.equal(videoSitemapEntry({...post,image_url:null}),'');
 assert.equal(videoSitemapEntry({...post,is_published:false}),'');
 assert.ok(imageSitemapEntry('https://conteudo.turivabrasil.com/descubra/publicacao/'+id,poster).includes(poster));
 const html=renderPublicPost(post);
 assert.ok(html.includes(poster)&&html.includes('VideoObject')&&html.includes('Turiva Brasil')&&!html.includes(url));
 const photo={...post,video_url:null,image_url:url};
 assert.ok(renderPublicPost(photo).includes(seoMediaUrl(slug,id,'foto')));
});
test('FFmpeg extracts a real JPEG from a local synthetic MP4',async t=>{
 const run=promisify(execFile);
 try{await run('ffmpeg',['-version']);}catch{if(process.env.CI)throw new Error('FFmpeg missing in CI');return t.skip('ffmpeg not available');}
 const dir=await mkdtemp(join(tmpdir(),'poster-test-'));
 try{
 const file=join(dir,'test.mp4');
 await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=orange:s=160x240:r=10','-t','1','-c:v','mpeg4','-y',file],{timeout:15000});
 const jpg=await createVideoPoster(await readFile(file),'video/mp4');
 assert.equal(jpg[0],255);assert.equal(jpg[1],216);assert.ok(jpg.length>100);
 }finally{await rm(dir,{recursive:true,force:true});}
});
