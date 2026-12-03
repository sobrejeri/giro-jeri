import { z } from 'zod';
import { guidePlaces, findPlace, placePath } from '../../../turista/src/lib/guidePlaces.mjs';

export const ORIGIN = 'https://conteudo.turivabrasil.com';
export const SITE = 'https://turivabrasil.com';
export const dynamicGuideEnabled = () => process.env.PUBLIC_DESTINATION_SEO_ENABLED === 'true';
export const missingGuideTable = error => ['42P01', 'PGRST205'].includes(error?.code);
const reserved = new Set(['jericoacoara', 'prea', 'admin', 'api', 'sitemap', 'novo']);
export const validSlug = slug => typeof slug === 'string' && slug.length >= 2 && slug.length <= 100 &&
  /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && !findPlace(slug) && !reserved.has(slug);
export const knownSlugFormat = slug => Boolean(findPlace(slug)) || validSlug(slug);

const httpsUrl = z.string().trim().max(2000).url().refine(value => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch { return false; }
}, 'Informe uma URL HTTPS pública').nullable();
const section = z.object({
  title: z.string().trim().min(3).max(180),
  text: z.string().trim().min(10).max(6000),
}).strict();

export const destinationSchema = z.object({
  slug: z.string().refine(validSlug, 'Endereço inválido ou já reservado'),
  name: z.string().trim().min(2).max(150),
  municipality: z.string().trim().min(2).max(150),
  region: z.enum(['jeri', 'prea', 'regiao']),
  type: z.string().trim().min(2).max(100),
  summary: z.string().trim().min(10).max(2000),
  sections: z.array(section).max(20),
  source_url: httpsUrl,
  image_url: httpsUrl,
  is_published: z.boolean().default(false),
}).strict().superRefine((value, ctx) => {
  if (!value.is_published) return;
  if (!value.source_url) ctx.addIssue({ code: 'custom', path: ['source_url'], message: 'Informe uma fonte para publicar' });
  const titles = new Set(value.sections.map(s => s.title.toLocaleLowerCase('pt-BR')));
  if (titles.size < 2 || titles.size !== value.sections.length) {
    ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Inclua pelo menos duas seções com títulos distintos' });
  }
});

export const guideContentSchema = z.object({
  destination_slug: z.string().refine(knownSlugFormat, 'Endereço do destino inválido'),
  category: z.enum(['historia', 'curiosidade', 'natureza', 'cultura', 'visita', 'gastronomia', 'roteiro', 'faq', 'eventos', 'transporte']),
  title: z.string().trim().min(1).max(180),
  body: z.string().trim().min(1).max(12000),
  source_url: httpsUrl.optional(),
  image_url: httpsUrl.optional(),
  video_url: httpsUrl.optional(),
  is_published: z.boolean().default(false),
}).strict().refine(value => !value.is_published || Boolean(value.source_url), {
  path: ['source_url'], message: 'Informe uma fonte para publicar',
});

export const destinationFields = 'slug,name,municipality,region,type,summary,sections,source_url,image_url,is_published';
export const articleFields = 'id,destination_slug,category,title,body,source_url,image_url,video_url,is_published,created_at,updated_at';
const destinationKeys = destinationFields.split(',');
const articleKeys = ['destination_slug', 'category', 'title', 'body', 'source_url', 'image_url', 'video_url', 'is_published'];
export const destinationUrl = slug => ORIGIN + '/destinos/' + slug + '/';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const selectKeys = (row, keys) => Object.fromEntries(keys.map(key => [key, row[key]]));

export function publicDestination(row) {
  if (row?.is_published !== true) return null;
  const result = destinationSchema.safeParse(selectKeys(row, destinationKeys));
  if (!result.success) return null;
  // Só a galeria comprova a autorização do arquivo. URLs legadas ficam no editor.
  return { ...result.data, image_url: null, url: destinationUrl(row.slug) };
}

function publicArticle(row) {
  if (row?.is_published !== true || !uuid.test(row.id)) return null;
  const result = guideContentSchema.safeParse(selectKeys(row, articleKeys));
  return result.success ? {
    id: row.id, ...result.data, image_url: null, video_url: null,
    created_at: row.created_at, updated_at: row.updated_at,
  } : null;
}

