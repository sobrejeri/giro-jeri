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
// A duração é guardada em horas decimais: um voo de 10 min é 0.17. Mostra
// "10min", "4h30" ou "7h", como no aplicativo.
export function duracaoTexto(horas){
  const total=Math.round(Number(horas)*60);
  if(!Number.isFinite(total)||total<=0)return '';
  const h=Math.floor(total/60),m=total%60;
  return h?h+'h'+(m?String(m).padStart(2,'0'):''):m+'min';
}
export function catalogItem(kind,row){
  if(!row||typeof row.id!=='string'||!UUID.test(row.id))return null;
  const id=row.id.toLowerCase();
  if(kind==='passeios'){
    const name=clean(row.name);
    if(!name)return null;
    return {id,title:name,imageAlt:'Foto de capa do passeio '+name,body:clean(row.short_description),image:imageUrl(row.cover_image_url),
      detail:duracaoTexto(row.duration_hours)?'Duração estimada: '+duracaoTexto(row.duration_hours):'',
      url:ORIGIN+'/passeios/'+id,cta:SITE+'/passeios/?passeio='+id,ctaLabel:'Consultar opções e reservar passeio',kind:'passeios'};
  }
  if(kind==='transfers'){
    const from=clean(row.origin_name),to=clean(row.destination_name);
    if(!from||!to||!row.transfers)return null;
    return {id,title:'Transfer de '+from+' para '+to,imageAlt:'Foto de capa do transfer de '+from+' para '+to,body:clean(row.description)||clean(row.transfers.full_description)||clean(row.transfers.short_description),image:imageUrl(row.cover_image_url),
      detail:clean(row.transfers.name),url:ORIGIN+'/transfers/'+id,cta:SITE+'/transfers/?rota='+id,ctaLabel:'Consultar rotas, veículos e preços',kind:'transfers',from,to};
  }
  return null;
}
// WhatsApp oficial da Turiva (o mesmo de packages/turista/src/lib/support.js).
const WHATSAPP = '5588981581999';
// Ícones em SVG embutido (a página não carrega nada de fora além da foto).
const ICON = {
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  car: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14M6 17l1.5-6h9L18 17M7 17v2M17 17v2M8 14h.01M16 14h.01"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
  chat: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6c-.1.2-.3.3-.1.6.2.3.7 1.2 1.6 1.9 1.1 1 2 1.3 2.3 1.4.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.8-.1 1.6z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

// Organiza o texto cadastrado no admin: linhas com "•"/"-" viram lista,
// "TÍTULO:" vira subtítulo e o resto, parágrafo. "Chave: valor" das linhas
// de duração/veículos vira etiqueta rápida no topo.
function estruturarTexto(texto) {
  const blocos = []; const fatos = []
  for (const bruta of String(texto || '').split(/\r?\n/)) {
    const linha = bruta.trim()
    if (!linha) continue
    const item = linha.match(/^[•\-–*·]\s*(.+)$/)
    if (item) {
      const t = item[1].trim()
      const kv = t.match(/^([^:]{3,40}):\s*(.+)$/)
      if (kv && /dura[çc][aã]o|tempo/i.test(kv[1])) fatos.push({ tipo: 'clock', rotulo: kv[2].replace(/\.$/, '').replace(/^aproximadamente\s+/i, '≈ ') })
      if (kv && /ve[ií]culo/i.test(kv[1])) fatos.push({ tipo: 'car', rotulo: kv[2].replace(/\.$/, '') })
      const ultimo = blocos[blocos.length - 1]
      const aviso = /n[aã]o inclu|n[aã]o est[aá] inclu|taxa/i.test(t)
      if (ultimo && ultimo.tipo === 'lista') ultimo.itens.push({ t, kv, aviso }); else blocos.push({ tipo: 'lista', itens: [{ t, kv, aviso }] })
      continue
    }
    if (/:$/.test(linha) && linha.length <= 60) {
      // "INFORMAÇÕES DO SERVIÇO:" já é o título do cartão; não repete.
      if (!/^informa[çc][õo]es do servi[çc]o:?$/i.test(linha)) blocos.push({ tipo: 'titulo', t: linha.replace(/:$/, '') })
      continue
    }
    blocos.push({ tipo: 'p', t: linha })
  }
  return { blocos, fatos }
}
const capitalizar = (t) => { const s = String(t).toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1) }

