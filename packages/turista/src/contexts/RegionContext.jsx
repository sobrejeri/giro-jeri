import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { api, usarCidade } from '../lib/api'
import { reverseGeocodeMunicipality } from '../lib/geoServices'
import { lojaAtual } from '../lib/lojaAtual'
import { cidadeSemCotacao } from '../lib/lojaAberta'
import { findRegionByCity, findRegionForCoords } from '../lib/cidadesAtendidas'

const RegionContext = createContext(null)
const STORAGE_KEY        = 'giro_region'
const STORAGE_KEY_COORDS = 'giro_user_coords'
const STORAGE_KEY_PLACE  = 'giro_user_place'
const STORAGE_KEY_MANUAL = 'giro_region_manual'

// Mora em lib/cidadesAtendidas.js; as telas seguem importando daqui.
export { findRegionByCity, findRegionForCoords }

export function RegionProvider({ children }) {
  const [region, setRegionState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      return saved ? JSON.parse(saved) : null
    } catch { return null }
  })
  useEffect(() => { usarCidade(region?.id) }, [region?.id])
  // `regions` são as que o cliente pode escolher; as outras só aparecem no seletor.
  // Na loja de uma agência valem só as cidades dela, tenham ou não serviço no site.
  const [todas, setTodas] = useState([])
  const [soEstas, limitarRegioes] = useState(null)
  const [regions, regionsEmpty] = useMemo(() => {
    const daLoja = soEstas ? todas.filter((r) => soEstas.includes(r.id)) : []
    return daLoja.length ? [daLoja, []] : [todas.filter((r) => !r.sem_servico), todas.filter((r) => r.sem_servico)]
  }, [todas, soEstas])
  // Antes de desenhar as telas: elas perguntam `aceitaCotacao()` ao abrir.
  cidadeSemCotacao(todas.find((r) => r.id === region?.id)?.sem_cotacao)
  const [showPicker, setShowPicker] = useState(false)
  const [detecting, setDetecting] = useState(false)
  // 'fora' (cidade não atendida), 'permissao' (GPS negado) ou 'falha' (sem sinal).
  const [outsideError, setOutsideError] = useState(null)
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

  // A lista muda quando uma agência passa a atender outra cidade: além da
  // abertura do app, ela é buscada de novo ao abrir o seletor.
  const [regionsError, setRegionsError] = useState(false)
  const buscadaEm = useRef(0)
  const loadRegions = useCallback(() => {
    buscadaEm.current = Date.now()
    setRegionsError(false)
    return api.getRegions().then((data) => {
      if (!Array.isArray(data)) throw new Error('regioes')
      setTodas(data)
    }).catch(() => { buscadaEm.current = 0; setRegionsError(true) })
  }, [])
  useEffect(() => { loadRegions() }, [loadRegions])
  useEffect(() => {
    if (showPicker && Date.now() - buscadaEm.current > 60_000) loadRegions()
  }, [showPicker, loadRegions])

  // Cidade guardada no aparelho que ficou sem serviços: deixa de valer, e o
  // cliente escolhe outra. Na loja, a cidade é a da agência (LojaContext).
  const [cidadeParada, setCidadeParada] = useState(null)
  useEffect(() => {
    const parada = !lojaAtual() && regionsEmpty.find((r) => r.id === region?.id)
    if (!parada) return
    setCidadeParada(parada.name)
    setRegionState(null)
    try { localStorage.removeItem(STORAGE_KEY) } catch {}
  }, [region, regionsEmpty])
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
    setOutsideError(null)
    setCidadeParada(null)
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
    let   found = info?.city ? findRegionByCity(info.city, regions, { estado: info.label?.split(', ')[1], lat, lon }) : null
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
    if (!navigator.geolocation) { setOutsideError('falha'); return }
    explicitGPS.current = true
    setDetecting(true)
    setOutsideError(null)

    async function onSuccess({ coords }) {
      // Detecção explícita pelo usuário → assume o controle do GPS (não é auto).
      const found = await applyCoords(coords.latitude, coords.longitude)
      explicitGPS.current = false
      setDetecting(false)
      if (found === null) setOutsideError('fora')
    }

    function onError(err) {
      if (err.code === 1) {
        // Permissão negada — para imediatamente
        explicitGPS.current = false
        setDetecting(false)
        setOutsideError('permissao')
        return
      }
      // Timeout/indisponível — tenta sem alta precisão
      navigator.geolocation.getCurrentPosition(
        onSuccess,
        () => { explicitGPS.current = false; setDetecting(false); setOutsideError('falha') },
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

  const openPicker = useCallback(() => { setOutsideError(null); setShowPicker(true) }, [])

  // Filtro de serviços é por MUNICÍPIO (region_id) — sem raio/lat-lon. A lista
  // reflete a região escolhida/detectada, não a distância do GPS do usuário.
  const getServiceQuery = useCallback(() => {
    return region?.id ? { region_id: region.id } : {}
  }, [region])

  return (
    <RegionContext.Provider value={{
      region, regions, regionsEmpty, todasRegioes: todas, limitarRegioes, cidadeParada, regionsError, loadRegions, selectRegion,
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

