import { mediaSeoForPost, isPublisherImageUrl, visiblePublisherSitemapRows } from '../lib/publisherMediaSeo.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { dynamicGuideEnabled, destinationFields, publicDestination, missingGuideTable } from '../lib/guideDestination.js';
import { guideSeoImageUrl, storedMediaType } from '../lib/guideResources.js';

const HOST = 'conteudo.turivabrasil.com';
const SITE = 'https://turivabrasil.com';
const ORIGIN = 'https://' + HOST;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 500;
const clean = v => typeof v === 'string' ? v.trim() : '';
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function imageUrl(v){
  try {const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}
}
const catalogs = {
  passeios:{table:'tours',fields:'id,name,short_description,cover_image_url,duration_hours',filter:q=>q.eq('is_active',true)},
  transfers:{table:'transfer_routes',fields:'id,origin_name,destination_name,description,cover_image_url,transfers!inner(name,short_description,full_description)',filter:q=>q.eq('is_active',true).eq('transfers.is_active',true)},
};
function baseQuery(db,kind){
  const c=catalogs[kind];
  return c.filter(db.from(c.table).select(c.fields));
}
export function catalogItem(kind,row){
  if(!row||typeof row.id!=='string'||!UUID.test(row.id))return null;
  const id=row.id.toLowerCase();
  if(kind==='passeios'){
    const name=clean(row.name);
    if(!name)return null;
    return {id,title:name,imageAlt:'Foto de capa do passeio '+name,body:clean(row.short_description),image:imageUrl(row.cover_image_url),
      detail:Number(row.duration_hours)>0?'Duração estimada: '+Number(row.duration_hours)+' h':'',
      url:ORIGIN+'/passeios/'+id,cta:SITE+'/passeios/?passeio='+id,ctaLabel:'Consultar opções e reservar passeio'};
  }
  if(kind==='transfers'){
    const from=clean(row.origin_name),to=clean(row.destination_name);
    if(!from||!to||!row.transfers)return null;
    return {id,title:'Transfer de '+from+' para '+to,imageAlt:'Foto de capa do transfer de '+from+' para '+to,body:clean(row.description)||clean(row.transfers.full_description)||clean(row.transfers.short_description),image:imageUrl(row.cover_image_url),
      detail:clean(row.transfers.name),url:ORIGIN+'/transfers/'+id,cta:SITE+'/transfers/?rota='+id,ctaLabel:'Consultar rotas, veículos e preços'};
  }
  return null;
}
export function renderCatalogItem(item){
  const desc=(item.body||item.title).replace(/\s+/g,' ').slice(0,160);
  const imageAlt=item.imageAlt||item.title;
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(item.title)+' | Turiva Brasil</title><meta name="description" content="'+esc(desc)+'"><link rel="canonical" href="'+esc(item.url)+'">'+
    '<meta property="og:site_name" content="Turiva Brasil"><meta property="og:title" content="'+esc(item.title)+'"><meta property="og:description" content="'+esc(desc)+'"><meta property="og:url" content="'+esc(item.url)+'">'+
    (item.image?'<meta property="og:image" content="'+esc(item.image)+'"><meta property="og:image:alt" content="'+esc(imageAlt)+'">':'')+
    '<style>body{margin:0;font:16px/1.6 system-ui,sans-serif;color:#181818}header,main,footer{max-width:760px;margin:auto;padding:20px}a{color:#a73d00}h1{line-height:1.2}img{width:100%;max-height:65vh;object-fit:contain;border-radius:12px}figure{margin:0}figcaption{font-size:.9rem;color:#555;margin-top:8px}p{white-space:pre-wrap;overflow-wrap:anywhere}.cta{display:inline-block;padding:12px 18px;background:#ff6a00;color:#181818;font-weight:bold;border-radius:10px;text-decoration:none}</style></head><body>'+
    '<header><a href="'+SITE+'/">Turiva — Passeios e Transfers</a></header><main><h1>'+esc(item.title)+'</h1>'+
    (item.image?'<figure><img src="'+esc(item.image)+'" alt="'+esc(imageAlt)+'"><figcaption>'+esc(item.title)+' — Turiva Brasil</figcaption></figure>':'')+
    (item.body?'<p>'+esc(item.body)+'</p>':'')+(item.detail?'<p>'+esc(item.detail)+'</p>':'')+
    '<p>Consulte as condições, disponibilidade e valores atualizados na plataforma Turiva.</p><a class="cta" href="'+esc(item.cta)+'">'+esc(item.ctaLabel)+'</a></main>'+
    '<footer><a href="'+SITE+'/eventos/">Descubra a Vila</a> · <a href="'+SITE+'/passeios/">Passeios</a> · <a href="'+SITE+'/transfers/">Transfers</a></footer></body></html>';
}

