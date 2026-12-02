// Bounded backfill and automatic poster generation on the existing Render process.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GUIDE_MEDIA_BUCKET, MEDIA_LIMIT, matchesMediaType, storedMediaType } from '../lib/guideResources.js';
import { guideMediaSource, seoMediaUrl } from '../lib/publisherMediaSeo.js';
import { resolvePublishedDestination } from '../lib/guideDestination.js';
const run=promisify(execFile);
export async function createVideoPoster(bytes,mime){
  if(!matchesMediaType(bytes,mime)||!mime.startsWith('video/'))throw new Error('invalid_video');
  const dir=await mkdtemp(join(tmpdir(),'turiva-poster-'));
  try{
    const input=join(dir,mime==='video/mp4'?'video.mp4':'video.webm'),out=join(dir,'poster.jpg');
    await writeFile(input,bytes,{mode:0o600});
    // No URLs/protocols from users; only a local validated binary. Bound CPU,
    // output and wall time; original file is never modified.
    await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','file','-threads','1','-ss','0.5','-i',input,'-map','0:v:0','-an','-frames:v','1','-vf','scale=960:960:force_original_aspect_ratio=decrease','-threads','1','-q:v','3','-y',out],{timeout:20000,maxBuffer:65536});
    const size=(await stat(out)).size;
    if(size>2*1024*1024)throw new Error('poster_size');
    const jpg=await readFile(out);
    if(!matchesMediaType(jpg,'image/jpeg'))throw new Error('poster_invalid');
    return jpg;
  }finally{await rm(dir,{recursive:true,force:true});}
}
export async function processVideoPoster(db,post,generate=createVideoPoster){
  const source=guideMediaSource(post.video_url,post.id);
  if(!source||post.image_url||!await resolvePublishedDestination(db,source.slug))return false;
  const {data:row,error}=await db.from('guide_public_destination_media').select('id,destination_slug,media_type,object_path')
    .eq('id',post.id).eq('destination_slug',source.slug).eq('media_type','video').maybeSingle();
  if(error||!row)throw new Error('poster_source_missing');
  const mime=storedMediaType(row);
  if(!mime?.startsWith('video/'))throw new Error('poster_source_type');
  const bucket=db.storage.from(GUIDE_MEDIA_BUCKET),path=source.slug+'/'+post.id+'.poster.jpg';
  let info=await bucket.info(path);
  if(info.error||!info.data){
    const original=await bucket.download(row.object_path);
    if(original.error||!original.data||original.data.size>MEDIA_LIMIT)throw new Error('poster_download');
    const jpg=await generate(Buffer.from(await original.data.arrayBuffer()),mime);
    if(!matchesMediaType(jpg,'image/jpeg')||jpg.length>2*1024*1024)throw new Error('poster_invalid');
    const saved=await bucket.upload(path,jpg,{contentType:'image/jpeg',cacheControl:'0',upsert:false});
    if(saved.error){
      info=await bucket.info(path);
      if(info.error||!info.data)throw new Error('poster_upload');
    }
  }
  // Compare-and-set: do not replace an editorial cover or change a draft.
  const {data,error:updateError}=await db.from('feed_posts').update({image_url:seoMediaUrl(source.slug,post.id,'capa.jpg'),updated_at:new Date().toISOString()})
    .eq('id',post.id).eq('destination_slug',source.slug).eq('video_url',post.video_url).eq('is_published',true).is('image_url',null).select('id').maybeSingle();
  if(updateError)throw new Error('poster_update');
  return !!data;
}
export function startPublisherVideoPosters(db){
  let busy=false;const cooldown=new Map();
  const tick=async()=>{
    if(busy)return;busy=true;
    try{
      const {data,error}=await db.from('feed_posts').select('id,video_url,image_url').eq('is_published',true).is('image_url',null)
        .like('video_url','https://conteudo.turivabrasil.com/api/guide-resources/%/media/%').order('created_at').limit(50);
      if(error)throw error;
      for(const post of data||[]){
        if((cooldown.get(post.id)||0)>Date.now())continue;
        try{await processVideoPoster(db,post);}
        catch{console.error('[publisher-poster] geração não confirmada');}
        cooldown.set(post.id,Date.now()+3600000);break;
      }
      for(const [id,until] of cooldown)if(until<=Date.now())cooldown.delete(id);
    }catch{console.error('[publisher-poster] consulta indisponível');}
    finally{busy=false;}
  };
  const timer=setInterval(tick,60000);timer.unref();void tick();return()=>clearInterval(timer);
}
