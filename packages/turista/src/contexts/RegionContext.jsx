import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../lib/api'
import { reverseGeocodeMunicipality } from '../lib/geoServices'

const RegionContext = createContext(null)
const STORAGE_KEY        = 'giro_region'
const STORAGE_KEY_COORDS = 'giro_user_coords'
const STORAGE_KEY_PLACE  = 'giro_user_place'
const STORAGE_KEY_MANUAL = 'giro_region_manual'
const DEFAULT_RADIUS_KM  = 100

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371
  const dLat = (lat2 - lat1) * (Math.PI / 180)
  const dLon = (lon2 - lon1) * (Math.PI / 180)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function findRegionForCoords(lat, lon, regions) {
  let best = null
  let bestDist = Infinity
  for (const r of regions) {
    if (r.center_latitude == null || r.center_longitude == null) continue
    const d = haversineKm(lat, lon, r.center_latitude, r.center_longitude)
    const radius = r.radius_km ?? r.service_radius_km ?? DEFAULT_RADIUS_KM
    if (d <= radius && d < bestDist) {
      bestDist = d
      best = r
    }
  }
  return best
}

// Normaliza nomes para comparação (sem acento, minúsculo).
function normalizeName(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim()
}

// Casa um município detectado com a região cadastrada de mesmo município.
// Comparação EXATA (não "inclui") para não confundir "Jericoacoara" com
// "Jijoca de Jericoacoara". Tenta primeiro region.city, depois region.name.
export function findRegionByCity(city, regions) {
  if (!city) return null
  const target = normalizeName(city)
  return regions.find((r) => r.city && normalizeName(r.city) === target)
      || regions.find((r) => normalizeName(r.name) === target)
      || null
}

