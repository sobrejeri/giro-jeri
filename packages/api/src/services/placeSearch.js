import { buscarMunicipios, buscarLocalOnline, normalizarLocal } from './regionLocations.js';
import { buscarPontosOsm } from './placeCatalog.js';

const JERI_LL = { lat: -2.7976, lng: -40.5147 };
const timeout = () => AbortSignal.timeout(6000);

export async function procurarLugares(input, { key = process.env.GOOGLE_MAPS_API_KEY, fetcher = fetch, center = JERI_LL, online = buscarLocalOnline, municipios = buscarMunicipios, catalogo = async()=>[], osm = buscarPontosOsm } = {}) {
  const q = String(input || '').trim();
  if (q.length < 2 || q.length > 150) return [];
  const converter=p=>({id:p.place_id,label:p.name,sublabel:p.sublabel||[p.city&&p.city!==p.name?p.city:null,p.uf||p.state].filter(Boolean).join(', '),full:p.display_name||p.name,lat:p.lat,lon:p.lon,city:p.city,source:p.source});
  // Pontos locais verificados funcionam mesmo quando a API de mapa está indisponível.
  const locais=osm(q,center);
  if(locais.length&&(!key||locais.some(p=>normalizarLocal(p.name)===normalizarLocal(q)||(normalizarLocal(q).includes(' ')&&normalizarLocal(p.name).includes(normalizarLocal(q))))))return locais.map(converter);
  if (key) {
    try {
      const res = await fetcher('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
        signal: timeout(),
        body: JSON.stringify({ input: q, languageCode: 'pt-BR', regionCode: 'BR', includedRegionCodes: ['br'],
          locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: 50000 } }
        }),
      });
      if (res.ok) {
        const body = await res.json();
        const hits = (body.suggestions || []).map(s => s.placePrediction).filter(p => p?.placeId && p.text?.text)
          .map(p => ({ id: p.placeId, label: p.structuredFormat?.mainText?.text || p.text.text,
            sublabel: p.structuredFormat?.secondaryText?.text || '', full: p.text.text, source: 'google' }));
        if (hits.length) return hits;
      }
      {
        // A resposta vazia na API nova também pode ocultar a busca legada.
        const url = new URL('https://maps.googleapis.com/maps/api/place/autocomplete/json');
        url.search = new URLSearchParams({ input: q, components: 'country:br', location: center.lat + ',' + center.lng,
          radius: '50000', language: 'pt-BR', key });
        const legacy = await fetcher(url, { signal: timeout() });
        if (legacy.ok) {
          const body = await legacy.json();
          const hits = (body.predictions || []).filter(p => p.place_id && p.description).map(p => ({
            id: p.place_id, label: p.structured_formatting?.main_text || p.description,
            sublabel: p.structured_formatting?.secondary_text || '', full: p.description, source: 'google'
          }));
          if (hits.length) return hits;
        }
      }
    } catch { /* provider unavailable: try the next source */ }
  }
  // Geoapify is an authorized online alternative when configured. The local
  // municipality dataset works without a key, never pretending streets are known.
  const local = municipios(q, 6);
  let remote = [], registrado=[];
  await Promise.all([Promise.resolve().then(async()=>{try{remote=(await online(q)).results||[]}catch{}}),Promise.resolve().then(async()=>{try{registrado=await catalogo(q,center)||[]}catch{}})]);
  // Municípios já materializados no catálogo não precisam aparecer em duplicidade.
  const chaves=new Set(registrado.map(p=>[p.name,p.city,p.state].join('|')));
  const seen = new Set();
  return [...locais, ...remote, ...registrado, ...local.filter(p=>!chaves.has([p.name,p.city,p.state].join('|')))].filter(p => {
    if (!p.place_id || !p.name || seen.has(p.place_id)) return false;
    seen.add(p.place_id); return true;
  }).slice(0, 12).map(converter);
}

export function centroDaBusca(rawLat, rawLon) {
  if (rawLat == null || rawLon == null || rawLat === '' || rawLon === '') return JERI_LL;
  const lat = Number(rawLat), lng = Number(rawLon);
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180 ? { lat, lng } : JERI_LL;
}

export async function municipioPorCoordenadas(lat, lon, { key = process.env.GOOGLE_MAPS_API_KEY, geoKey = process.env.GEOAPIFY_API_KEY, fetcher = fetch } = {}) {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null;
  if (key) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.search = new URLSearchParams({ latlng: lat + ',' + lon, language: 'pt-BR', key });
      const res = await fetcher(url, { signal: timeout() });
      if (res.ok) {
        const body = await res.json();
        const comps = (body.results || []).flatMap(r => r.address_components || []);
        const component = type => comps.find(c => c.types?.includes(type));
        if (component('country')?.short_name === 'BR') {
          const city = component('administrative_area_level_2')?.long_name || component('locality')?.long_name;
          const state = component('administrative_area_level_1')?.short_name;
          if (city) return { city, label: [city, state].filter(Boolean).join(', ') };
        }
      }
    } catch {}
  }
  if (geoKey) {
    try {
      const url = new URL('https://api.geoapify.com/v1/geocode/reverse');
      url.search = new URLSearchParams({ lat, lon, format: 'json', lang: 'pt', limit: '1', apiKey: geoKey });
      const res = await fetcher(url, { signal: timeout() });
      if (res.ok) {
        const body = await res.json();
        const p = body.results?.[0];
        const city = p?.city || p?.county;
        if (p?.country_code === 'br' && city) return { city, label: [city, p.state_code || p.state].filter(Boolean).join(', ') };
      }
    } catch {}
  }
  return null;
}

