// Gera páginas HTML públicas reais para o GitHub Pages, a partir do feed publicado.
// Executar depois de juntar os builds em dist/; não usa credenciais administrativas.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { guidePlaces, placePath, findPlace } from '../packages/turista/src/lib/guidePlaces.mjs';
import { editorial } from '../packages/turista/src/lib/guideEditorial.mjs';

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

const contentDirectory = 'https://conteudo.turivabrasil.com/destinos/';
const guideLink = '<a href="/eventos/?aba=guia">Guia e destinos</a>';
const sourceLink = (url, label) => {
  const href = safeMedia(url);
  return href ? '<a href="' + escapeHtml(href) + '" rel="external noreferrer">' +
    escapeHtml(label || 'Fonte da informação') + '</a>' : '';
};

function placeList(places) {
  return '<ul>' + places.map(place => '<li><a href="' + escapeHtml(placePath(place.slug)) + '">' +
    escapeHtml(place.name) + '</a> · ' + escapeHtml(place.municipality) + '</li>').join('') + '</ul>';
}

function guideHubBody(path) {
  const region = path === '/prea/' ? 'prea' : path === '/jericoacoara/' ? 'jeri' : null;
  const title = region === 'prea' ? 'Guia da Praia do Preá' :
    region === 'jeri' ? 'Guia de Jericoacoara' : 'Descubra a Vila';
  const places = region ? guidePlaces.filter(place => place.region === region) : guidePlaces;
  const articles = region ? editorial.filter(item => item.destination === region).slice(0, 3) : [];
  return '<main><h1>' + title + '</h1><nav aria-label="Guia regional">' +
    '<a href="/jericoacoara/">Jericoacoara</a> · <a href="/prea/">Preá</a> · ' + guideLink + '</nav>' +
    '<h2>Pontos turísticos</h2>' + placeList(places) +
    '<p><a href="' + contentDirectory + '">Consultar o cadastro de destinos da região</a></p>' +
    articles.map(item => '<section><h2>' + escapeHtml(item.title) + '</h2><p>' + escapeHtml(item.text) +
      '</p>' + sourceLink(item.source, item.sourceLabel) + '</section>').join('') +
    '<p><a href="/passeios/">Passeios</a> · <a href="/transfers/">Transfers</a></p></main>';
}

function placeBody(place) {
  const e = escapeHtml;
  const sections = place.sections.map(section => '<section><h3>' + e(section.title) + '</h3><p>' +
    e(section.text) + '</p>' + (section.source ? sourceLink(section.source, section.sourceLabel) : '') + '</section>').join('');
  const related = place.related.map(findPlace).filter(Boolean);
  return '<main><nav>' + guideLink + '</nav><h1>' + e(place.name) + '</h1><p>' + e(place.municipality) +
    ' · ' + e(place.type) + '</p><p>' + e(place.summary) + '</p><h2>Conheça este lugar</h2>' + sections +
    '<p>' + sourceLink(place.source, place.sourceLabel) + '</p><h2>Planeje a visita</h2>' +
    '<p><a href="/passeios/">Consultar passeios</a> · <a href="/transfers/">Consultar transfers</a></p>' +
    (related.length ? '<h2>Outros destinos relacionados</h2>' + placeList(related) : '') +
    '<nav><a href="/jericoacoara/">Jericoacoara</a> · <a href="/prea/">Preá</a></nav></main>';
}

