import { guidePlaces, placePath } from './guidePlaces.mjs';
import { editorial } from './guideEditorial.mjs';
import { ehSobCotacao, linkCotacaoDoPasseio } from './sobCotacao.js';

const CONTENT_ORIGIN = 'https://conteudo.turivabrasil.com';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reserved = new Set(['jericoacoara', 'prea', 'admin', 'api', 'sitemap', 'novo']);
const regions = new Set(['jeri', 'prea', 'regiao']);

export const normalize = value => String(value ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const stop = new Set(('a o as os um uma ao aos de da do das dos em no na nos nas para pra por com ' +
  'e ou que qual quais como onde quando quanto eu posso quero saber sobre me tem fica fazer ir se sao ' +
  'jeri jericoacoara prea jijoca').split(' '));
const aliases = {
  atracoes: 'atracao', curiosidades: 'curiosidade', esportes: 'esporte', historias: 'historia',
  historico: 'historia', historica: 'historia', translado: 'transfer', translados: 'transfer',
  transfers: 'transfer', chegar: 'transporte', passeios: 'passeio', roteiros: 'roteiro',
  lagoas: 'lagoa', praias: 'praia', carros: 'carro', veiculos: 'veiculo',
  estacionar: 'estacionamento', estacionamentos: 'estacionamento', restaurantes: 'restaurante',
  bares: 'bar', kite: 'kitesurf', kitesurfe: 'kitesurf', eventos: 'evento', festas: 'festa',
  comer: 'gastronomia', comida: 'gastronomia', culinaria: 'gastronomia',
  custa: 'preco', custam: 'preco', precos: 'preco', valores: 'preco', valor: 'preco',
};

function terms(value) {
  return new Set(normalize(value).split(' ').filter(word => word && !stop.has(word))
    .map(word => aliases[word] || word));
}

export function matchesGuideText(value, query) {
  const wanted = terms(query);
  const haystack = terms(value);
  return [...wanted].every(term => haystack.has(term)) &&
    (wanted.size > 0 || !normalize(query) || normalize(value).includes(normalize(query)));
}

function rows(data, key = 'data') {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.[key]) && data.available !== false ? data[key] : [];
}
const clean = value => typeof value === 'string' ? value.trim() : '';

