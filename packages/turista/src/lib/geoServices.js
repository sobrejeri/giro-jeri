import { loadGoogleMaps } from '../components/GoogleMap'

const JERI = { lat: -2.7976, lng: -40.5147 }
const HAS_KEY  = !!import.meta.env.VITE_GOOGLE_MAPS_KEY
const API_BASE = import.meta.env.VITE_API_URL || ''

// ---------------------------------------------------------------------------
// Internal helpers — Google + server geocoding + Overpass nearby fallback
// ---------------------------------------------------------------------------

export async function googleSuggestions(input, center) {
  // Places API (New): AutocompleteSuggestion substitui o AutocompleteService
  // legado, que o Google bloqueou para chaves criadas após mar/2025.
  await loadGoogleMaps()
  const { AutocompleteSuggestion } = await window.google.maps.importLibrary('places')
  const lat = center.lat ?? JERI.lat
  const lng = center.lng ?? center.lon ?? JERI.lng
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input,
    language:            'pt-BR',
    region:              'br',
    includedRegionCodes: ['br'],
    locationBias:        { center: { lat, lng }, radius: 50000 },
  })
  return (suggestions || [])
    .map((s) => s.placePrediction)
    .filter(Boolean)
    .map((p) => ({
      place_id:       p.placeId,
      display_name:   p.text?.text ?? '',
      main_text:      p.mainText?.text ?? (p.text?.text ?? '').split(',')[0],
      secondary_text: p.secondaryText?.text ?? '',
      lat:            null,
      lon:            null,
      _source:        'google',
    }))
}

// ---------------------------------------------------------------------------
// getPlaceSuggestions
// ---------------------------------------------------------------------------

// Proxy uses Google, configured Geoapify, and a local municipality dataset.
async function serverSuggestions(input, center, signal) {
  const params = new URLSearchParams({ q: input, lat: center?.lat ?? JERI.lat, lon: center?.lng ?? center?.lon ?? JERI.lng })
  const res = await fetch(`${API_BASE}/api/transfers/places/autocomplete?${params}`, { signal })
  if (!res.ok) return []
  const data = await res.json()
  return (data?.predictions || []).map((p) => ({
    place_id:       p.id,
    display_name:   p.full || p.label,
    main_text:      p.label,
    secondary_text: p.sublabel || '',
    lat:            p.lat ?? null,
    lon:            p.lon ?? null,
    _source:        p.source,
    city:           p.city || null,
  }))
}

/** Sugestões de endereços: servidor primeiro; SDK Google como alternativa. */
export async function getPlaceSuggestions(input, center = JERI, signal) {
  if (String(input || '').trim().length < 2) return []
  try {
    const results = await serverSuggestions(input, center, signal)
    if (results.length) return results
  } catch {}
  if (signal?.aborted) return []
  if (HAS_KEY) {
    try { return await googleSuggestions(input, center) } catch {}
  }
  return []
}

// ---------------------------------------------------------------------------
// getPlaceDetails
// ---------------------------------------------------------------------------

/**
 * Detalhes (lat/lon/name) de um place_id Google.
 * SDK no navegador → proxy do servidor (quando a chave do cliente está
 * restrita mas o servidor tem chave própria).
 */
