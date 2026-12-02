// Gera páginas HTML públicas reais para o GitHub Pages, a partir do feed publicado.
// Executar depois de juntar os builds em dist/; não usa credenciais administrativas.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { guidePlaces, placePath, findPlace } from '../packages/turista/src/lib/guidePlaces.mjs';

const escapeHtml = (v = '') => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const text = v => String(v ?? '').trim();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function safeMedia(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}
export function publicPosts(rows) {
  if (!Array.isArray(rows)) throw new Error('Formato inesperado do feed público');
  const unique = new Map();
  for (const p of rows) {
    if (p?.is_published !== true || !uuid.test(p.id) || !text(p.title)) continue;
    unique.set(p.id.toLowerCase(), { id: p.id.toLowerCase(), title: text(p.title),
      body: text(p.body), location: text(p.location), image: safeMedia(p.image_url),
      video: safeMedia(p.video_url) });
  }
  return [...unique.values()];
}
const postPath = p => '/descubra/publicacao/' + p.id + '/';
function documentHtml({ origin, path, title, description, image, body }) {
  const canonical = origin + path;
  const e = escapeHtml;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title><meta name="description" content="${e(description)}">
<link rel="canonical" href="${e(canonical)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Turiva">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(description)}">
<meta property="og:url" content="${e(canonical)}">${image ? '<meta property="og:image" content="' + e(image) + '">' : ''}
<style>*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,sans-serif;color:#191919;background:#fff}header,main,footer{max-width:760px;margin:auto;padding:20px}header{border-bottom:1px solid #eee}a{color:#b94700}h1{line-height:1.2}img,video{max-width:100%;max-height:80vh;width:100%;object-fit:contain;border-radius:12px}p{white-space:pre-wrap;overflow-wrap:anywhere}li{margin:12px 0}.cta{display:inline-block;padding:12px 18px;background:#ff6a00;color:#181818;border-radius:10px;font-weight:700;text-decoration:none}</style>
</head><body><header><a href="${e(origin)}/">Turiva — Passeios e Transfers</a> · <a href="${e(origin)}/descubra/">Descubra a Vila</a></header>
<main>${body}</main><footer><a class="cta" href="${e(origin)}/eventos">Abrir o feed no Turiva</a> · <a href="${e(origin)}/passeios">Ver passeios</a> · <a href="${e(origin)}/transfers">Ver transfers</a></footer></body></html>`;
}
// Somente rotas públicas conhecidas. Nunca copiar o shell para checkout,
// reservas, perfil, admin, operador ou caminhos arbitrários.
export const publicRoutes = [
  {path:'/prea/', title:'Preá: guia, curiosidades, kitesurf e passeios | Turiva', description:'Descubra a Praia do Preá, cultura, história, esportes de vento, roteiros e transfers no guia turístico Turiva.'},
  {path:'/jericoacoara/', title:'Jericoacoara: guia, curiosidades, passeios e transfers | Turiva', description:'Pesquise dúvidas, história, cultura, atrações e roteiros de Jericoacoara. Conheça os serviços turísticos do Turiva.'},
  {path:'/eventos/', title:'Descubra a Vila: guia turístico, eventos e novidades | Turiva', description:'Explore destinos, história, curiosidades, roteiros, gastronomia e eventos de Jericoacoara, Preá e região no Turiva.'},
  {path:'/passeios/', title:'Passeios em Jericoacoara | Turiva', description:'Conheça as opções de passeios e experiências em Jericoacoara e reserve pelo Turiva.'},
  {path:'/transfers/', title:'Transfers em Jericoacoara | Turiva', description:'Consulte opções de transfer para Jericoacoara e região pelo Turiva.'},
  {path:'/estacionamento/', title:'Estacionamento em Jericoacoara | Turiva', description:'Consulte as opções de estacionamento disponíveis pelo Turiva.'},
];
export function routeHtml(appHtml, origin, route) {
  const e = escapeHtml;
  let html = appHtml.replace(/<title>[\s\S]*?<\/title>/i, () => '<title>'+e(route.title)+'</title>');
  const attrs = [
    ['name','description',route.description],
    ['property','og:title',route.title],
    ['property','og:description',route.description],
    ['property','og:url',origin+route.path],
    ['name','twitter:title',route.title],
    ['name','twitter:description',route.description],
  ];
  for (const [key,name,value] of attrs) {
    const tag = '<meta '+key+'="'+name+'" content="'+e(value)+'" />';
    const pattern = new RegExp('<meta\\b[^>]*\\b'+key+'="'+name+'"[^>]*>', 'i');
    html = pattern.test(html) ? html.replace(pattern,()=>tag) : html.replace('</head>',()=>tag+'\n</head>');
  }
  html = html.replace(/<link\b[^>]*\brel="canonical"[^>]*>/gi,'');
  return html.replace('</head>',()=>'<link rel="canonical" href="'+e(origin+route.path)+'" />\n</head>');
}
export async function generateSeo({ rows, origin, dist, appHtml, includePosts = true }) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Origem inválida');
  origin = url.href.replace(/\/$/, '');
  const posts = includePosts ? publicPosts(rows) : [];
  const e = escapeHtml;
  const save = async (path, html) => {
    const dir = join(dist, path.replace(/^\//, ''));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), html);
  };
  const list = posts.map(p => '<li><a href="' + e(origin + postPath(p)) + '">' + e(p.title) + '</a></li>').join('');
  if (includePosts) await save('/descubra/', documentHtml({origin, path:'/descubra/', title:'Descubra a Vila | Turiva',
    description:'Publicações, novidades, eventos e promoções de Jericoacoara no Turiva.',
    body:'<h1>Descubra a Vila</h1><p>Publicações do Turiva.</p><ul>' + list + '</ul>'}));
  for (const p of posts) {
    const description = (p.body || [p.title,p.location].filter(Boolean).join(' — ')).replace(/\s+/g,' ').slice(0,160);
    const media = p.video ? '<video controls playsinline preload="metadata" src="' + e(p.video) + '"' + (p.image ? ' poster="' + e(p.image) + '"' : '') + '></video>' : p.image ? '<img src="' + e(p.image) + '" alt="' + e(p.title) + '">' : '';
    await save(postPath(p), documentHtml({origin,path:postPath(p),title:p.title+' | Turiva',description,image:p.image,
      body:'<article><h1>'+e(p.title)+'</h1>'+media+(p.location?'<p>'+e(p.location)+'</p>':'')+(p.body?'<p>'+e(p.body)+'</p>':'')+'</article>'}));
  }
  if (appHtml) {
    await save('/', routeHtml(appHtml, origin, {path:'/',title:'Jericoacoara: passeios, transfers e experiências | Turiva',description:'Planeje sua viagem a Jericoacoara com o Turiva: consulte passeios, transfers, estacionamento e novidades da vila. Reserve com operadores locais.'}));
    for (const route of publicRoutes) await save(route.path, routeHtml(appHtml, origin, route));
  }
  if(appHtml) for(const place of guidePlaces){
    const path=placePath(place.slug);
    const body='<main><nav><a href="/jericoacoara/">Guia Turiva</a></nav><h1>'+e(place.name)+'</h1><p>'+e(place.municipality)+' — '+e(place.type)+'</p><p>'+e(place.summary)+'</p><h2>Conheça este lugar</h2>'+place.sections.map(s=>'<section><h3>'+e(s.title)+'</h3><p>'+e(s.text)+'</p></section>').join('')+'<p><a href="'+e(place.source)+'">Fonte da informação</a></p><h2>Planeje a visita</h2><p>Consulte o roteiro, as condições de acesso e os serviços disponíveis. Confirme se a atração está incluída antes de reservar.</p><a href="/passeios/">Consultar passeios</a> · <a href="/transfers/">Consultar transfers</a><h2>Outros destinos relacionados</h2>'+place.related.map(findPlace).filter(Boolean).map(p=>'<p><a href="'+e(placePath(p.slug))+'">'+e(p.name)+'</a></p>').join('')+'<nav><a href="/jericoacoara/">Jericoacoara</a> · <a href="/prea/">Preá</a></nav></main>';
    const html=routeHtml(appHtml,origin,{path,title:place.name+': informações e curiosidades | Turiva',description:place.summary}).replace(/<div id="root"\s*>\s*<\/div>/,()=>'<div id="root">'+body+'</div>');
    if(!html.includes(body))throw new Error('Raiz HTML não encontrada para '+path);
    await save(path,html);
  }
  const paths = ['/', ...(appHtml ? [...publicRoutes.map(r=>r.path),...guidePlaces.map(p=>placePath(p.slug))] : []), ...(includePosts ? ['/descubra/', ...posts.map(postPath)] : [])];
  await writeFile(join(dist,'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>'<url><loc>'+e(origin+p)+'</loc></url>').join('')+'</urlset>\n');
  // Não bloquear URLs privadas por robots: isso não é controle de acesso nem noindex.
  await writeFile(join(dist,'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n');
  return posts.length;
}
async function main() {
  const domain = process.env.CUSTOM_DOMAIN?.trim();
  if (domain !== 'turivabrasil.com' && domain !== 'www.turivabrasil.com') {
    console.log('SEO de produção ignorado: domínio oficial não configurado.');
    return;
  }
  // Primeira entrega: corrigir 404 sem depender da API nem congelar posts.
  // Ativar publicação individual somente após sincronização de remoções.
  const appHtml = await readFile(join('dist','index.html'),'utf8');
  await generateSeo({rows:[],origin:'https://'+domain,dist:'dist',appHtml,includePosts:false});
  console.log('Rotas públicas SEO e sitemap gerados: '+publicRoutes.length);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