export function httpsUrl(value) {
  if (!clean(value)) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

// Somente os perfis retornados pelo catálogo público têm links no domínio de conteúdo.
export function directoryPlaces(destinations) {
  const places = guidePlaces.map(p => ({ ...p, link: placePath(p.slug) }));
  const slugs = new Set(places.map(p => p.slug));
  for (const p of rows(destinations)) {
    if (p?.is_published !== true || typeof p.slug !== 'string' || !clean(p.name) || !clean(p.summary) || !regions.has(p.region) ||
        !httpsUrl(p.source_url) || !SLUG.test(p.slug ?? '') || p.slug.length < 2 ||
        p.slug.length > 100 || slugs.has(p.slug) || reserved.has(p.slug)) continue;
    slugs.add(p.slug);
    places.push({
      ...p, source: httpsUrl(p.source_url), image: httpsUrl(p.image_url),
      sections: Array.isArray(p.sections) ? p.sections.filter(s => clean(s?.title) && clean(s?.text)) : [],
      external: CONTENT_ORIGIN + placePath(p.slug),
    });
  }
  return places;
}

export function namedPlaces(places, query) {
  const phrase = ' ' + normalize(query) + ' ';
  const exact = places.filter(place =>
    [place.name, place.slug].some(name => phrase.includes(' ' + normalize(name) + ' ')));
  if (exact.length) return exact;
  // “Buraco Azul” também deve encontrar os dois lugares ao pesquisar a partir do guia de Jeri.
  const words = terms(query);
  return places.filter(place => {
    const [first, second] = terms(place.slug);
    return second && words.has(first) && words.has(second);
  });
}

export function postLinks(post) {
  if (!UUID.test(post?.id ?? '')) return {};
  const canonical = CONTENT_ORIGIN + '/descubra/publicacao/' + post.id;
  return { external: post.public_url === canonical ? canonical : null, link: '/eventos/#publicacao-' + post.id };
}

export const knowledge = [
  {id:'roteiros',kind:'guia',title:'O que fazer em Jericoacoara',text:'Compare os roteiros Litoral Leste, Litoral Oeste e Barrinha. Confira as atrações e paradas de cada passeio, o tempo de duração, os itens incluídos e o tipo de veículo antes de reservar.',keywords:'roteiro roteiro de viagem passeio atrações lagoas praias litoral leste oeste barrinha',link:'/passeios',action:'Comparar passeios'},
  {id:'buggy',kind:'guia',title:'Como escolher um passeio de buggy ou 4x4',text:'Considere o número de passageiros, a duração e se o passeio é privativo ou compartilhado. Confira se os valores são por pessoa ou por veículo e quais despesas são cobradas à parte.',keywords:'buggy jardineira hilux 4x4 veículo privativo compartilhado preço valor',link:'/passeios',action:'Consultar opções'},
  {id:'chegada',kind:'guia',title:'Como chegar em Jericoacoara e organizar o transfer',text:'Informe origem, destino, data, horário, passageiros e bagagem. Se chegar de avião, confirme o horário do voo e o ponto de encontro. Os valores dependem da rota e do veículo.',keywords:'transfer transporte aeroporto fortaleza chegar deslocamento translado',link:'/transfers',action:'Consultar transfers'},
  {id:'parking',kind:'guia',title:'Estacionamento e chegada de carro',text:'Confira as regras de acesso ao destino, horários e condições do estacionamento. Consulte os locais e tarifas disponíveis na plataforma para o período desejado.',keywords:'estacionamento carro veículo acesso estacionar garagem',link:'/estacionamento',action:'Consultar estacionamentos'},
  {id:'noite',kind:'guia',title:'O que fazer à noite em Jeri',text:'Veja as publicações de gastronomia, bares, restaurantes, eventos e novidades no Descubra a Vila. Confirme datas e horários com os responsáveis, especialmente em feriados.',keywords:'noite noturna bar restaurante comida gastronomia evento reveillon festa',link:'/eventos',action:'Descubra a Vila'},
  {id:'reserva',kind:'guia',title:'O que conferir antes de reservar',text:'Confira data, horário, capacidade do veículo, embarque, itens incluídos e regras de alteração e cancelamento. Consulte os valores atuais na plataforma, não em publicações antigas.',keywords:'reserva cancelar cancelamento preço pagamento antecedência horário',link:'/cancelamento',action:'Ver política de cancelamento'},
];
const articleKinds = {
  historia: 'historia', curiosidade: 'curiosidade', natureza: 'natureza', cultura: 'cultura',
  visita: 'guia', gastronomia: 'gastronomia', roteiro: 'guia', faq: 'guia',
  eventos: 'evento', transporte: 'transporte',
};

export function isPublicArticle(article) {
  return article?.is_published === true && UUID.test(article.id ?? '') && !!clean(article.title) &&
    !!clean(article.body) && !!httpsUrl(article.source_url) && Object.hasOwn(articleKinds, article.category);
}

function transferRoutes(transfers) {
  return rows(transfers, 'routes').flatMap(parent => {
    if (parent?.is_active === false || !parent) return [];
    if (!Array.isArray(parent.transfer_routes)) return [parent];
    return parent.transfer_routes.filter(route => route?.is_active === true)
      .map(route => ({ ...route, transfers: parent }));
  });
}

export function buildIndex({ tours, transfers, posts, articles, destinations, places = directoryPlaces(destinations), linkedTours } = {}) {
  const bySlug = new Map(places.map(p => [p.slug, p]));
  const result = knowledge.map(item => ({
    ...item, destination: ['buggy', 'reserva'].includes(item.id) ? 'ambos' : 'jeri',
    topics: ({ roteiros: ['passeio'], noite: ['gastronomia', 'evento'], chegada: ['transporte'], parking: ['transporte'] })[item.id],
  }));
  for (const item of editorial) {
    const place = bySlug.get(item.placeSlug);
    result.push(place ? { ...item, link: place.link, destinationSlug: place.slug, action: 'Conhecer destino' } : item);
  }
  for (const p of places) {
    result.push({
      id: (p.external ? 'dynamic-place-' : 'place-') + p.slug, kind: 'local', placeSlug: p.slug,
      destination: p.region, title: p.name, text: p.summary,
      keywords: [p.slug, p.keywords, p.municipality, p.type, ...p.sections.map(s => s.title + ' ' + s.text)].join(' '),
      link: p.link, external: p.external, image: p.image, source: p.source, sourceLabel: p.sourceLabel,
      action: 'Conhecer destino', profile: true,
    });
  }

  // O vínculo vem do cadastro do passeio. A simples menção de um local no texto não define uma parada.
  const linkedPlace = bySlug.get(linkedTours?.slug);
  const linkedIds = new Set((linkedTours?.tours || []).map(t => t.id));
  for (const tour of rows(tours, 'tours')) {
    if (!UUID.test(tour?.id ?? '') || !clean(tour.name) || tour.is_active === false) continue;
    const place = linkedIds.has(tour.id) ? linkedPlace : null;
    result.push({
      id: 'tour-' + tour.id, kind: 'passeio', title: clean(tour.name),
      text: clean(tour.short_description) || 'Confira o roteiro e as condições no catálogo.',
      keywords: [tour.categories?.name, tour.regions?.name, ...(Array.isArray(tour.tags) ? tour.tags : []),
        place?.name, 'passeio roteiro'].join(' '),
      destinationSlug: place?.slug, destination: place?.region,
      image: httpsUrl(tour.cover_image_url), link: ehSobCotacao(tour) ? linkCotacaoDoPasseio(tour) : '/passeios/?passeio=' + tour.id,
      action: ehSobCotacao(tour) ? 'Consultar passeio sob cotação' : 'Ver passeio',
    });
  }
  for (const route of transferRoutes(transfers)) {
    if (!UUID.test(route?.id ?? '') || !clean(route.origin_name) || !clean(route.destination_name) ||
        route.transfers?.is_active === false) continue;
    result.push({
      id: 'route-' + route.id, kind: 'transfer', topics: ['transporte'],
      title: 'Transfer de ' + route.origin_name + ' para ' + route.destination_name,
      text: clean(route.description) || clean(route.transfers?.short_description) || 'Consulte veículos, datas e valores da rota.',
      keywords: 'transfer transporte ' + clean(route.transfers?.name), image: httpsUrl(route.cover_image_url),
      external: CONTENT_ORIGIN + '/transfers/' + route.id, action: 'Ver rota',
    });
  }
  for (const post of rows(posts)) {
    if (post?.is_published !== true || !UUID.test(post.id ?? '') || !clean(post.title)) continue;
    const place = bySlug.get(post.destination_slug);
    result.push({
      id: 'post-' + post.id, kind: 'publicacao', topics: post.kind === 'event' ? ['evento'] : [],
      title: clean(post.title), text: clean(post.body) || clean(post.location) || 'Veja a publicação no Descubra a Vila.',
      keywords: [post.location, 'publicação novidade', post.kind === 'event' ? 'evento' : 'promoção', place?.name].join(' '),
      destinationSlug: place?.slug, destination: place?.region, image: httpsUrl(post.image_url),
      date: clean(post.event_date || post.created_at).slice(0, 10), ...postLinks(post), action: 'Ver publicação',
    });
  }
  for (const article of rows(articles)) {
    const place = bySlug.get(article?.destination_slug);
    if (!place || !isPublicArticle(article)) continue;
    const anchor = '#conteudo-' + article.id;
    result.push({
      id: 'article-' + article.id, kind: articleKinds[article.category], topics: article.category === 'roteiro' ? ['passeio'] : [],
      destination: place.region, destinationSlug: place.slug, title: clean(article.title), text: clean(article.body),
      keywords: [place.name, place.keywords, article.category].join(' '), image: httpsUrl(article.image_url),
      source: httpsUrl(article.source_url), link: place.link ? place.link + anchor : null,
      external: place.external ? place.external + anchor : null, action: 'Ler no destino',
    });
  }

  return result.map(item => {
    const body = [item.title, item.text, item.keywords].join(' ');
    const location = normalize(body);
    const prea = /\bprea\b/.test(location);
    const jeri = /\b(jeri|jericoacoara|jijoca)\b/.test(location);
    return {
      ...item, destination: item.destination || (prea && jeri ? 'ambos' : prea ? 'prea' : jeri ? 'jeri' : 'indefinido'),
      terms: { title: terms(item.title), keywords: terms([item.keywords, item.kind, ...(item.topics || [])].join(' ')), body: terms(item.text) },
    };
  });
}

export function searchGuide(index, query, kind = 'todos', destination = 'todos', strictRegion = false) {
  const q = normalize(query);
  const words = terms(q);
  const hasPrea = /\bprea\b/.test(q);
  const hasJeri = /\b(jeri|jericoacoara|jijoca)\b/.test(q);
  const inferredRegion = hasPrea && hasJeri ? 'todos' : hasPrea ? 'prea' : hasJeri ? 'jeri' : destination;
  const selectedRegion = strictRegion && regions.has(destination);
  const region = selectedRegion ? destination : inferredRegion;
  const explicitSlug = destination.startsWith('destino:') ? destination.slice('destino:'.length) : '';
  const profiles = index.filter(item => item.profile).map(item => ({ slug: item.placeSlug, name: item.title }));
  const mentionedSlugs = new Set(q ? namedPlaces(profiles, q).map(place => place.slug) : []);
  const ranked = [];

  for (const item of index) {
    if (kind !== 'todos' && kind !== item.kind && !item.topics?.includes(kind)) continue;
    const slug = item.destinationSlug || item.placeSlug;
    const mentioned = mentionedSlugs.has(slug);
    if (explicitSlug ? slug !== explicitSlug :
        region !== 'todos' && item.destination !== region && (item.destination !== 'ambos' || region === 'regiao') && (selectedRegion || !mentioned)) continue;
    if (!words.size) {
      if (!explicitSlug && !q && kind === 'todos' && ['passeio', 'transfer', 'publicacao'].includes(item.kind)) continue;
      ranked.push({ item, matched: 0, score: Number(region === item.destination) });
      continue;
    }

    let score = 0;
    let matched = 0;
    for (const word of words) {
      const weight = item.terms.title.has(word) ? 8 : item.terms.keywords.has(word) ? 4 : item.terms.body.has(word) ? 2 : 0;
      if (weight) { matched++; score += weight; }
    }
    if (matched < Math.ceil(words.size / 2)) continue;
    if (normalize(item.title).includes(q)) score += 10;
    if (item.profile && mentioned) score += 18;
    ranked.push({ item, matched, score });
  }
  return ranked.sort((a, b) => b.matched - a.matched || b.score - a.score).map(entry => entry.item);
}
