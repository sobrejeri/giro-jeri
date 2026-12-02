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
function page(title, description, canonical, body, schema) {
  const json = schema ? '<script type="application/ld+json">' +
    JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>' : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">${json}<style>${style}</style></head><body>
<header><a href="${guideHref}">Descubra a Vila · Guia Turiva</a></header><main>${body}</main>
<footer><a href="${guideHref}">Explorar o Guia Turiva</a> · <a href="${SITE}/passeios/">Passeios</a> · <a href="${SITE}/transfers/">Transfers</a></footer></body></html>`;
}

export function renderDestinationIndex(places = []) {
  const links = guidePlaces.map(p => ({ name: p.name, url: SITE + placePath(p.slug) })).concat(places);
  const body = '<h1>Destinos do Guia Turiva</h1><ul>' + links.map(p =>
    '<li><a href="' + esc(p.url) + '">' + esc(p.name) + '</a></li>').join('') + '</ul>';
  return page('Destinos do Guia Turiva | Jericoacoara, Preá e região',
    'Escolha um destino para consultar informações e fontes sobre os atrativos da região.', ORIGIN + '/destinos/', body);
}

export function renderDestination(place, posts = [], articles = [], resourceHtml = '') {
  const intro = '<h1>' + esc(place.name) + '</h1><p>' + esc(place.municipality) + ' · ' + esc(place.type) +
    '</p><p>' + esc(place.summary) + '</p>';
  const sections = place.sections.map(s => '<section><h2>' + esc(s.title) + '</h2><p>' + esc(s.text) + '</p></section>').join('');
  const source = '<p><a href="' + esc(place.source_url) + '" rel="noopener noreferrer">Fonte da informação</a></p>';
  const visibleArticles = articles.map(publicArticle).filter(a => a && a.destination_slug === place.slug);
  const editorial = visibleArticles.length ? '<h2>Histórias e informações deste destino</h2>' + visibleArticles.map(a =>
    '<article id="conteudo-' + a.id + '"><h3>' + esc(a.title) + '</h3><p>' + esc(a.body) +
    '</p><a href="' + esc(a.source_url) + '" rel="noopener noreferrer">Fonte da informação</a></article>').join('') : '';
  const visiblePosts = posts.filter(post => post.is_published === true);
  const related = visiblePosts.length ? '<h2>Publicações deste destino</h2>' + visiblePosts.map(post => {
    let href = SITE + '/eventos/';
    if (uuid.test(post.id)) href = process.env.PUBLIC_SEO_ENABLED === 'true'
      ? ORIGIN + '/descubra/publicacao/' + post.id : href + '#publicacao-' + post.id;
    return '<article><h3>' + esc(post.title) + '</h3><p>' + esc(String(post.body || '').slice(0, 450)) +
      '</p><a href="' + esc(href) + '">Ver publicação</a></article>';
  }).join('') : '';
  const planner = '<p><a href="' + guideHref + '&amp;parada=' + esc(place.slug) + '#meu-roteiro">Adicionar ao meu roteiro</a></p>';
  return page(place.name + ' — guia e curiosidades | Turiva', place.summary.replace(/\s+/g, ' ').slice(0, 160), place.url,
    intro + sections + source + editorial + resourceHtml + planner + related, {
      '@context': 'https://schema.org', '@type': 'Place',
      name: place.name, url: place.url, description: place.summary,
    });
}
