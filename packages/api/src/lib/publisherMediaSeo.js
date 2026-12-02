// Only canonical, same-post media derived from the existing authorized gallery.
import { ORIGIN, esc } from './guideDestination.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const slugRe=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function guideMediaSource(value,id){
  if(typeof id!=='string'||!uuid.test(id)||typeof value!=='string')return null;
  const m=value.match(/^https:\/\/conteudo\.turivabrasil\.com\/api\/guide-resources\/([a-z0-9-]+)\/media\/([0-9a-f-]+)$/);
  return m&&m[2]===id&&m[1].length<=100&&slugRe.test(m[1])?{slug:m[1],id}:null;
}
export function seoMediaUrl(slug,id,kind){
  if(!uuid.test(id??'')||typeof slug!=='string'||!slugRe.test(slug)||slug.length>100||!['foto','video','capa.jpg'].includes(kind))return '';
  return ORIGIN+'/midia-publicacao/'+id+'/turiva-brasil-'+slug+'-'+kind;
}
export function mediaSeoForPost(post){
  const v=guideMediaSource(post.video_url,post.id);
  const p=guideMediaSource(post.image_url,post.id);
  const poster=v&&seoMediaUrl(v.slug,v.id,'capa.jpg');
  return {video:v?seoMediaUrl(v.slug,v.id,'video'):post.video_url,
    image:!post.video_url&&p?seoMediaUrl(p.slug,p.id,'foto'):post.image_url,
    importedPoster:!!(poster&&post.image_url===poster)};
}
export function isPublisherImageUrl(value,id){
  if(typeof value!=='string'||!uuid.test(id??''))return false;
  const m=value.match(/^https:\/\/conteudo\.turivabrasil\.com\/midia-publicacao\/([0-9a-f-]+)\/turiva-brasil-([a-z0-9-]+)-(foto|capa\.jpg)$/);
  return !!(m&&m[1]===id&&seoMediaUrl(m[2],id,m[3])===value);
}
export function videoSitemapEntry(post){
  if(post.is_published!==true||!uuid.test(post.id??'')||!post.title?.trim())return '';
  const seo=mediaSeoForPost(post);
  // Do not advertise a video before its persistent thumbnail is available.
  if(!seo.importedPoster)return '';
  const title=post.title.trim().slice(0,100);
  const description=(post.body?.trim()||title).slice(0,2048);
  return '<url><loc>'+ORIGIN+'/descubra/publicacao/'+post.id+'</loc><video:video><video:thumbnail_loc>'+esc(seo.image)+'</video:thumbnail_loc><video:title>'+esc(title)+'</video:title><video:description>'+esc(description)+'</video:description><video:content_loc>'+esc(seo.video)+'</video:content_loc></video:video></url>';
}

// Sitemap pages must not advertise an old feed link after the gallery is hidden.
// The public view enforces the same rights and published-destination predicates.
export async function visiblePublisherSitemapRows(db,rows){
  const imported=rows.map(p=>({p,source:guideMediaSource(p.video_url||p.image_url,p.id)})).filter(v=>v.source);
  if(!imported.length)return rows;
  const visible=new Map();
  for(let start=0;start<imported.length;start+=50){
    const ids=imported.slice(start,start+50).map(v=>v.p.id);
    const {data,error}=await db.from('guide_public_destination_media').select('id,destination_slug,media_type').in('id',ids);
    if(error)throw error;
    for(const row of data||[])visible.set(row.id,row);
  }
  return rows.filter(p=>{
    const source=guideMediaSource(p.video_url||p.image_url,p.id);
    if(!source)return true;
    const v=visible.get(p.id);
    return v?.destination_slug===source.slug&&v.media_type===(p.video_url?'video':'image');
  });
}
