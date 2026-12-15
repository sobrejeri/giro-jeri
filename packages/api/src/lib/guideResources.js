import { ORIGIN, SITE, esc, glyph, validSlug } from './guideDestination.js';

export const GUIDE_MEDIA_BUCKET = 'guide-media';
export const MEDIA_LIMIT = 25 * 1024 * 1024;
export const mediaExtensions = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm',
};

export function matchesMediaType(buffer, type) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > MEDIA_LIMIT) return false;
  switch (type) {
    case 'image/jpeg': return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png': return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    case 'image/webp': return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    case 'video/mp4': return buffer.toString('ascii', 4, 8) === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|3gp.)$/.test(buffer.toString('ascii', 8, 12));
    case 'video/webm': return buffer.readUInt32BE(0) === 0x1a45dfa3 && buffer.subarray(4, 256).includes(Buffer.from('webm'));
    default: return false;
  }
}

export function storedMediaType(row) {
  return Object.entries(mediaExtensions).find(([type, ext]) =>
    row.object_path === `${row.destination_slug}/${row.id}.${ext}` && type.startsWith(row.media_type + '/')
  )?.[0];
}

// PostgREST caps each response. Order by a unique key as the tie-breaker
// so every item in a large gallery remains reachable.
export async function orderedRows(queryPage) {
  const rows = [];
  const size = 200;
  for (let from = 0; ; from += size) {
    const { data, error } = await queryPage().range(from, from + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

export async function listPublicGuideResources(db, slug) {
  const [media, tours] = await Promise.all([
    orderedRows(() => db.from('guide_public_destination_media')
      .select('id,media_type,caption,credit').eq('destination_slug', slug).order('sort_order').order('id')),
    orderedRows(() => db.from('guide_public_destination_tours')
      .select('tour_id,tour_name').eq('destination_slug', slug).order('sort_order').order('tour_id')),
  ]);
  return {
    media: media.map(item => ({ ...item, url: `${ORIGIN}/api/guide-resources/${slug}/media/${item.id}` })),
    tours: tours.map(item => ({ id: item.tour_id, name: item.tour_name, url: `${SITE}/passeios/?passeio=${item.tour_id}` })),
  };
}

// Only dynamic destination pages use this crawlable public image URL.
export function guideSeoImageUrl(slug, id) {
  if (!validSlug(slug) || typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return '';
  return ORIGIN + '/midia-guia/' + slug + '/' + id;
}
export function renderGuideResources({ media = [], tours = [] } = {}, seoSlug = null) {
  // Vídeo usa a primeira foto do destino como capa. Sem nenhuma foto, vira um
  // cartão na cor do destino que abre o vídeo no player do aparelho: o <video>
  // sem capa aparecia como um quadro preto no iPhone.
  const firstImage = media.find(item => item.media_type === 'image');
  const poster = firstImage ? (guideSeoImageUrl(seoSlug, firstImage.id) || firstImage.url) : '';
  const gallery = media.length ? '<section id="galeria"><h2>Galeria do destino</h2><div class="guide-gallery-grid">' + media.map(item => {
    const file = item.media_type === 'image'
      ? `<img loading="lazy" src="${esc(guideSeoImageUrl(seoSlug,item.id)||item.url)}" alt="${esc(item.caption)}">`
      : poster
        ? `<div class="video-slot"><span class="video-badge">${glyph('play')} Vídeo</span><video controls playsinline preload="metadata" poster="${esc(poster)}" aria-label="${esc(item.caption)}" style="max-width:100%" src="${esc(item.url)}"></video></div>`
        : `<a class="video-slot video-open" href="${esc(item.url)}" aria-label="Assistir: ${esc(item.caption)}"><span class="video-badge">${glyph('play')} Vídeo</span><span class="play-button">${glyph('play')}</span><span class="play-label">Assistir vídeo</span></a>`;
    return `<figure>${file}<figcaption>${esc(item.caption)}${item.credit ? ' · ' + esc(item.credit) : ''}</figcaption></figure>`;
  }).join('') + '</div></section>' : '';
  const related = tours.length ? '<section><h2>Passeios que passam aqui</h2><ul class="related-tours">' + tours.map(tour =>
    `<li><a href="${esc(tour.url)}"><span>${glyph('compass')}</span>${esc(tour.name)}</a></li>`).join('') + '</ul></section>' : '';
  return gallery + related;
}
