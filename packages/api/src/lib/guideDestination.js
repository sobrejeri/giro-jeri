import { z } from 'zod';
import { findPlace } from '../../../turista/src/lib/guidePlaces.mjs';

export const ORIGIN='https://conteudo.turivabrasil.com';
export const SITE='https://turivabrasil.com';
export const validSlug=v=>typeof v==='string'&&v.length>=2&&v.length<=100&&/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v)&&!findPlace(v)&&!['jericoacoara','prea','admin','api','sitemap','novo'].includes(v);
const url=z.string().trim().max(2000).url().refine(v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}},'Informe URL HTTPS pública').nullable();
export const destinationSchema=z.object({
 slug:z.string().refine(validSlug,'Endereço inválido ou já reservado'),
 name:z.string().trim().min(2).max(150),
 municipality:z.string().trim().min(2).max(150),
 region:z.enum(['jeri','prea','regiao']),
 type:z.string().trim().min(2).max(100),
 summary:z.string().trim().min(10).max(2000),
 sections:z.array(z.object({title:z.string().trim().min(3).max(180),text:z.string().trim().min(10).max(6000)}).strict()).max(20),
 source_url:url,image_url:url,
 is_published:z.boolean().default(false)
}).strict().superRefine((v,ctx)=>{
 if(v.is_published&&(!v.source_url||v.sections.length<2||new Set(v.sections.map(s=>s.title.toLowerCase())).size!==v.sections.length))ctx.addIssue({code:z.ZodIssueCode.custom,message:'Publicação exige fonte e pelo menos duas seções distintas'});
});
export const destinationUrl=slug=>ORIGIN+'/destinos/'+slug+'/';
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function publicDestination(row){
 if(!row||row.is_published!==true)return null;
 const data=destinationSchema.safeParse(Object.fromEntries(['slug','name','municipality','region','type','summary','sections','source_url','image_url','is_published'].map(k=>[k,row[k]])));
 return data.success?{...data.data,url:destinationUrl(data.data.slug)}:null;
}
export function renderDestination(p,posts=[]){
 const title=p.name+' — guia e curiosidades | Turiva', description=p.summary.replace(/\s+/g,' ').slice(0,160);
 return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><link rel="canonical" href="'+esc(p.url)+'"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+esc(p.url)+'">'+(p.image_url?'<meta property="og:image" content="'+esc(p.image_url)+'">':'')+
 '<style>body{margin:0;font:16px/1.65 system-ui,sans-serif;color:#202020;background:#fafafa}header,main,footer{max-width:780px;margin:auto;padding:24px}main{background:white;border-radius:16px}a{color:#ad4800}img{width:100%;max-height:65vh;object-fit:contain;border-radius:12px}h1,h2{line-height:1.3}p{white-space:pre-wrap;overflow-wrap:anywhere}footer{font-size:14px}</style></head><body><header><a href="'+SITE+'/eventos/?aba=guia">Descubra a Vila · Guia Turiva</a></header><main><h1>'+esc(p.name)+'</h1><p>'+esc(p.municipality)+' · '+esc(p.type)+'</p>'+(p.image_url?'<img src="'+esc(p.image_url)+'" alt="'+esc(p.name)+'">':'')+'<p>'+esc(p.summary)+'</p>'+p.sections.map(s=>'<section><h2>'+esc(s.title)+'</h2><p>'+esc(s.text)+'</p></section>').join('')+'<p><a href="'+esc(p.source_url)+'" rel="noopener noreferrer">Fonte da informação</a></p>'+renderRelatedPosts(posts)+'</main><footer><a href="'+SITE+'/eventos/?aba=guia">Explorar outros destinos</a> · <a href="'+SITE+'/passeios/">Passeios</a> · <a href="'+SITE+'/transfers/">Transfers</a></footer></body></html>';
}

export async function resolvePublishedDestination(db,slug){
 const fixed=findPlace(slug);
 if(fixed)return {slug:fixed.slug,name:fixed.name,url:SITE+'/destinos/'+fixed.slug+'/'};
 if(!validSlug(slug)||process.env.PUBLIC_DESTINATION_SEO_ENABLED!=='true')return null;
 const {data,error}=await db.from('guide_destinations').select('slug,name,municipality,region,type,summary,sections,source_url,image_url,is_published').eq('slug',slug).eq('is_published',true).maybeSingle();
 if(['42P01','PGRST205'].includes(error?.code))return null;
 if(error)throw error;
 const p=publicDestination(data);
 return p?{slug:p.slug,name:p.name,url:p.url}:null;
}

function renderRelatedPosts(posts){
 const visible=posts.filter(p=>p.is_published===true);
 return visible.length?'<h2>Publicações deste destino</h2>'+visible.map(p=>'<article><h3>'+esc(p.title)+'</h3><p>'+esc(String(p.body||'').slice(0,450))+'</p><a href="'+(process.env.PUBLIC_SEO_ENABLED==='true'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id||'')?ORIGIN+'/descubra/publicacao/'+p.id:SITE+'/eventos/')+'">Ver publicação</a></article>').join(''):'';
}
