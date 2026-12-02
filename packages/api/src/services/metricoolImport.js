// Internal database queue: no public endpoint or extra credential.
import { GUIDE_MEDIA_BUCKET, MEDIA_LIMIT, matchesMediaType, mediaExtensions } from '../lib/guideResources.js';
import { resolvePublishedDestination } from '../lib/guideDestination.js';

const brands=new Set([8523219,8247019,8527528]);
const mimeForExt={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm'};
export function metricoolSource(url,brand){
  if(!brands.has(brand)||typeof url!=='string'||url.length>500)return null;
  const match=url.match(/^https:\/\/static\.metricool\.com\/planner\/[0-9]{6}\/(8523219|8247019|8527528)-file-[0-9]+\.(jpg|jpeg|png|webp|mp4|webm)$/);
  if(!match||Number(match[1])!==brand)return null;
  return {url,mime:mimeForExt[match[2]]};
}
function fail(code){const e=new Error(code);e.importCode=code;throw e;}
export async function downloadMetricoolMedia(source,fetcher=fetch,limit=MEDIA_LIMIT){
  const validated=metricoolSource(source.source_url,source.brand_id);
  if(!validated)fail('source_not_allowed');
  const response=await fetcher(validated.url,{redirect:'error',signal:AbortSignal.timeout(30000),headers:{'Accept-Encoding':'identity'}});
  if(!response.ok||!response.body)fail('source_unavailable');
  const declared=response.headers.get('content-length');
  const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if((declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))||
     (type!==validated.mime&&type!=='application/octet-stream')){
    await response.body.cancel();fail('source_type_or_size');
  }
  const reader=response.body.getReader(),chunks=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      total+=value.length;
      if(total>limit){await reader.cancel();fail('source_too_large');}
      chunks.push(Buffer.from(value));
    }
  }finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks,total);
  if(!matchesMediaType(bytes,validated.mime))fail('source_invalid_bytes');
  return {bytes,mime:validated.mime};
}
export async function processMetricoolImport(db,fetcher=fetch){
  const {data,error}=await db.rpc('claim_turiva_metricool_import');
  if(error)throw new Error('queue_unavailable');
  const job=data?.[0];if(!job)return null;
  try{
    const {data:actor,error:actorError}=await db.from('users').select('id,user_type,is_active').eq('id',job.actor_id).maybeSingle();
    if(actorError||actor?.user_type!=='admin'||actor.is_active!==true||!job.rights_confirmed)fail('actor_or_rights_invalid');
    if(!await resolvePublishedDestination(db,job.destination_slug))fail('destination_unavailable');
    const {bytes,mime}=await downloadMetricoolMedia(job,fetcher);
    const path=job.destination_slug+'/'+job.id+'.'+mediaExtensions[mime];
    const bucket=db.storage.from(GUIDE_MEDIA_BUCKET);
    // An uncertain upload or earlier crash is never overwritten; operator must reconcile.
    const uploaded=await bucket.upload(path,bytes,{contentType:mime,cacheControl:'0',upsert:false});
    if(uploaded.error)fail('storage_upload_failed');
    const result=await db.rpc('finish_turiva_metricool_import',{p_id:job.id,p_claim:job.claim_id,p_type:mime,p_path:path});
    if(result.error||result.data!==job.id)fail('finalization_unconfirmed');
    return {id:job.id,status:'completed'};
  }catch(e){
    const code=e.importCode||'import_unconfirmed';
    // A lost response after a successful atomic commit cannot overwrite completed.
    const saved=await db.from('turiva_metricool_imports').update({status:'failed',error_code:code,finished_at:new Date().toISOString()})
      .eq('id',job.id).eq('claim_id',job.claim_id).eq('status','processing');
    if(saved.error)throw new Error('queue_status_unconfirmed');
    return {id:job.id,status:'failed_or_unconfirmed',code};
  }
}
export function startMetricoolImport(db){
  let busy=false;
  const tick=async()=>{
    if(busy)return;
    busy=true;
    try{await processMetricoolImport(db);}
    catch{console.error('[metricool-import] fila indisponível');}
    finally{busy=false;}
  };
  // One claim per minute; multiple Render processes cannot claim the same row.
  const timer=setInterval(tick,60000);
  timer.unref();
  void tick();
  return ()=>clearInterval(timer);
}