// PostgREST limita o número de linhas por resposta. Cada consulta avança pela
// chave primária imutável, inclusive quando o último item é despublicado.
export async function readGuidePages(buildQuery, key) {
  const size = 250;
  const rows = [];
  let cursor;
  for (;;) {
    let query = buildQuery().order(key).limit(size);
    if (cursor) query = query.gt(key, cursor);
    const { data, error } = await query;
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Resposta do guia inválida');
    rows.push(...data);
    if (data.length < size) return rows;
    const next = data.at(-1)[key];
    if (!next || next === cursor) throw new Error('Paginação do guia inválida');
    cursor = next;
  }
}

export async function isRegisteredDestination(db, slug, { publishedOnly = false } = {}) {
  if (findPlace(slug)) return true;
  if (!validSlug(slug)) return false;
  let query = db.from('guide_destinations').select('slug').eq('slug', slug);
  if (publishedOnly) query = query.eq('is_published', true);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function publishedDestinationMap(db, slugs) {
  const map = new Map();
  const dynamic = [];
  for (const slug of new Set(slugs)) {
    const fixed = findPlace(slug);
    if (fixed) map.set(slug, { slug, name: fixed.name, url: SITE + placePath(slug) });
    else if (dynamicGuideEnabled() && validSlug(slug)) dynamic.push(slug);
  }

  for (let i = 0; i < dynamic.length; i += 40) {
    const { data, error } = await db.from('guide_destinations').select(destinationFields)
      .eq('is_published', true).in('slug', dynamic.slice(i, i + 40));
    if (missingGuideTable(error)) break;
    if (error) throw error;
    for (const row of data || []) {
      const place = publicDestination(row);
      if (place) map.set(place.slug, { slug: place.slug, name: place.name, url: place.url });
    }
  }
  return map;
}

export async function resolvePublishedDestination(db, slug) {
  return (await publishedDestinationMap(db, [slug])).get(slug) || null;
}

export async function readPublicArticles(db, slug) {
  const build = () => {
    let query = db.from('guide_public_place_content').select(articleFields).eq('is_published', true);
    if (slug) query = query.eq('destination_slug', slug);
    return query;
  };
  const rows = await readGuidePages(build, 'id');
  return rows.map(publicArticle).filter(Boolean)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) || a.id.localeCompare(b.id));
}

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const guideHref = SITE + '/eventos/?aba=guia';
const style = 'body{margin:0;font:16px/1.65 system-ui,sans-serif;color:#202020;background:#f5f0e8}header,main,footer{max-width:1180px;margin:auto;padding:24px}header{font-weight:700}main{background:white;border:1px solid #e9e2d8;border-radius:24px;box-sizing:border-box}a{color:#994000}img,video{max-width:100%;max-height:65vh;object-fit:contain;border-radius:12px}h1,h2{line-height:1.3}h1{font-size:clamp(2rem,4vw,3rem)}p{white-space:pre-wrap;overflow-wrap:anywhere}section,article{border:1px solid #eee7df;border-radius:16px;padding:20px;margin:16px 0}figure{margin:0;min-width:0;overflow:hidden;border-radius:12px;background:#f8f6f2}figure img,figure video{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#202020}figcaption{padding:12px;overflow-wrap:anywhere;font-size:14px}.guide-gallery-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px}footer{font-size:14px}@media(max-width:600px){header,main,footer{padding:16px}main{border-radius:16px}section,article{padding:14px}}';
const destinationStyle = ".destination-page{background:#faf4ec;color:#20232a;font:15px/1.5 system-ui,sans-serif}.destination-page *{box-sizing:border-box}.destination-page a{color:#ad4300}.destination-page header{max-width:1120px;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px}.destination-page header a{text-decoration:none}.destination-page .brand{font-size:22px;font-weight:750;letter-spacing:-.8px;color:#20232a}.destination-page .brand b{color:#d54f00}.destination-page .iconlink{display:grid;place-items:center;width:40px;height:40px;flex:none;border-radius:50%;background:#ffe8d1;color:#ab4200}.destination-page svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.destination-page main{max-width:1120px;border:0;background:transparent;padding:0 18px 24px;display:flex;flex-direction:column;gap:20px}.destination-page h1{font-size:clamp(26px,4vw,40px);line-height:1.15;letter-spacing:-.7px;margin:0}.destination-page h2{font-size:19px;line-height:1.3;margin:0}.destination-page h3{font-size:16px;line-height:1.35;margin:0}.destination-page p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.destination-page .hero{position:relative;border-radius:20px;overflow:hidden;background:#f1e3d3}.destination-page .hero-media{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:thin;gap:8px}.destination-page .hero-media figure{flex:0 0 100%;scroll-snap-align:start;background:#241e1a;border-radius:0}.destination-page .hero-media img,.destination-page .hero-media video{display:block;width:100%;aspect-ratio:16/9;max-height:420px;object-fit:cover;border-radius:0}.destination-page .hero-media video{object-fit:contain}.destination-page .hero-media figcaption{background:#fff8f0;color:#53463b;font-size:12px;padding:8px 12px}.destination-page .category{position:absolute;left:12px;top:12px;background:#c34b00;color:white;border-radius:30px;font-size:12px;font-weight:700;padding:6px 12px;pointer-events:none}.destination-page .hero-empty{padding:22px;background:linear-gradient(120deg,#ffe5cd,#fff6e9);display:flex;gap:12px;align-items:center;color:#a33d00;font-weight:700}.destination-page .intro{display:grid;gap:8px}.destination-page .location{display:flex;gap:6px;align-items:center;color:#62564b;font-size:14px}.destination-page .location svg{color:#e85e08;width:17px;height:17px}.destination-page .summary{font-size:15px;color:#414047}.destination-page .facts{display:grid;gap:9px}.destination-page details{background:#fffdf9;border:1px solid #eddfd0;border-radius:15px;box-shadow:0 3px 10px #75410b08}.destination-page summary{list-style:none;cursor:pointer;padding:12px;display:flex;align-items:center;gap:11px}.destination-page summary::-webkit-details-marker{display:none}.destination-page .fact-icon{display:grid;place-items:center;flex:0 0 39px;height:39px;border-radius:12px;background:#ffe8d2;color:#be4c00}.destination-page .fact-text{flex:1;min-width:0;display:grid;gap:3px}.destination-page .fact-text strong{font-size:15px}.destination-page .preview{font-size:13px;color:#5b544e;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.destination-page .chevron{width:16px;height:16px;flex:none;color:#a54b12}.destination-page details[open] .chevron{transform:rotate(180deg)}.destination-page details[open] .preview{display:none}.destination-page .fact-body{padding:0 14px 14px 62px;color:#514942;font-size:14px}.destination-page .fact-body a{display:inline-block;margin-top:8px;font-weight:650}.destination-page .source{font-size:13px;text-decoration:underline;text-underline-offset:3px}.destination-page section,.destination-page article{padding:0;border:0;margin:0;background:transparent}.destination-page .section-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 10px}.destination-page .section-heading a{font-size:13px;font-weight:650;text-decoration:none}.destination-page .guide-gallery-grid,.destination-page .post-grid{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x proximity;padding:2px 0 8px;scrollbar-width:thin}.destination-page .guide-gallery-grid figure{flex:0 0 clamp(150px,46vw,250px);scroll-snap-align:start;background:#fffdf9;border:1px solid #eddfd0;border-radius:14px}.destination-page .guide-gallery-grid img,.destination-page .guide-gallery-grid video{aspect-ratio:16/10;object-fit:cover;background:#292929;border-radius:0;max-height:220px}.destination-page .guide-gallery-grid video{object-fit:contain}.destination-page figcaption{font-size:12px;padding:9px;color:#62564b}.destination-page .post-card{flex:0 0 clamp(180px,62vw,280px);scroll-snap-align:start;overflow:hidden;background:#fffdf9;border:1px solid #eddfd0;border-radius:15px;box-shadow:0 4px 10px #75410b0a}.destination-page .post-card>a{display:block;text-decoration:none;color:inherit;height:100%}.destination-page .post-card img,.destination-page .post-card video{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:0;background:#272727}.destination-page .post-card video{object-fit:contain}.destination-page .post-content{display:grid;gap:7px;padding:11px}.destination-page .post-meta{display:flex;gap:7px;align-items:center;color:#6c6259;font-size:11px}.destination-page .avatar{display:grid;place-items:center;width:25px;height:25px;border-radius:50%;background:#c84d00;color:white;font-weight:800}.destination-page .post-copy{font-size:13px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;color:#4e4841}.destination-page .read-link{font-weight:700;font-size:12px;color:#ad4300}.destination-page .editorial article{background:#fffdf9;border:1px solid #eddfd0;border-radius:14px;padding:14px;margin-top:10px}.destination-page .editorial p{margin:8px 0}.destination-page footer{max-width:1120px;padding:0 18px 104px;font-size:13px;color:#62564b}.destination-page .planner{position:sticky;bottom:0;z-index:5;background:#faf4eced;border-top:1px solid #eaded1;padding:10px 18px calc(10px + env(safe-area-inset-bottom));max-width:none;display:flex;justify-content:center}.destination-page .planner a{display:flex;align-items:center;justify-content:center;gap:10px;background:linear-gradient(110deg,#d84e00,#bf3d00);color:white;font-weight:750;text-decoration:none;padding:13px 20px;border-radius:28px;width:min(100%,680px);min-height:48px}.destination-page a:focus-visible,.destination-page summary:focus-visible{outline:3px solid #995000;outline-offset:3px}@media(min-width:768px){.destination-page main{gap:24px}.destination-page .facts{grid-template-columns:repeat(2,minmax(0,1fr))}.destination-page .hero-media figure{flex-basis:100%}.destination-page .guide-gallery-grid figure{flex-basis:250px}.destination-page .post-card{flex-basis:280px}.destination-page .summary{max-width:850px}}";
const glyph = name => '<svg aria-hidden="true" viewBox="0 0 24 24">' + ({
  back:'<path d="m15 18-6-6 6-6M9 12h11"/>',
  pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  map:'<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6-14v16"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  wave:'<path d="M2 17c3 0 3-3 6-3s3 3 6 3 3-3 6-3M2 21c3 0 3-3 6-3s3 3 6 3 3-3 6-3M4 10l4-5 5 7 3-4 4 5"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 6-5 4 4 3-3 5 4"/>',
}[name] || '') + '</svg>';
const mapHref = place => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place.name + ', ' + place.municipality + ', Ceará, Brasil');
function destinationMedia(item, place, { hero = false } = {}) {
  if (!item || !uuid.test(item.id) || !['image','video'].includes(item.media_type)) return '';
  const base = ORIGIN + '/api/guide-resources/' + place.slug + '/media/' + item.id;
  const caption = esc(item.caption || place.name);
  if (item.media_type === 'image') {
    return '<img ' + (hero ? 'fetchpriority="high"' : 'loading="lazy"') + ' src="' + esc(ORIGIN + '/midia-guia/' + place.slug + '/' + item.id) + '" alt="' + caption + '">';
  }
  return '<video controls playsinline preload="metadata" aria-label="' + caption + '" src="' + esc(base) + '#t=0.1"></video>';
}

