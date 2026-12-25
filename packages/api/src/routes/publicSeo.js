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
  // Sem capa, "#t=0.1" faz o iPhone mostrar o primeiro quadro em vez de um quadro preto.
  const media = video ? '<video controls playsinline preload="metadata" src="'+esc(video)+(image?'':'#t=0.1')+'"'+(image?' poster="'+esc(image)+'"':'')+'></video>' : image ? '<img src="'+esc(image)+'" alt="'+esc(title)+'">' : '';
  // Carrossel: as outras mídias vêm ao lado da capa e passam com o dedo.
  const outras = (Array.isArray(post.media) && post.media.length > 1 ? post.media.slice(1) : []).map((m, i) => {
    const src = mediaUrl(m?.url), capa = mediaUrl(m?.poster);
    if (!src) return '';
    return m.type === 'video' ? '<video controls playsinline preload="metadata" src="'+esc(src)+(capa?'':'#t=0.1')+'"'+(capa?' poster="'+esc(capa)+'"':'')+'></video>'
      : '<img loading="lazy" src="'+esc(src)+'" alt="'+esc(title)+' — '+(i+2)+'">';
  }).filter(Boolean);
  const day = iso => esc(iso.slice(0,10).split('-').reverse().join('/'));
  const sameDay = updated && uploaded && updated.slice(0,10) === uploaded.slice(0,10);
  const dates = uploaded ? '<p class="date">Publicado em <time datetime="'+esc(uploaded)+'">'+day(uploaded)+'</time>'+
    (updated && !sameDay ? ' · atualizado em <time datetime="'+esc(updated)+'">'+day(updated)+'</time>' : '')+'</p>' : '';
  const icon = path => '<svg aria-hidden="true" viewBox="0 0 24 24">'+path+'</svg>';
  const back = icon('<path d="m15 18-6-6 6-6M9 12h11"/>');
  const pin = icon('<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>');
  const arrow = icon('<path d="m9 18 6-6-6-6"/>');
  // Layout de post do app: no celular tudo em coluna; no PC, mídia à esquerda
  // e texto à direita (como o Instagram no computador).
  const css = '*{box-sizing:border-box}body{margin:0;font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111827;background:#fff;-webkit-font-smoothing:antialiased}'+
    'a{color:inherit}svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}'+
    '.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:8px;height:56px;padding:0 8px;background:rgba(255,255,255,.96);border-bottom:1px solid #f0f0f0;backdrop-filter:blur(8px)}'+
    '.top .back{display:grid;place-items:center;width:40px;height:40px;border-radius:99px;text-decoration:none}.top .back:hover{background:#f3f4f6}'+
    '.brand{font-weight:800;font-size:17px;text-decoration:none;letter-spacing:-.01em}.brand b{color:#e35400}'+
    '.post{max-width:520px;margin:0 auto;display:flex;flex-direction:column}.side{display:contents}.author{order:-1}.author{display:flex;align-items:center;gap:10px;padding:12px 16px}'+
    '.avatar{display:grid;place-items:center;width:36px;height:36px;border-radius:99px;background:linear-gradient(135deg,#ff8a2a,#e24a00);color:#fff;font-weight:800}'+
    '.author strong{display:block;font-size:14px;line-height:1.2}.author div span{display:block;font-size:12.5px;color:#6b7280}'+
    '.media{background:#000;display:flex;justify-content:center}.media img,.media video{display:block;width:100%;max-height:82vh;object-fit:contain;background:#000}'+
    '.media.varias{justify-content:flex-start;overflow-x:auto;scroll-snap-type:x mandatory}.media.varias>*{flex:0 0 100%;width:100%;aspect-ratio:1;object-fit:cover;max-height:none;scroll-snap-align:center}'+
    '.dica{margin:0;padding:8px 16px 0;font-size:12.5px;color:#6b7280;text-align:center}'+
    '.text{padding:14px 16px 8px}h1{margin:0 0 6px;font-size:20px;line-height:1.25;letter-spacing:-.01em}'+
    '.body{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:#374151}.date{margin:10px 0 0;font-size:12.5px;color:#6b7280}'+
    '.dest{display:flex;align-items:center;gap:12px;margin:12px 16px 0;padding:12px;border:1px solid #e5e7eb;border-radius:14px;text-decoration:none}.dest:hover{border-color:#e35400}'+
    '.dest .ic{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:#fff1e6;color:#e35400}'+
    '.dest small{display:block;font-size:12px;color:#6b7280}.dest strong{display:block;font-size:15px}.dest .grow{flex:1;min-width:0}.dest>svg{color:#9ca3af}'+
    '.plan{margin:20px 16px 0;padding:16px;border-radius:16px;background:#f9fafb}.plan h2{margin:0;font-size:16px}.plan p{margin:2px 0 12px;font-size:13.5px;color:#6b7280}'+
    '.btns{display:flex;flex-wrap:wrap;gap:8px}.btn{display:inline-flex;align-items:center;justify-content:center;flex:1 1 140px;min-height:44px;padding:0 16px;border-radius:12px;font-weight:700;font-size:14px;text-decoration:none;border:1px solid #e5e7eb;background:#fff}'+
    '.btn.primary{background:#d94e00;border-color:#d94e00;color:#fff}.more{display:block;margin:14px 16px 0;text-align:center;font-weight:700;font-size:14px;color:#c24400;text-decoration:none}'+
    'footer{margin:28px auto 0;padding:18px 16px 28px;max-width:520px;border-top:1px solid #f0f0f0;font-size:12.5px;color:#6b7280;text-align:center}footer a{color:#6b7280}'+
    'a:focus-visible{outline:2px solid #c24400;outline-offset:2px}'+
    '@media (min-width:900px){body{background:#f4f5f7}.top{padding:0 24px}.post{max-width:1040px;margin:28px auto 0;display:grid;grid-template-columns:minmax(0,1fr) 380px;background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden}'+
    '.media{grid-row:1/span 6;grid-column:1;min-height:560px;align-items:center}.media.varias{min-height:0;align-self:start}.media:not(.varias)>*{max-height:86vh}.side{grid-column:2;display:flex;flex-direction:column;border-left:1px solid #f0f0f0;padding-bottom:16px}'+
    '.author{order:0;border-bottom:1px solid #f0f0f0}footer{background:transparent;border:0;max-width:1040px}}';
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+esc(title)+' | Turiva Brasil</title><meta name="description" content="'+esc(description)+'">'+
    '<link rel="canonical" href="'+esc(url)+'"><meta property="og:type" content="article"><meta property="og:site_name" content="Turiva Brasil">'+
    '<meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+esc(url)+'">'+
    (image?'<meta property="og:image" content="'+esc(image)+'">':'')+
    (json?'<script type="application/ld+json">'+json+'</script>':'')+
    '<style>'+css+'</style></head><body>'+
    '<header class="top"><a class="back" href="'+SITE+'/eventos/" aria-label="Voltar à Descubra a Vila">'+back+'</a><a class="brand" href="'+SITE+'/"><b>Turiva</b> Brasil</a></header>'+
    '<main><article class="post">'+(media?'<div class="media'+(outras.length?' varias" tabindex="0" role="group" aria-label="'+(outras.length+1)+' fotos e vídeos':'')+'">'+media+outras.join('')+'</div>':'')+'<div class="side">'+
    '<div class="author"><span class="avatar" aria-hidden="true">T</span><div><strong>Turiva Brasil</strong>'+(location?'<span>'+esc(location)+'</span>':'')+'</div></div>'+
    (outras.length?'<p class="dica">Arraste para o lado: '+(outras.length+1)+' fotos e vídeos</p>':'')+
    '<div class="text"><h1>'+esc(title)+'</h1>'+(body?'<p class="body">'+esc(body)+'</p>':'')+dates+'</div>'+
    (destination?'<a class="dest" href="'+esc(destination.url)+'"><span class="ic">'+pin+'</span><span class="grow"><small>Conheça o destino</small><strong>'+esc(destination.name)+'</strong></span>'+arrow+'</a>':'')+
    '<section class="plan" aria-labelledby="planeje"><h2 id="planeje">Planeje sua visita</h2><p>Passeios e transfers com reserva e pagamento pela Turiva.</p>'+
    '<div class="btns"><a class="btn primary" href="'+SITE+'/passeios/">Ver passeios</a><a class="btn" href="'+SITE+'/transfers/">Ver transfers</a></div></section>'+
    '<a class="more" href="'+SITE+'/eventos/">Ver mais novidades da Descubra a Vila</a>'+
    '</div></article></main><footer><a href="'+SITE+'/">Turiva Brasil — Passeios e Transfers em Jericoacoara</a></footer></body></html>';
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
      let {data,error} = await query(FIELDS + ',destination_slug,media');
      if (['42703','PGRST204'].includes(error?.code)) ({data,error} = await query(FIELDS + ',destination_slug'));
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