// URLs públicas do Storage do Turiva; não incluir objetos privados, assinados
// ou imagens de terceiros sem validação. Não alterar nem copiar os originais.
export function imageSitemapEntry(page, image) {
  try {
    const p = new URL(page), u = new URL(image);
    if (p.origin !== ORIGIN || p.username || p.password || p.search || p.hash ||
        !/^\/(?:passeios|transfers|descubra\/publicacao)\//.test(p.pathname) || !UUID.test(p.pathname.split('/').at(-1)) || p.pathname.split('/').length !== (p.pathname.startsWith('/descubra/')?4:3)) return '';
    if(p.pathname.startsWith('/descubra/publicacao/')&&isPublisherImageUrl(u.href,p.pathname.split('/').at(-1)))return '<url><loc>'+esc(p.href)+'</loc><image:image><image:loc>'+esc(u.href)+'</image:loc></image:image></url>';
    if (u.origin !== 'https://poqiioyadddbuxcohwjy.supabase.co' ||
        u.username || u.password || u.search || u.hash ||
        !u.pathname.startsWith('/storage/v1/object/public/') ||
        !/\.(?:jpe?g|png|webp|gif|avif|svg|bmp)$/i.test(u.pathname)) return '';
    return '<url><loc>'+esc(p.href)+'</loc><image:image><image:loc>'+esc(u.href)+'</image:loc></image:image></url>';
  } catch { return ''; }
}
// Dynamic guide media are served through an authorized image-only endpoint.
// Group multiple gallery photographs under their single canonical destination.
export function guideImageSitemapEntries(destinations, media) {
  const places = new Map(destinations.map(publicDestination).filter(Boolean).map(p=>[p.slug,p]));
  const grouped = new Map();
  for (const row of media) {
    if (!places.has(row.destination_slug) || row.media_type !== 'image' || !storedMediaType(row)?.startsWith('image/')) continue;
    const url = guideSeoImageUrl(row.destination_slug,row.id);
    if (!url) continue;
    if (!grouped.has(row.destination_slug)) grouped.set(row.destination_slug,new Set());
    grouped.get(row.destination_slug).add(url);
  }
  return [...grouped].map(([slug,images])=>{
    if(images.size>1000)throw new Error('Galeria excede limite de 1000 imagens por URL');
    return '<url><loc>'+esc(places.get(slug).url)+'</loc>'+[...images].map(url=>'<image:image><image:loc>'+esc(url)+'</image:loc></image:image>').join('')+'</url>';
  });
}
async function readGuideSitemapRows(db,table,fields,key,filter) {
  const rows=[];
  let after=null;
  for(;;) {
    let query=filter(db.from(table).select(fields)).order(key,{ascending:true}).limit(PAGE);
    if(after)query=query.gt(key,after);
    const {data,error}=await query;
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('Resposta do Guia inválida');
    rows.push(...data);
    if(rows.length>50000)throw new Error('Sitemap do Guia requer divisão');
    if(data.length<PAGE)return rows;
    const cursor=data.at(-1)?.[key];
    if(!cursor||cursor===after)throw new Error('Cursor do Guia inválido');
    after=cursor;
  }
}
export function renderImageSitemap(entries) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'+entries.filter(Boolean).join('')+'</urlset>';
}

