import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { MapPin, Navigation, X, Check, Search, AlertCircle, Loader } from 'lucide-react'
import { useRegion, findRegionByCity } from '../contexts/RegionContext'
import { getPlaceSuggestions, getPlaceDetails, reverseGeocodeMunicipality } from '../lib/geoServices'
import { normalizarLugar } from '../lib/pontosTuristicos'

export default function RegionPicker() {
  const { t } = useTranslation()
  const { regions, region, selectRegion, detectGPS, detecting, showPicker, setShowPicker, outsideError, setOutsideError } = useRegion()

  const [query, setQuery]         = useState('')
  const [results, setResults]     = useState([])
  const [searching, setSearching] = useState(false)
  const [noMatch, setNoMatch]     = useState(false)
  const reqRef = useRef(null)
  const pickSeq = useRef(0)
  const inputRef    = useRef(null)

  const canClose = !!region

  useEffect(() => {
    if (!showPicker) return
    setQuery('')
    setResults([])
    setNoMatch(false)
    const timer = setTimeout(() => inputRef.current?.focus(), 300)
    return () => { clearTimeout(timer); reqRef.current?.abort(); pickSeq.current++ }
  }, [showPicker])

  const handleSearch = useCallback((value) => {
    setQuery(value)
    setNoMatch(false)
    setResults([])
    pickSeq.current++
    reqRef.current?.abort()
  }, [])

  useEffect(() => {
    setResults([])
    if (!showPicker || query.trim().length < 2) { setSearching(false); return }
    const controller = new AbortController()
    reqRef.current = controller
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const data = await getPlaceSuggestions(query, {
          lat: region?.center_latitude, lon: region?.center_longitude,
        }, controller.signal)
        if (!controller.signal.aborted) setResults(data)
      } catch {}
      if (!controller.signal.aborted) setSearching(false)
    }, 500)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, showPicker, region?.center_latitude, region?.center_longitude])

  const termos = normalizarLugar(query).split(' ').filter(Boolean)
  const regioesVisiveis = regions.filter(r => termos.every(termo =>
    normalizarLugar([r.name, r.city, r.state].filter(Boolean).join(' ')).includes(termo)))
  function escolherRegiao(r) {
    reqRef.current?.abort()
    pickSeq.current++
    selectRegion(r)
  }

  async function handleResult(r) {
    const seq = ++pickSeq.current
    // Região já cadastrada pelo nome tem prioridade, inclusive Preá e Vila.
    let found = regions.find(reg => normalizarLugar(reg.name) === normalizarLugar(r.main_text))
      || findRegionByCity(r.main_text, regions)
      || (r.city && findRegionByCity(r.city, regions))
    if (!found) {
      let lat = r.lat == null ? NaN : Number(r.lat), lon = r.lon == null ? NaN : Number(r.lon)
      if (r._source === 'google' && !Number.isFinite(lat)) {
        const detail = await getPlaceDetails(r.place_id).catch(() => null)
        if (detail) { lat = Number(detail.lat); lon = Number(detail.lon) }
      }
      const info = Number.isFinite(lat) && Number.isFinite(lon)
        ? await reverseGeocodeMunicipality(lat, lon).catch(() => null) : null
      found = info?.city && findRegionByCity(info.city, regions)
    }
    if (seq !== pickSeq.current) return
    if (found) {
      escolherRegiao(found)
      setResults([])
      setQuery('')
    } else {
      setNoMatch(true)
      setResults([])
    }
  }

  if (!showPicker) return null

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 lg:z-[75] lg:backdrop-blur-sm"
        onClick={canClose ? () => setShowPicker(false) : undefined}
      />
      {/* PC: janela no centro da tela (não gaveta cortada embaixo), acima do aviso de métricas. */}
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white rounded-t-3xl z-50 lg:z-[76] lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:max-w-[560px] lg:rounded-3xl lg:shadow-2xl lg:max-h-[86vh] lg:flex lg:flex-col lg:pt-3">
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-1 lg:hidden">
          <div className="w-10 h-1 bg-gray-200 rounded-full" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3">
          <div>
            <p className="text-[16px] font-bold text-gray-900">{t('pickersCmp.regionTitle')}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">{t('pickersCmp.regionSubtitle')}</p>
          </div>
          {canClose && (
            <button
              onClick={() => setShowPicker(false)}
              className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"
            >
              <X size={16} className="text-gray-500" />
            </button>
          )}
        </div>

        {/* Search box */}
        <div className="px-5 pb-3">
          <div className="flex items-center gap-2 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-100 focus-within:border-brand/40 focus-within:bg-white transition-colors">
            {searching
              ? <Loader size={16} className="text-gray-400 animate-spin shrink-0" />
              : <Search size={16} className="text-gray-400 shrink-0" />}
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder={t('pickersCmp.regionSearchPlaceholder')}
              className="min-w-0 flex-1 bg-transparent text-[16px] text-gray-900 placeholder-gray-400 outline-none"
            />
            {query && (
              <button onClick={() => handleSearch('')}>
                <X size={14} className="text-gray-400" />
              </button>
            )}
          </div>

          {/* Geocode results */}
          {results.length > 0 && (
            <div className="mt-2 bg-white rounded-2xl border border-gray-100 shadow-lg overflow-hidden">
              {results.map((r) => (
                <button
                  key={r.place_id}
                  onClick={() => handleResult(r)}
                  className="w-full flex items-start gap-3 px-4 py-3 text-left border-b border-gray-50 last:border-0 active:bg-gray-50 transition-colors"
                >
                  <MapPin size={14} className="text-brand shrink-0 mt-0.5" />
                  <span className="text-[13px] text-gray-800 leading-snug line-clamp-2">
                    {r.display_name}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* No match warning */}
          {(noMatch || outsideError) && (
            <div className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
              <AlertCircle size={15} className="text-amber-500 shrink-0 mt-0.5" />
              <p className="text-[12px] text-amber-700">
                {t('pickersCmp.outsideCoverage')}
              </p>
            </div>
          )}
        </div>

        {/* GPS button */}
        <div className="px-5 pb-3">
          <button
            onClick={() => { pickSeq.current++; reqRef.current?.abort(); setNoMatch(false); detectGPS() }}
            disabled={detecting}
            className="w-full flex items-center gap-3 bg-brand/10 text-brand rounded-2xl px-4 py-3.5 active:scale-[0.98] transition-transform disabled:opacity-60"
          >
            <div className="w-9 h-9 rounded-xl bg-brand/15 flex items-center justify-center shrink-0">
              {detecting
                ? <div className="w-4 h-4 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                : <Navigation size={17} />}
            </div>
            <div className="text-left">
              <p className="text-[13px] font-bold">{detecting ? t('pickersCmp.gpsDetecting') : t('pickersCmp.gpsButton')}</p>
              <p className="text-[11px] opacity-70">{t('pickersCmp.gpsSubtitle')}</p>
            </div>
          </button>
        </div>

        {/* Divider */}
        <div className="px-5 mb-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 h-px bg-gray-100" />
            <span className="text-[11px] text-gray-400">{t('pickersCmp.orChooseRegion')}</span>
            <div className="flex-1 h-px bg-gray-100" />
          </div>
        </div>

        {/* Region list */}
        <div className="px-5 pb-8 space-y-2 max-h-[30vh] overflow-y-auto lg:max-h-none lg:flex-1 lg:min-h-0 lg:grid lg:grid-cols-2 lg:gap-2 lg:space-y-0 lg:content-start lg:pb-5">
          {regions.length === 0 && (
            <p className="text-sm text-gray-400 text-center py-4">{t('pickersCmp.loadingRegions')}</p>
          )}
          {regioesVisiveis.map((r) => {
            const active = region?.id === r.id
            return (
              <button
                key={r.id}
                onClick={() => escolherRegiao(r)}
                className={`w-full flex items-center gap-3 rounded-2xl px-4 py-3 active:scale-[0.98] transition-all ${
                  active ? 'bg-brand text-white' : 'bg-gray-50 text-gray-900 lg:hover:bg-orange-50'
                }`}
              >
                <MapPin size={16} className={active ? 'text-white' : 'text-brand'} />
                <div className="flex-1 text-left">
                  <p className="text-[14px] font-semibold">{r.name}</p>
                  {r.state && (
                    <p className={`text-[11px] ${active ? 'text-white/70' : 'text-gray-400'}`}>
                      {r.city && r.city !== r.name ? `${r.city} · ${r.state}` : r.state}
                    </p>
                  )}
                </div>
                {active && <Check size={16} className="text-white" />}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