export async function getPlaceDetails(placeId) {
  if (HAS_KEY) {
    try {
      // Places API (New): classe Place substitui o PlacesService legado
      await loadGoogleMaps()
      const { Place } = await window.google.maps.importLibrary('places')
      const place = new Place({ id: placeId, requestedLanguage: 'pt-BR' })
      await place.fetchFields({ fields: ['location', 'displayName', 'formattedAddress'] })
      if (place.location) {
        return {
          name:    place.displayName ?? '',
          address: place.formattedAddress ?? '',
          lat:     String(place.location.lat()),
          lon:     String(place.location.lng()),
        }
      }
      throw new Error('sem_localizacao')
    } catch {
      // fall through to server proxy
    }
  }
  try {
    const res = await fetch(`${API_BASE}/api/transfers/places/details?place_id=${encodeURIComponent(placeId)}`)
    if (!res.ok) return null
    const data = await res.json()
    if (!data?.details) return null
    return {
      name:    '',
      address: data.details.address || '',
      lat:     String(data.details.lat),
      lon:     String(data.details.lon),
    }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// getNearbyLodging
// ---------------------------------------------------------------------------

/**
 * Lugares de hospedagem próximos.
 * Tenta Google Places; se falhar, usa Overpass.
 */
export async function getNearbyLodging(lat, lon, radiusKm = 10) {
  if (HAS_KEY) {
    try {
      // Places API (New): Place.searchNearby substitui o nearbySearch legado
      await loadGoogleMaps()
      const { Place } = await window.google.maps.importLibrary('places')
      const { places } = await Place.searchNearby({
        fields:               ['id', 'displayName', 'location', 'formattedAddress'],
        locationRestriction:  { center: { lat, lng: lon }, radius: Math.min(radiusKm * 1000, 50000) },
        includedPrimaryTypes: ['lodging'],
        maxResultCount:       20,
        language:             'pt-BR',
        region:               'br',
      })
      if (places?.length) {
        return places.map((p) => ({
          place_id:     p.id,
          display_name: p.displayName + (p.formattedAddress ? ', ' + p.formattedAddress : ''),
          lat:          String(p.location.lat()),
          lon:          String(p.location.lng()),
          _nearby:      true,
          _source:      'google',
        }))
      }
    } catch {
      // fall through to Overpass
    }
  }

  // Fallback: Overpass
  try {
    const radiusM = Math.round(radiusKm * 1000)
    const q = `[out:json][timeout:15];(node["tourism"~"hotel|hostel|guest_house|motel|pousada"](around:${radiusM},${lat},${lon});way["tourism"~"hotel|hostel|guest_house|motel|pousada"](around:${radiusM},${lat},${lon}););out center;`
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body:   q,
    })
    if (!res.ok) return []
    const data = await res.json()
    return (data.elements ?? [])
      .filter((e) => e.tags?.name)
      .map((e) => ({
        place_id:     e.id,
        display_name: e.tags.name,
        lat:          String(e.lat ?? e.center?.lat),
        lon:          String(e.lon ?? e.center?.lon),
        _nearby:      true,
        _source:      'osm',
      }))
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// reverseGeocode
// ---------------------------------------------------------------------------

/**
 * Geocodificação reversa — retorna "Cidade, UF" ou null.
 * Tenta Google Geocoder; se falhar, usa geocodificação do servidor.
 */
export async function reverseGeocode(lat, lon) {
  if (HAS_KEY) {
    try {
      const maps    = await loadGoogleMaps()
      const geocoder = new maps.Geocoder()
      const label = await new Promise((resolve, reject) => {
        geocoder.geocode({ location: { lat, lng: lon } }, (results, status) => {
          if (status !== maps.GeocoderStatus.OK || !results?.length) {
            reject(new Error(status))
            return
          }
          let locality = null
          let state    = null
          for (const result of results) {
            for (const comp of result.address_components) {
              if (
                !locality &&
                comp.types.some((t) =>
                  ['locality', 'sublocality_level_1', 'administrative_area_level_2'].includes(t)
                )
              ) {
                locality = comp.long_name
              }
              if (!state && comp.types.includes('administrative_area_level_1')) {
                state = comp.short_name
              }
            }
            if (locality && state) break
          }
          const l = [locality, state].filter(Boolean).join(', ') || null
          if (l) resolve(l)
          else reject(new Error('no_locality'))
        })
      })
      return label
    } catch {
      // fall through to server geocoder
    }
  }

  return (await municipioServidor(lat, lon))?.label || null
}

async function municipioServidor(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  try {
    const params = new URLSearchParams({ lat, lon })
    const res = await fetch(`${API_BASE}/api/transfers/places/reverse?${params}`, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return null
    return (await res.json()).details || null
  } catch { return null }
}

// ---------------------------------------------------------------------------
// reverseGeocodeMunicipality
// ---------------------------------------------------------------------------

/**
 * Geocodificação reversa focada no MUNICÍPIO (cidade) — para casar com as
 * regiões cadastradas pelo nome do município, sem depender de raio.
 * Retorna { city, label } ou null. `city` é o município
 * (administrative_area_level_2 no Google / city ou county na Geoapify);
 * `label` é "Município, UF" para exibição.
 */
export async function reverseGeocodeMunicipality(lat, lon) {
  if (HAS_KEY) {
    try {
      const maps     = await loadGoogleMaps()
      const geocoder = new maps.Geocoder()
      return await new Promise((resolve, reject) => {
        geocoder.geocode({ location: { lat, lng: lon } }, (results, status) => {
          if (status !== maps.GeocoderStatus.OK || !results?.length) {
            reject(new Error(status)); return
          }
          let city = null, state = null
          for (const result of results) {
            for (const comp of result.address_components) {
              if (!city && comp.types.includes('administrative_area_level_2')) city = comp.long_name
              if (!state && comp.types.includes('administrative_area_level_1')) state = comp.short_name
            }
            if (city && state) break
          }
          // Sem município no resultado → cai para a localidade
          if (!city) {
            for (const result of results) {
              for (const comp of result.address_components) {
                if (comp.types.includes('locality')) { city = comp.long_name; break }
              }
              if (city) break
            }
          }
          if (city) resolve({ city, label: [city, state].filter(Boolean).join(', ') })
          else reject(new Error('no_city'))
        })
      })
    } catch {
      // fall through to server geocoder
    }
  }

  return municipioServidor(lat, lon)
}