export function RegionProvider({ children }) {
  const [region, setRegionState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      return saved ? JSON.parse(saved) : null
    } catch { return null }
  })
  const [regions, setRegions] = useState([])
  const [showPicker, setShowPicker] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [outsideError, setOutsideError] = useState(false)
  const [userCoords, setUserCoords] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_COORDS)
      return saved ? JSON.parse(saved) : null
    } catch { return null }
  })
  const [userPlace, setUserPlace] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY_PLACE) || null } catch { return null }
  })
  // Região escolhida manualmente tem prioridade sobre o GPS: enquanto ativa, o
  // filtro usa só region_id (ignora lat/lon) e o GPS em segundo plano não a
  // sobrescreve. Sem isso, ao escolher uma cidade distante da posição atual a
  // lista vinha vazia (o backend filtra por proximidade quando recebe lat/lon).
  const [manualRegion, setManualRegion] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY_MANUAL) === '1' } catch { return false }
  })
  const manualRef = useRef(manualRegion)
  const coordsSeq = useRef(0)
  const explicitGPS = useRef(false)
  useEffect(() => { manualRef.current = manualRegion }, [manualRegion])

  useEffect(() => {
    api.getRegions().then((data) => {
      if (Array.isArray(data)) setRegions(data)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!region && regions.length > 0) setShowPicker(true)
  }, [region, regions])

  // Define a região. opts.manual=true (padrão) marca escolha explícita do
  // usuário; o GPS chama com manual:false para não “travar” o seguimento.
  const selectRegion = useCallback((r, opts = {}) => {
    const manual = opts.manual !== false
    if (manual) coordsSeq.current++
    setRegionState(r)
    setManualRegion(manual)
    manualRef.current = manual
    setOutsideError(false)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(r))
      localStorage.setItem(STORAGE_KEY_MANUAL, manual ? '1' : '0')
    } catch {}
    setShowPicker(false)
  }, [])

  const applyCoords = useCallback(async (lat, lon, opts = {}) => {
    const auto = opts.auto === true
    if (auto && explicitGPS.current) return undefined
    const seq = ++coordsSeq.current
    const next = { lat, lon }
    setUserCoords(next)
    try { localStorage.setItem(STORAGE_KEY_COORDS, JSON.stringify(next)) } catch {}
    // Detecção por MUNICÍPIO (sem raio): descobre a cidade real e casa com a
    // região de mesmo município. Em Cruz mostra Cruz — não "puxa" pra Jijoca.
    const info  = await reverseGeocodeMunicipality(lat, lon)
    if (seq !== coordsSeq.current) return undefined
    let   found = info?.city ? findRegionByCity(info.city, regions) : null
    // Geocoder indisponível (Google/Geoapify fora do ar) → casa pelo RAIO das
    // regiões cadastradas, senão o usuário em Jeri veria "fora da área" à toa.
    if (!found && !info?.city) found = findRegionForCoords(lat, lon, regions)
    // O GPS em segundo plano (auto) NÃO sobrescreve uma região escolhida à mão.
    // Detecção explícita (botão “usar minha localização”) sempre vale.
    if (found && !(auto && manualRef.current)) selectRegion(found, { manual: false })
    if (info?.label) {
      setUserPlace(info.label)
      try { localStorage.setItem(STORAGE_KEY_PLACE, info.label) } catch {}
    }
    return found
  }, [regions, selectRegion])

  const detectGPS = useCallback(() => {
    if (!navigator.geolocation) { setOutsideError(true); return }
    explicitGPS.current = true
    setDetecting(true)
    setOutsideError(false)

    async function onSuccess({ coords }) {
      // Detecção explícita pelo usuário → assume o controle do GPS (não é auto).
      const found = await applyCoords(coords.latitude, coords.longitude)
      explicitGPS.current = false
      setDetecting(false)
      if (found === null) setOutsideError(true)
    }

    function onError(err) {
      if (err.code === 1) {
        // Permissão negada — para imediatamente
        explicitGPS.current = false
        setDetecting(false)
        setOutsideError(true)
        return
      }
      // Timeout/indisponível — tenta sem alta precisão
      navigator.geolocation.getCurrentPosition(
        onSuccess,
        () => { explicitGPS.current = false; setDetecting(false); setOutsideError(true) },
        { timeout: 20000 }
      )
    }

    navigator.geolocation.getCurrentPosition(onSuccess, onError, {
      timeout:            15000,
      enableHighAccuracy: true,
      maximumAge:         30000,
    })
  }, [applyCoords])

  // Acompanha mudanças de localização em segundo plano, para manter
  // o header e o filtro sempre alinhados à posição real do turista.
  // Ignora micro-variações do GPS (jitter, ~<165m) — sem isso o setUserCoords
  // dispararia a cada leitura e recarregava as listas (tours) em loop.
  useEffect(() => {
    if (!navigator.geolocation || regions.length === 0) return
    let last = null
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const lat = coords.latitude, lon = coords.longitude
        if (last && Math.abs(last.lat - lat) < 0.0015 && Math.abs(last.lon - lon) < 0.0015) return
        last = { lat, lon }
        applyCoords(lat, lon, { auto: true })
      },
      () => {},
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [applyCoords, regions.length])

  const openPicker = useCallback(() => { setOutsideError(false); setShowPicker(true) }, [])

  // Filtro de serviços é por MUNICÍPIO (region_id) — sem raio/lat-lon. A lista
  // reflete a região escolhida/detectada, não a distância do GPS do usuário.
  const getServiceQuery = useCallback(() => {
    return region?.id ? { region_id: region.id } : {}
  }, [region])

  return (
    <RegionContext.Provider value={{
      region, regions, selectRegion,
      detectGPS, detecting, userCoords, userPlace,
      showPicker, setShowPicker, openPicker,
      outsideError, setOutsideError, manualRegion,
      findRegionForCoords, findRegionByCity, getServiceQuery,
    }}>
      {children}
    </RegionContext.Provider>
  )
}

export function useRegion() {
  const ctx = useContext(RegionContext)
  if (!ctx) throw new Error('useRegion must be used inside RegionProvider')
  return ctx
}