function readableAppPage(shell, origin, route, body, schema) {
  const root = /<div id="root"\s*>\s*<\/div>/;
  let html = routeHtml(shell, origin, route);
  if (!root.test(html)) throw new Error('Raiz HTML não encontrada para ' + route.path);
  html = html.replace(root, () => '<div id="root">' + body + '</div>');
  // O splash do app depende de JavaScript. O guia também é legível com scripts desativados.
  const json = schema ? '<script type="application/ld+json">' + JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>' : '';
  return html.replace('</head>', () => '<noscript><style>#splash{display:none!important}</style></noscript>' + json + '</head>');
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
    for (const route of publicRoutes) {
      const isGuide = ['/prea/', '/jericoacoara/', '/eventos/'].includes(route.path);
      await save(route.path, isGuide ? readableAppPage(appHtml, origin, route, guideHubBody(route.path)) : routeHtml(appHtml, origin, route));
    }
    for (const place of guidePlaces) {
      const path = placePath(place.slug);
      const route = {path, title:place.name + ' | Guia Turiva', description:place.summary};
      const schema = {'@context':'https://schema.org', '@type':'TouristAttraction',
        name:place.name, description:place.summary, url:origin + path};
      await save(path, readableAppPage(appHtml, origin, route, placeBody(place), schema));
    }
  }
  const paths = ['/', ...(appHtml ? [...publicRoutes.map(r=>r.path),...guidePlaces.map(p=>placePath(p.slug))] : []), ...(includePosts ? ['/descubra/', ...posts.map(postPath)] : [])];
  await writeFile(join(dist,'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>'<url><loc>'+e(origin+p)+'</loc></url>').join('')+'</urlset>\n');
  // Não bloquear URLs privadas por robots: isso não é controle de acesso nem noindex.
  await writeFile(join(dist,'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n');
  return posts.length;
}
// Prévia do link das lojas (WhatsApp, Instagram…): uma página por agência, igual
// ao app, só com nome, descrição e foto dela no cabeçalho. Quem recebe o link vê
// a agência, não o Turiva. Se algo falhar, a loja continua abrindo como antes.
const slugLoja = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const LIMITE_FOTO = 600 * 1024; // acima disso o WhatsApp não mostra a imagem
async function fotoServe(url, buscar) {
  if (!safeMedia(url)) return false;
  try {
    const r = await buscar(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
    const n = Number(r.headers.get('content-length'));
    return r.ok && /^image\/(jpeg|png|webp)/.test(r.headers.get('content-type') || '') && !(n > LIMITE_FOTO);
  } catch { return false; }
}
export function lojaHtml(appHtml, origin, loja, slug, foto) {
  const nome = text(loja.nome).slice(0, 80);
  const descricao = (text(loja.texto) || `Passeios em ${text(loja.cidade) || 'Jericoacoara'}. Veja as opções e peça seu orçamento.`).replace(/\s+/g, ' ').slice(0, 160);
  let html = routeHtml(appHtml, origin, { path: `/loja/${slug}/`, title: nome, description: descricao });
  html = html.replace(/<meta\b[^>]*\b(?:property|name)="(?:og:image|twitter:image|og:site_name)[^"]*"[^>]*>\s*/gi, '');
  const imagem = foto || origin + '/og-cover.jpg';
  return html.replace('</head>', () => `<meta property="og:site_name" content="${escapeHtml(nome)}" />\n<meta property="og:image" content="${escapeHtml(imagem)}" />\n<meta name="twitter:image" content="${escapeHtml(imagem)}" />\n</head>`);
}
export async function gerarLojas({ api, origin, dist, appHtml, buscar = fetch }) {
  const r = await buscar(api.replace(/\/$/, '') + '/api/partner/lojas/publicas', { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('lista de lojas respondeu ' + r.status);
  const lojas = await r.json();
  if (!Array.isArray(lojas)) throw new Error('lista de lojas em formato inesperado');
  let total = 0;
  for (const loja of lojas) {
    const slugs = [...new Set((loja?.slugs || []).map((s) => String(s).toLowerCase()))].filter((s) => slugLoja.test(s) && !s.includes('..'));
    if (!slugs.length || !text(loja.nome)) continue;
    let foto = '';
    for (const f of [loja.foto, loja.capa]) if (!foto && await fotoServe(f, buscar)) foto = safeMedia(f);
    for (const slug of slugs) {
      const dir = join(dist, 'loja', slug);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'index.html'), lojaHtml(appHtml, origin, loja, slug, foto));
      total += 1;
    }
  }
  return total;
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
  try {
    if (process.env.VITE_API_URL) console.log('Prévias de lojas geradas: ' + await gerarLojas({ api: process.env.VITE_API_URL, origin: 'https://' + domain, dist: 'dist', appHtml }));
  } catch (e) { console.log('::warning::Prévia do link das lojas não gerada: ' + e.message); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