function page(title, description, canonical, body, schema, destination = null) {
  const json = schema ? '<script type="application/ld+json">' +
    JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>' : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">${json}<style>${style}${destination ? destinationStyle : ''} </style></head><body${destination ? ' class="destination-page"' : ''}>
${destination ? `<header><a class="iconlink" href="${guideHref}" aria-label="Voltar ao Guia Turiva">${glyph('back')}</a><a class="brand" href="${SITE}/"><b>Turiva</b> Brasil</a><a class="iconlink" href="${guideHref}" aria-label="Pesquisar destinos">${glyph('search')}</a><a class="iconlink" href="${esc(mapHref(destination))}" rel="noopener noreferrer" aria-label="Localizar destino no mapa">${glyph('map')}</a></header>` : `<header><a href="${guideHref}">Descubra a Vila · Guia Turiva</a></header>`}<main>${body}</main>
<footer><a href="${guideHref}">Explorar o Guia Turiva</a> · <a href="${SITE}/passeios/">Passeios</a> · <a href="${SITE}/transfers/">Transfers</a></footer>${destination ? `<div class="planner"><a href="${guideHref}&amp;parada=${esc(destination.slug)}#meu-roteiro">${glyph('map')} Adicionar ao meu roteiro</a></div>` : ''}</body></html>`;
}

export function renderDestinationIndex(places = []) {
  const links = guidePlaces.map(p => ({ name: p.name, url: SITE + placePath(p.slug) })).concat(places);
  const body = '<h1>Destinos do Guia Turiva</h1><ul>' + links.map(p =>
    '<li><a href="' + esc(p.url) + '">' + esc(p.name) + '</a></li>').join('') + '</ul>';
  return page('Destinos do Guia Turiva | Jericoacoara, Preá e região',
    'Escolha um destino para consultar informações e fontes sobre os atrativos da região.', ORIGIN + '/destinos/', body);
}

export function renderDestination(place, posts = [], articles = [], resourceHtml = '', resources = {}) {
  const media = (resources.media || []).filter(item => uuid.test(item.id) && ['image','video'].includes(item.media_type));
  const heroItems = [...media.filter(item => item.media_type === 'image'), ...media.filter(item => item.media_type === 'video')].slice(0,5);
  const hero = heroItems.length ? '<div class="hero"><div class="hero-media" aria-label="Mídias do destino">' + heroItems.map((item, i) =>
    '<figure>' + destinationMedia(item, place, {hero:i===0}) + (item.credit ? '<figcaption>Crédito: ' + esc(item.credit) + '</figcaption>' : '') + '</figure>').join('') +
    '</div><span class="category">' + esc(place.type) + '</span></div>' :
    '<div class="hero hero-empty">' + glyph('photo') + '<span>' + esc(place.type) + ' · ' + esc(place.municipality) + '</span></div>';
  const intro = '<div class="intro"><h1>' + esc(place.name) + '</h1><p class="location">' + glyph('pin') + esc(place.municipality) + ' · ' + esc(place.type) +
    '</p><p class="summary">' + esc(place.summary) + '</p></div>';
  const sections = '<div class="facts">' + place.sections.map(s => {
    const title = s.title.toLocaleLowerCase('pt-BR');
    const location = /onde fica|localiza|como chegar/.test(title);
    const icon = location ? 'pin' : /encontrar|atividades|atrativos/.test(title) ? 'wave' : 'info';
    return '<details><summary><span class="fact-icon">' + glyph(icon) + '</span><span class="fact-text"><strong>' + esc(s.title) + '</strong><span class="preview">' + esc(s.text) +
      '</span></span><span class="chevron">' + glyph('down') + '</span></summary><div class="fact-body"><p>' + esc(s.text) + '</p>' +
      (location ? '<a href="' + esc(mapHref(place)) + '" rel="noopener noreferrer">Localizar no mapa</a>' : '') + '</div></details>';
  }).join('') + '</div>';
  const source = '<a class="source" href="' + esc(place.source_url) + '" rel="noopener noreferrer">Fonte da informação</a>';
  const visibleArticles = articles.map(publicArticle).filter(a => a && a.destination_slug === place.slug);
  const editorial = visibleArticles.length ? '<section class="editorial"><h2>Histórias e informações deste destino</h2>' + visibleArticles.map(a =>
    '<article id="conteudo-' + a.id + '"><h3>' + esc(a.title) + '</h3><p>' + esc(a.body) +
    '</p><a href="' + esc(a.source_url) + '" rel="noopener noreferrer">Fonte da informação</a></article>').join('') + '</section>' : '';
  const visiblePosts = posts.filter(post => post.is_published === true);
  const related = visiblePosts.length ? '<section id="publicacoes"><div class="section-heading"><h2>Publicações deste destino</h2><a href="' + SITE + '/eventos/">Ver novidades →</a></div><div class="post-grid">' + visiblePosts.map(post => {
    let href = SITE + '/eventos/';
    if (uuid.test(post.id)) href = process.env.PUBLIC_SEO_ENABLED === 'true'
      ? ORIGIN + '/descubra/publicacao/' + post.id : href + '#publicacao-' + post.id;
    const item = media.find(m => m.id === post.id);
    const preview = item?.media_type === 'image' ? destinationMedia(item, place) : item?.media_type === 'video' ? '<div class="hero-empty">' + glyph('photo') + ' Vídeo</div>' : '';
    const date = new Date(post.created_at);
    const label = post.created_at && Number.isFinite(date.getTime()) ? date.toLocaleDateString('pt-BR',{timeZone:'America/Fortaleza'}) : '';
    return '<article class="post-card"><a href="' + esc(href) + '">' + preview + '<div class="post-content"><div class="post-meta"><span class="avatar">T</span><span>Turiva Brasil' + (label ? ' · ' + esc(label) : '') +
      '</span></div><h3>' + esc(post.title) + '</h3><p class="post-copy">' + esc(String(post.body || '').slice(0, 450)) + '</p><span class="read-link">Ver publicação →</span></div></a></article>';
  }).join('') + '</div></section>' : '';
  return page(place.name + ' — guia e curiosidades | Turiva', place.summary.replace(/\s+/g, ' ').slice(0, 160), place.url,
    hero + intro + sections + source + resourceHtml + related + editorial, {
      '@context': 'https://schema.org', '@type': 'Place',
      name: place.name, url: place.url, description: place.summary,
    }, place);
}