export function createCatalogSeoRouter(db){
  const router=Router();
  const limit=rateLimit({windowMs:60_000,max:120,standardHeaders:true,legacyHeaders:false});
  function headers(req,res,next){
    res.set('Cache-Control','no-store');
    if(process.env.PUBLIC_CATALOG_SEO_ENABLED!=='true'||req.hostname!==HOST)res.set('X-Robots-Tag','noindex');
    res.set('Content-Security-Policy',"default-src 'none'; img-src https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    next();
  }
  for(const kind of Object.keys(catalogs)){
    router.get('/'+kind+'/:id',limit,headers,async(req,res,next)=>{
      try{
        if(!UUID.test(req.params.id))return res.status(404).type('text').send('Serviço não encontrado');
        const {data,error}=await baseQuery(db,kind).eq('id',req.params.id.toLowerCase()).maybeSingle();
        if(error)throw error;
        const item=catalogItem(kind,data);
        if(!item)return res.status(404).type('text').send('Serviço não encontrado');
        res.type('html').send(renderCatalogItem(item));
      }catch(e){next(e);}
    });
  }
  router.get('/sitemap-servicos.xml',limit,headers,async(_req,res,next)=>{
    try{
      const items=[];
      for(const kind of Object.keys(catalogs)){
        let after=null;
        for(;;){
          let q=baseQuery(db,kind).order('id',{ascending:true}).limit(PAGE);
          if(after)q=q.gt('id',after);
          const {data,error}=await q;
          if(error)throw error;
          if(!Array.isArray(data))throw new Error('Catálogo inválido');
          for(const row of data){const item=catalogItem(kind,row);if(item)items.push('<url><loc>'+esc(item.url)+'</loc></url>');}
          if(items.length>50000)return res.status(503).type('text').send('Sitemap requer divisão');
          if(data.length<PAGE)break;
          const cursor=data.at(-1)?.id;
          if(!UUID.test(cursor)||cursor===after)throw new Error('Cursor inválido');
          after=cursor;
        }
      }
      res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+items.join('')+'</urlset>');
    }catch(e){next(e);}
  });

  router.get('/sitemap-imagens.xml',limit,async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(req.hostname!==HOST){res.set('X-Robots-Tag','noindex');return res.status(404).type('text').send('Sitemap indisponível neste domínio');}
    const catalogEnabled=process.env.PUBLIC_CATALOG_SEO_ENABLED==='true';
    const feedEnabled=process.env.PUBLIC_SEO_ENABLED==='true';
    const guideEnabled=dynamicGuideEnabled();
    if(!catalogEnabled&&!feedEnabled&&!guideEnabled)return res.status(503).type('text').send('SEO público desativado');
    try{
      const entries=[];
      const sources=[];
      if(catalogEnabled)for(const kind of Object.keys(catalogs)){
        sources.push({query:()=>baseQuery(db,kind),entry:row=>{
          const item=catalogItem(kind,row);
          return item?imageSitemapEntry(item.url,item.image):'';
        }});
      }
      if(feedEnabled)sources.push({
        query:()=>db.from('feed_posts').select('id,title,image_url,video_url').eq('is_published',true),
        publicFeed:true,
        entry:row=>{
          if(!UUID.test(row.id)||!clean(row.title))return '';
          const seo=mediaSeoForPost(row);
          return !clean(row.video_url)||seo.importedPoster?imageSitemapEntry(ORIGIN+'/descubra/publicacao/'+row.id.toLowerCase(),seo.image):'';
        }
      });
      let scanned=0;
      for(const source of sources){
        let after=null;
        for(;;){
          let q=source.query().order('id',{ascending:true}).limit(PAGE);
          if(after)q=q.gt('id',after);
          const {data,error}=await q;
          if(error)throw error;
          if(!Array.isArray(data))throw new Error('Dados de imagem inválidos');
          scanned+=data.length;
          if(scanned>50000)return res.status(503).type('text').send('Sitemap requer divisão');
          for(const row of source.publicFeed?await visiblePublisherSitemapRows(db,data):data){const entry=source.entry(row);if(entry)entries.push(entry);}
          if(data.length<PAGE)break;
          const cursor=data.at(-1)?.id;
          if(!UUID.test(cursor)||cursor===after)throw new Error('Cursor inválido');
          after=cursor;
        }
      }
      if(guideEnabled){
        try {
          const [destinations,media]=await Promise.all([
            readGuideSitemapRows(db,'guide_destinations',destinationFields,'slug',q=>q.eq('is_published',true)),
            readGuideSitemapRows(db,'guide_public_destination_media','id,destination_slug,object_path,media_type','id',q=>q.eq('media_type','image')),
          ]);
          entries.push(...guideImageSitemapEntries(destinations,media));
        } catch(error) {
          // During a staged migration keep the already processed catalog sitemap available.
          if(!missingGuideTable(error))throw error;
        }
      }
      if(entries.length>50000)return res.status(503).type('text').send('Sitemap requer divisão');
      const xml=renderImageSitemap(entries);
      if(Buffer.byteLength(xml)>50*1024*1024)return res.status(503).type('text').send('Sitemap requer divisão');
      res.type('application/xml').send(xml);
    }catch(e){next(e);}
  });
  return router;
}
