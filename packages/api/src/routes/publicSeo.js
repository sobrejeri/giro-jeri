import { mediaSeoForPost, videoSitemapEntry, visiblePublisherSitemapRows } from '../lib/publisherMediaSeo.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { resolvePublishedDestination } from '../lib/guideDestination.js';

const ORIGIN = 'https://conteudo.turivabrasil.com';
const SITE = 'https://turivabrasil.com';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = 'id,title,body,image_url,video_url,location,created_at,updated_at';
const PAGE_SIZE = 500;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean = value => String(value ?? '').trim();
const postUrl = id => ORIGIN + '/descubra/publicacao/' + id.toLowerCase();
export const publicSeoEnabled = () => process.env.PUBLIC_SEO_ENABLED === 'true';
export const publicPostUrl = id => publicSeoEnabled() && typeof id === 'string' && UUID.test(id) ? postUrl(id) : null;
function mediaUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}
function validDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}
export function renderPublicPost(post, destination = null) {
  const title = clean(post.title);
  const body = clean(post.body);
  const location = clean(post.location);
  const description = (body || [title, location].filter(Boolean).join(' — ')).replace(/\s+/g,' ').slice(0,160);
  const url = postUrl(post.id);
  const seo = mediaSeoForPost(post);
  const image = mediaUrl(seo.image);
  const video = mediaUrl(seo.video);
  const uploaded = validDate(post.created_at);
  const updated = validDate(post.updated_at);
  const schema = video && image && uploaded ? {
    '@context':'https://schema.org','@type':'VideoObject',name:title,description,
    thumbnailUrl:[image],uploadDate:uploaded,contentUrl:video,url,publisher:{'@type':'Organization',name:'Turiva Brasil',url:SITE+'/'},
  } : null;
  const json = JSON.stringify(schema || {'@context':'https://schema.org','@type':'Article',headline:title,description,url,publisher:{'@type':'Organization',name:'Turiva Brasil',url:SITE+'/'},...(image?{image:[image]}:{}),...(uploaded?{datePublished:uploaded}:{})}).replace(/</g,'\\u003c');
  const media = video ? '<video controls playsinline preload="metadata" src="'+esc(video)+'"'+(image?' poster="'+esc(image)+'"':'')+'></video>' : image ? '<img src="'+esc(image)+'" alt="'+esc(title)+'">' : '';
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+esc(title)+' | Turiva Brasil</title><meta name="description" content="'+esc(description)+'">'+
    '<link rel="canonical" href="'+esc(url)+'"><meta property="og:type" content="article"><meta property="og:site_name" content="Turiva Brasil">'+
    '<meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+esc(url)+'">'+
    (image?'<meta property="og:image" content="'+esc(image)+'">':'')+
    (json?'<script type="application/ld+json">'+json+'</script>':'')+
    '<style>body{margin:0;font:16px/1.6 system-ui,sans-serif;color:#181818;background:white}header,main,footer{max-width:720px;margin:auto;padding:20px}header{border-bottom:1px solid #eee}a{color:#a73d00}h1{line-height:1.2}img,video{width:100%;max-height:80vh;object-fit:contain;border-radius:12px}p{white-space:pre-wrap;overflow-wrap:anywhere}.cta{display:inline-block;padding:12px 20px;background:#ff6a00;color:#181818;border-radius:10px;font-weight:700;text-decoration:none}</style></head><body>'+
    '<header><a href="'+SITE+'/">Turiva — Passeios e Transfers</a></header><main><article><h1>'+esc(title)+'</h1>'+media+
    (location?'<p>'+esc(location)+'</p>':'')+(body?'<p>'+esc(body)+'</p>':'')+
    (destination?'<p>Conheça o destino <a href="'+esc(destination.url)+'">'+esc(destination.name)+'</a>.</p>':'')+
    (uploaded?'<p>Publicado em <time datetime="'+esc(uploaded)+'">'+esc(uploaded.slice(0,10).split('-').reverse().join('/'))+'</time></p>':'')+
    (updated&&updated!==uploaded?'<p>Atualizado em <time datetime="'+esc(updated)+'">'+esc(updated.slice(0,10).split('-').reverse().join('/'))+'</time></p>':'')+
    '</article></main><footer><a class="cta" href="'+SITE+'/eventos/">Ver Descubra a Vila no Turiva</a> · <a href="'+SITE+'/passeios/">Passeios</a> · <a href="'+SITE+'/transfers/">Transfers</a></footer></body></html>';
}