export function renderCatalogItem(item){
  const desc=(item.body||item.title).replace(/\s+/g,' ').slice(0,160);
  const imageAlt=item.imageAlt||item.title;
  const transfer=item.kind==='transfers';
  const { blocos, fatos } = estruturarTexto(item.body);
  const etiquetas = [
    ...fatos.map((f) => ({ icone: ICON[f.tipo], t: f.rotulo })),
    { icone: ICON.lock, t: transfer ? (item.detail || 'Transfer privativo') : 'Com operador local' },
    ...(item.detail && !transfer ? [{ icone: ICON.clock, t: item.detail.replace(/^Duração estimada:\s*/, '') }] : []),
  ].slice(0, 4);
  const corpo = blocos.map((b) => b.tipo === 'titulo'
      ? '<h3>'+esc(capitalizar(b.t))+'</h3>'
      : b.tipo === 'lista'
        ? '<ul class="itens">'+b.itens.map((i) => '<li class="'+(i.aviso?'aviso':'')+'"><span class="ic">'+(i.aviso?ICON.alert:ICON.check)+'</span><span>'+(i.kv?'<strong>'+esc(i.kv[1])+':</strong> '+esc(i.kv[2]):esc(i.t))+'</span></li>').join('')+'</ul>'
        : '<p>'+esc(b.t)+'</p>').join('');
  const rota = transfer ? esc(item.from)+' <span class="seta">'+ICON.arrow+'</span> '+esc(item.to) : '';
  const zap = 'https://wa.me/'+WHATSAPP+'?text='+encodeURIComponent('Olá! Quero saber o valor do '+item.title+'.');
  const secao = transfer ? 'Transfers' : 'Passeios';
  const secaoUrl = SITE+(transfer?'/transfers/':'/passeios/');
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(item.title)+' | Turiva Brasil</title><meta name="description" content="'+esc(desc)+'"><link rel="canonical" href="'+esc(item.url)+'">'+
    '<meta name="theme-color" content="#ff6a00">'+
    '<meta property="og:site_name" content="Turiva Brasil"><meta property="og:title" content="'+esc(item.title)+'"><meta property="og:description" content="'+esc(desc)+'"><meta property="og:url" content="'+esc(item.url)+'">'+
    (item.image?'<meta property="og:image" content="'+esc(item.image)+'"><meta property="og:image:alt" content="'+esc(imageAlt)+'">':'')+
    '<style>'+
    ':root{--laranja:#ff6a00;--texto:#1b1b1f;--suave:#5f6368;--linha:#ececef;--fundo:#f6f7f9}'+
    '*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--texto);background:var(--fundo)}'+
    'a{color:#b84a00}.topo{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid var(--linha)}'+
    '.topo div{max-width:1080px;margin:auto;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}'+
    '.marca{font-weight:800;font-size:19px;color:var(--texto);text-decoration:none;letter-spacing:-.02em}.marca b{color:var(--laranja)}.marca small{display:block;font-size:11px;font-weight:600;color:var(--suave);letter-spacing:0}'+
    '.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:12px;font-weight:700;text-decoration:none;padding:12px 18px;font-size:15px}'+
    '.btn-l{background:var(--laranja);color:#fff}.btn-z{background:#25d366;color:#fff}.btn-o{border:1.5px solid var(--linha);background:#fff;color:var(--texto)}.topo .btn{padding:9px 14px;font-size:14px}'+
    'main{max-width:1080px;margin:auto;padding:16px 20px 120px}'+
    '.trilha{font-size:13px;color:var(--suave);margin:4px 0 12px}.trilha a{color:var(--suave);text-decoration:none}'+
    'figure{margin:0;position:relative;border-radius:22px;overflow:hidden;background:#dde1e6}figure img{display:block;width:100%;height:clamp(240px,48vw,460px);object-fit:cover}'+
    'figure .veu{position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.72),rgba(0,0,0,.05) 60%)}'+
    'figure .sobre{position:absolute;left:0;right:0;bottom:0;padding:22px}figcaption{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}'+
    'h1{margin:0;color:#fff;font-size:clamp(26px,4.6vw,44px);line-height:1.12;letter-spacing:-.02em;text-shadow:0 2px 14px rgba(0,0,0,.35)}'+
    '.sem-foto h1{color:var(--texto);text-shadow:none}.rota{margin-top:8px;display:flex;align-items:center;gap:8px;color:#fff;font-weight:600;opacity:.95}.seta{display:inline-flex}'+
    '.etiquetas{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 4px}.etiquetas span{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--linha);border-radius:999px;padding:7px 12px;font-size:14px;font-weight:600}.etiquetas svg{color:var(--laranja)}'+
    '.grade{display:grid;gap:18px;margin-top:18px}@media(min-width:900px){.grade{grid-template-columns:minmax(0,1fr) 340px;align-items:start}.lateral{position:sticky;top:82px}.barra{display:none!important}main{padding-bottom:48px}}'+
    '.cartao{background:#fff;border:1px solid var(--linha);border-radius:20px;padding:20px}.cartao h2{margin:0 0 10px;font-size:20px;letter-spacing:-.01em}.cartao h3{margin:16px 0 6px;font-size:16px}'+
    '.cartao p{margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere;color:#33363b}'+
    '.itens{list-style:none;margin:8px 0;padding:0;display:grid;gap:10px}.itens li{display:flex;gap:10px;align-items:flex-start}.itens .ic{flex:none;display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:#fff1e6;color:var(--laranja)}'+
    '.itens li.aviso{background:#fff8eb;border:1px solid #ffe2b3;border-radius:12px;padding:10px}.itens li.aviso .ic{background:#ffe9c7;color:#b45309}'+
    '.passos{counter-reset:p;list-style:none;margin:0;padding:0;display:grid;gap:12px}.passos li{display:flex;gap:12px}.passos li::before{counter-increment:p;content:counter(p);flex:none;width:30px;height:30px;border-radius:50%;background:var(--laranja);color:#fff;font-weight:800;display:grid;place-items:center}'+
    '.passos b{display:block}.passos small{color:var(--suave);font-size:14px}'+
    '.confianca{display:grid;gap:10px;margin:0;padding:0;list-style:none}.confianca li{display:flex;gap:10px;align-items:center;font-size:15px}.confianca .ic{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#e8f8ef;color:#0f9d58}'+
    '.lateral .cartao{display:grid;gap:10px}.lateral .preco{font-size:14px;color:var(--suave)}.lateral strong.grande{font-size:22px;letter-spacing:-.01em}'+
    'details{border-top:1px solid var(--linha);padding:12px 0}details:first-of-type{border-top:0}summary{cursor:pointer;font-weight:700;list-style:none;display:flex;justify-content:space-between;gap:10px}summary::after{content:"+";color:var(--laranja);font-size:20px;line-height:1}details[open] summary::after{content:"–"}details p{margin:8px 0 0;color:var(--suave)}'+
    '.barra{position:fixed;left:0;right:0;bottom:0;z-index:6;background:#fff;border-top:1px solid var(--linha);padding:10px 14px calc(10px + env(safe-area-inset-bottom));display:flex;gap:10px}.barra .btn-l{flex:1}.barra .btn-z{width:52px;padding:0}'+
    'footer{max-width:1080px;margin:auto;padding:24px 20px 40px;color:var(--suave);font-size:14px}footer a{color:var(--suave)}'+
    '</style></head><body>'+
    '<header class="topo"><div><a class="marca" href="'+SITE+'/"><b>Turiva</b> Brasil<small>Passeios e Transfers</small></a><a class="btn btn-l" href="'+esc(item.cta)+'">Ver valores</a></div></header>'+
    '<main><nav class="trilha" aria-label="Você está em"><a href="'+SITE+'/">Início</a> › <a href="'+secaoUrl+'">'+secao+'</a> › '+esc(transfer?item.from+' → '+item.to:item.title)+'</nav>'+
    (item.image
      ? '<figure><img src="'+esc(item.image)+'" alt="'+esc(imageAlt)+'"><span class="veu"></span><div class="sobre"><h1>'+esc(item.title)+'</h1>'+(rota?'<div class="rota">'+ICON.pin+rota+'</div>':'')+'</div><figcaption>'+esc(item.title)+' — Turiva Brasil</figcaption></figure>'
      : '<div class="sem-foto"><h1>'+esc(item.title)+'</h1></div>')+
    '<div class="etiquetas">'+etiquetas.map((e)=>'<span>'+e.icone+esc(e.t)+'</span>').join('')+'</div>'+
    '<div class="grade"><div style="display:grid;gap:18px">'+
      '<section class="cartao"><h2>Informações do serviço</h2>'+(corpo||'<p>'+esc(desc)+'</p>')+'</section>'+
      '<section class="cartao"><h2>Como funciona</h2><ol class="passos">'+
        '<li><span><b>Escolha a data e o número de pessoas</b><small>Direto na plataforma, em poucos toques.</small></span></li>'+
        '<li><span><b>Receba o valor pelo WhatsApp oficial</b><small>A Turiva confirma disponibilidade e envia a proposta.</small></span></li>'+
        '<li><span><b>Confirme e viaje tranquilo</b><small>Você só paga se aceitar. Tudo fica em Minhas reservas.</small></span></li>'+
      '</ol></section>'+
      '<section class="cartao"><h2>Perguntas frequentes</h2>'+
        '<details><summary>Como sei o valor?</summary><p>O valor depende da data, do horário e do número de pessoas. Toque em “Ver valores” ou chame a Turiva no WhatsApp.</p></details>'+
        '<details><summary>Preciso fazer cadastro?</summary><p>Basta entrar com o seu WhatsApp: você recebe um código e pronto, sem senha.</p></details>'+
        '<details><summary>Quando eu pago?</summary><p>Só depois que a proposta é aceita por você. Antes disso nada é cobrado.</p></details>'+
      '</section>'+
    '</div><aside class="lateral"><div class="cartao"><span class="preco">'+esc(transfer?(item.detail||'Transfer privativo'):'Passeio')+'</span><strong class="grande">Consulte o valor para a sua data</strong>'+
      '<a class="btn btn-l" href="'+esc(item.cta)+'">'+esc(item.ctaLabel)+'</a><a class="btn btn-z" href="'+esc(zap)+'" rel="noopener">'+ICON.chat+' Falar no WhatsApp</a>'+
      '<ul class="confianca">'+
        '<li><span class="ic">'+ICON.check+'</span>Entre só com o WhatsApp, sem senha</li>'+
        '<li><span class="ic">'+ICON.check+'</span>Você só paga depois do aceite</li>'+
        '<li><span class="ic">'+ICON.check+'</span>Operadores locais da região</li>'+
        '<li><span class="ic">'+ICON.check+'</span>Atendimento pelo WhatsApp oficial</li>'+
      '</ul><p style="margin:0;font-size:13px;color:var(--suave)">Consulte as condições, disponibilidade e valores atualizados na plataforma Turiva.</p></div></aside></div></main>'+
    '<div class="barra"><a class="btn btn-l" href="'+esc(item.cta)+'">Ver valores e reservar</a><a class="btn btn-z" href="'+esc(zap)+'" rel="noopener" aria-label="Falar no WhatsApp">'+ICON.chat+'</a></div>'+
    '<footer><a href="'+SITE+'/eventos/">Descubra a Vila</a> · <a href="'+SITE+'/passeios/">Passeios</a> · <a href="'+SITE+'/transfers/">Transfers</a> · © Turiva Brasil</footer></body></html>';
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