export function createPublicSeoRouter(db) {
  const router = Router();
  const limit = rateLimit({windowMs:60_000,max:120,standardHeaders:true,legacyHeaders:false});
  function enabledSitemaps() {
    const maps = [];
    if (publicSeoEnabled()) maps.push('sitemap-publicacoes.xml','sitemap-videos.xml');
    if (process.env.PUBLIC_DESTINATION_SEO_ENABLED === 'true') maps.push('sitemap-destinos.xml');
    if (process.env.PUBLIC_CATALOG_SEO_ENABLED === 'true') maps.push('sitemap-servicos.xml');
    if (maps.length) maps.push('sitemap-imagens.xml');
    return maps;
  }
  const isCanonicalHost = req => req.hostname === new URL(ORIGIN).hostname;
  router.get('/robots.txt', (req, res) => {
    const allow = isCanonicalHost(req) && enabledSitemaps().length;
    res.set('Cache-Control','no-store').type('text/plain').send(allow ?
      'User-agent: *\nDisallow: /api/\nSitemap: ' + ORIGIN + '/sitemap.xml\n' : 'User-agent: *\nDisallow: /\n');
  });
  router.get('/sitemap.xml', (req, res) => {
    res.set('Cache-Control','no-store');
    const maps = enabledSitemaps();
    if (!isCanonicalHost(req) || !maps.length) return res.set('X-Robots-Tag','noindex').status(404).end();
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      maps.map(name => '<sitemap><loc>' + ORIGIN + '/' + name + '</loc></sitemap>').join('') + '</sitemapindex>');
  });
  function seoHeaders(req,res,next){
    // Nenhuma cópia persistente de posts: exclusão/despublicação vale imediatamente.
    res.set('Cache-Control','no-store');
    if(!publicSeoEnabled() || req.hostname !== new URL(ORIGIN).hostname) res.set('X-Robots-Tag','noindex');
    res.set('Content-Security-Policy',"default-src 'none'; img-src https:; media-src https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    next();
  }
  router.get('/descubra/publicacao/:id',limit,seoHeaders,async(req,res,next)=>{
    try {
      if(!UUID.test(req.params.id)) return res.status(404).type('text').send('Publicação não encontrada');
      const query = fields => db.from('feed_posts').select(fields).eq('is_published',true).eq('id',req.params.id.toLowerCase()).maybeSingle();
      let {data,error} = await query(FIELDS + ',destination_slug');
      if (['42703','PGRST204'].includes(error?.code)) ({data,error} = await query(FIELDS));
      if(error) throw error;
      if(!data||!clean(data.title)) return res.set('X-Robots-Tag','noindex').status(404).type('text').send('Publicação não encontrada');
      const destination = data.destination_slug ? await resolvePublishedDestination(db, data.destination_slug).catch(() => null) : null;
      res.type('html').send(renderPublicPost(data, destination));
    }catch(e){next(e);}
  });
  router.get('/sitemap-publicacoes.xml',limit,seoHeaders,async(_req,res,next)=>{
    try{
      const items=[];
      // Paginação por ID estável; não inclui dados privados nem usa a API de likes.
      let after=null;
      for(;;){
        let query=db.from('feed_posts').select('id,title,updated_at,created_at').eq('is_published',true).order('id',{ascending:true}).limit(PAGE_SIZE);
        if(after) query=query.gt('id',after);
        const {data,error}=await query;
        if(error) throw error;
        if(!Array.isArray(data)) throw new Error('Feed inválido');
        for(const p of data){
          if(!UUID.test(p.id)||!clean(p.title)) continue;
          const date=validDate(p.updated_at)||validDate(p.created_at);
          items.push('<url><loc>'+esc(postUrl(p.id))+'</loc>'+(date?'<lastmod>'+esc(date)+'</lastmod>':'')+'</url>');
        }
        if(items.length>50000) return res.status(503).type('text').send('Sitemap requer divisão');
        if(data.length<PAGE_SIZE) break;
        const cursor=data.at(-1)?.id;
        if(!UUID.test(cursor)||cursor===after) throw new Error('Cursor inválido');
        after=cursor;
      }
      res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+items.join('')+'</urlset>');
    }catch(e){next(e);}
  });
  router.get('/sitemap-videos.xml',limit,seoHeaders,async(req,res,next)=>{
    if(!publicSeoEnabled()||!isCanonicalHost(req))return res.status(404).end();
    try{
      const items=[];let after=null,scanned=0;
      for(;;){
        let q=db.from('feed_posts').select(FIELDS+',is_published').eq('is_published',true).order('id').limit(PAGE_SIZE);
        if(after)q=q.gt('id',after);
        const {data,error}=await q;
        if(error)throw error;
        if(!Array.isArray(data))throw new Error('Feed inválido');
        scanned+=data.length;if(scanned>50000)return res.status(503).send('Sitemap requer divisão');
        for(const p of await visiblePublisherSitemapRows(db,data)){const entry=videoSitemapEntry(p);if(entry)items.push(entry);}
        if(data.length<PAGE_SIZE)break;
        const cursor=data.at(-1)?.id;if(!UUID.test(cursor)||cursor===after)throw new Error('Cursor inválido');after=cursor;
      }
      const xml='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">'+items.join('')+'</urlset>';
      if(Buffer.byteLength(xml)>50*1024*1024)return res.status(503).send('Sitemap requer divisão');
      res.type('application/xml').send(xml);
    }catch(e){next(e);}
  });
  return router;
}
