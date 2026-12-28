import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { MapPin, Navigation, X, Check, Search, AlertCircle, Loader, ChevronRight } from 'lucide-react'
import { useRegion } from '../contexts/RegionContext'
import { getPlaceSuggestions } from '../lib/geoServices'
import { buscarCidades, estadoInicial, lugaresAtendidos, municipioDe, nomeEstado, porEstado } from '../lib/cidadesAtendidas'
import { useSheetSwipe } from '../lib/useSheetSwipe'

const AVISO_GPS = { fora: 'pickersCmp.outsideCoverage', permissao: 'pickersCmp.gpsBlocked', falha: 'pickersCmp.gpsFailed' }

export default function RegionPicker() {
  const { showPicker } = useRegion()
  return showPicker ? <Janela /> : null
}

/** Uma cidade (ou um lugar conhecido dentro dela) na lista. */
function Linha({ nome, detalhe, ativa, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-current={ativa || undefined}
      className={`w-full flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left active:scale-[0.99] transition ${ativa ? 'bg-brand text-white' : 'bg-gray-50 text-gray-900 lg:hover:bg-orange-50'}`}>
      <MapPin size={17} className={`shrink-0 ${ativa ? 'text-white' : 'text-brand'}`} />
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-semibold leading-tight">{nome}</span>
        {detalhe && <span className={`block text-[12px] mt-0.5 ${ativa ? 'text-white/80' : 'text-gray-500'}`}>{detalhe}</span>}
      </span>
      {ativa ? <Check size={18} className="shrink-0" /> : <ChevronRight size={16} className="shrink-0 text-gray-300" />}
    </button>
  )
}

/** Cidades que ainda não têm o que vender: ficam à vista, mas não dá para tocar. */
function SemServico({ titulo, nomes, folga }) {
  return (
    <div className={folga}>
      {titulo && <p className="pb-2 text-[13px] font-bold text-gray-500">{titulo}</p>}
      <ul aria-label={titulo || undefined} className="grid grid-cols-2 lg:grid-cols-3 gap-2">
        {nomes.map(([id, nome]) => (
          <li key={id} aria-disabled="true" className="min-h-10 flex items-center rounded-xl border border-dashed border-gray-200 px-3 py-2 text-[13px] leading-tight text-gray-500 select-none cursor-not-allowed">{nome}</li>
        ))}
      </ul>
    </div>
  )
}

function Janela() {
  const { t } = useTranslation()
  const { regions, regionsEmpty, regionsError, loadRegions, region, selectRegion, detectGPS, detecting, setShowPicker, outsideError, setOutsideError, userPlace, cidadeParada } = useRegion()

  const [query, setQuery]       = useState('')
  const [estado, setEstado]     = useState(null)
  const [lugares, setLugares]   = useState([])
  const [buscando, setBuscando] = useState(false)
  const inputRef = useRef(null)
  const chipRef  = useRef(null)
  const listaRef = useRef(null)

  const podeFechar = !!region
  const fechar = useCallback(() => { if (podeFechar) setShowPicker(false) }, [podeFechar, setShowPicker])
  const { dragRef, sheetStyle, backdropStyle } = useSheetSwipe(fechar)

  const estados = porEstado(regions, regionsEmpty)
  const marcado = estados.some((e) => e.estado === estado) ? estado : estadoInicial(region, regions, regionsEmpty)
  const { cidades = [], semServico = [] } = estados.find((e) => e.estado === marcado) || {}
  const texto   = query.trim()
  const achadas = buscarCidades(regions, texto)
  const semAchadas = buscarCidades(regionsEmpty, texto)
  // Só pergunta ao mapa quando o nome não é de uma cidade atendida: "Guriú" leva a Camocim.
  const procurarLugar = texto.length >= 3 && regions.length > 0 && !achadas.length && !semAchadas.length

  useEffect(() => {
    // No celular o teclado cobriria as cidades; no computador já dá para digitar.
    if (window.matchMedia?.('(pointer: fine)').matches) inputRef.current?.focus()
    const esc = (e) => { if (e.key === 'Escape') fechar() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [fechar])

  useEffect(() => { chipRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [marcado, regions.length, texto])
  useEffect(() => { listaRef.current?.scrollTo?.(0, 0) }, [marcado, texto])

  useEffect(() => {
    setLugares([])
    if (!procurarLugar) { setBuscando(false); return }
    const pedido = new AbortController()
    setBuscando(true)
    const espera = setTimeout(async () => {
      const perto = { lat: region?.center_latitude ?? undefined, lon: region?.center_longitude ?? undefined }
      const achados = await getPlaceSuggestions(texto, perto, pedido.signal).catch(() => [])
      if (pedido.signal.aborted) return
      setLugares(lugaresAtendidos(achados, regions))
      setBuscando(false)
    }, 450)
    return () => { clearTimeout(espera); pedido.abort() }
  }, [procurarLugar, texto, regions, region?.center_latitude, region?.center_longitude])

  const verCidades = <button type="button" onClick={() => setQuery('')} className="mt-4 h-11 px-5 rounded-full bg-gray-900 text-white text-[14px] font-bold">{t('pickersCmp.seeCities')}</button>
  const comEstado = (r) => [municipioDe(r), nomeEstado(r.state) || r.state].filter(Boolean).join(' · ')

  return (
    <>
      <div style={backdropStyle} className="fixed inset-0 bg-black/50 z-50 lg:z-[75] lg:backdrop-blur-sm" onClick={fechar} />
      {/* Celular: folha embaixo, com altura fixa (não pula ao trocar de estado). PC: janela no centro. */}
      <div className="fixed inset-0 z-50 lg:z-[76] flex items-end lg:items-center justify-center pointer-events-none">
        <div role="dialog" aria-modal="true" aria-label={t('pickersCmp.regionTitle')} style={sheetStyle}
          className="pointer-events-auto flex flex-col w-full max-w-[430px] h-[min(86dvh,680px)] bg-white rounded-t-3xl overflow-hidden lg:max-w-[600px] lg:h-[min(84vh,640px)] lg:rounded-3xl lg:shadow-2xl">
          <div ref={dragRef} className="shrink-0">
            <div className="flex justify-center pt-3 pb-1 lg:hidden"><div className="w-10 h-1 bg-gray-200 rounded-full" /></div>
            <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-3 lg:pt-5">
              <div>
                <p className="text-[18px] font-bold text-gray-900 leading-tight">{t('pickersCmp.regionTitle')}</p>
                <p className="text-[13px] text-gray-500 mt-0.5">{t('pickersCmp.regionSubtitle')}</p>
              </div>
              {podeFechar && (
                <button type="button" onClick={fechar} aria-label={t('pickersCmp.close')} className="w-9 h-9 shrink-0 rounded-full bg-gray-100 flex items-center justify-center">
                  <X size={16} className="text-gray-500" />
                </button>
              )}
            </div>
          </div>

          <div className="shrink-0 px-5 pb-3">
            <label className="flex items-center gap-2 bg-gray-50 rounded-2xl px-4 h-12 border border-gray-200 focus-within:border-brand/50 focus-within:bg-white transition-colors">
              {buscando ? <Loader size={17} className="text-gray-400 animate-spin shrink-0" /> : <Search size={17} className="text-gray-400 shrink-0" />}
              <input ref={inputRef} type="text" value={query} autoComplete="off" enterKeyHint="search"
                onChange={(e) => { setQuery(e.target.value); setOutsideError(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (achadas[0] || lugares[0])) selectRegion(achadas[0] || lugares[0].regiao) }}
                placeholder={t('pickersCmp.regionSearchPlaceholder')} aria-label={t('pickersCmp.regionSearchPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[16px] text-gray-900 placeholder-gray-400 outline-none" />
              {query && <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus() }} aria-label={t('pickersCmp.clear')} className="-mr-2 p-2"><X size={15} className="text-gray-400" /></button>}
            </label>
          </div>

          {!texto && (
            <div className="shrink-0">
              <div className="px-5 pb-4">
                <button type="button" onClick={detectGPS} disabled={detecting}
                  className="w-full h-12 flex items-center justify-center gap-2 bg-brand/10 text-brand rounded-2xl px-4 text-[14px] font-bold active:scale-[0.99] transition-transform disabled:opacity-60">
                  {detecting ? <Loader size={17} className="animate-spin" /> : <Navigation size={17} />}
                  {detecting ? t('pickersCmp.gpsDetecting') : t('pickersCmp.gpsButton')}
                </button>
                {(outsideError || cidadeParada) && !detecting && (
                  <p role="alert" className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-[13px] leading-snug text-amber-800">
                    <AlertCircle size={16} className="text-amber-500 shrink-0 mt-px" />
                    {outsideError && outsideError !== 'fora' ? t(AVISO_GPS[outsideError])
                      : (outsideError ? userPlace : cidadeParada) ? t('pickersCmp.noServicesIn', { city: outsideError ? userPlace : cidadeParada }) : t(AVISO_GPS.fora)}
                  </p>
                )}
              </div>
              {estados.length > 0 && (
                <>
                  <p className="px-5 pb-2 text-[13px] font-bold text-gray-900">{t('pickersCmp.state')}</p>
                  <div role="group" aria-label={t('pickersCmp.state')} className="flex gap-2 overflow-x-auto scrollbar-hide px-5 pb-4 lg:flex-wrap">
                    {estados.map((e) => {
                      const ativo = e.estado === marcado
                      return (
                        <button key={e.estado} ref={ativo ? chipRef : null} type="button" aria-pressed={ativo} onClick={() => setEstado(e.estado)}
                          className={`shrink-0 h-10 rounded-full px-4 text-[14px] font-semibold flex items-center gap-1.5 transition-colors ${ativo ? 'bg-gray-900 text-white' : e.cidades.length ? 'bg-white border border-gray-200 text-gray-700 lg:hover:border-gray-400' : 'bg-gray-50 text-gray-500 lg:hover:bg-gray-100'}`}>
                          {e.estado || t('pickersCmp.otherPlaces')}{e.cidades.length > 0 && <span className={`text-[12px] font-medium ${ativo ? 'text-white/60' : 'text-gray-400'}`}>{e.cidades.length}</span>}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Rolar a lista fecha o teclado, que cobriria as cidades de baixo. */}
          <div ref={listaRef} onTouchMove={() => { if (document.activeElement === inputRef.current) inputRef.current.blur() }}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {regions.length === 0 ? (
              regionsError ? (
                <div className="text-center py-8">
                  <p className="text-[14px] text-gray-600">{t('pickersCmp.regionsError')}</p>
                  <button type="button" onClick={loadRegions} className="mt-3 h-11 px-5 rounded-full bg-gray-900 text-white text-[14px] font-bold">{t('pickersCmp.tryAgain')}</button>
                </div>
              ) : <p className="text-[14px] text-gray-500 text-center py-8">{t('pickersCmp.loadingRegions')}</p>
            ) : !texto ? (
              <>
                {cidades.length > 0 ? (
                  <>
                    <p className="pb-2 text-[13px] font-bold text-gray-900">{t('pickersCmp.city')}</p>
                    <div className="space-y-2 lg:grid lg:grid-cols-2 lg:gap-2 lg:space-y-0">
                      {cidades.map((r) => <Linha key={r.id} nome={r.name} detalhe={municipioDe(r)} ativa={region?.id === r.id} onClick={() => selectRegion(r)} />)}
                    </div>
                  </>
                ) : (
                  <p className="text-[14px] text-gray-600">{t('pickersCmp.stateNoServices', { state: marcado || t('pickersCmp.otherPlaces') })}</p>
                )}
                {semServico.length > 0 && <SemServico titulo={t('pickersCmp.noServices')} nomes={semServico.map((r) => [r.id, r.name])} folga={cidades.length > 0 ? 'pt-6' : 'pt-4'} />}
              </>
            ) : (
              <div aria-live="polite" className="space-y-2">
                {achadas.map((r) => <Linha key={r.id} nome={r.name} detalhe={comEstado(r)} ativa={region?.id === r.id} onClick={() => selectRegion(r)} />)}
                {lugares.map((l) => <Linha key={l.id} nome={l.nome} detalhe={t('pickersCmp.placeIn', { city: l.regiao.name })} onClick={() => selectRegion(l.regiao)} />)}
                {!achadas.length && semAchadas.length > 0 && (
                  <p className="text-[15px] font-bold text-gray-900 pt-2">{t(semAchadas.length === 1 ? 'pickersCmp.noServicesHere' : 'pickersCmp.noServicesThere', { city: semAchadas[0].name })}</p>
                )}
                {semAchadas.length > (achadas.length ? 0 : 1) && <SemServico titulo={achadas.length ? t('pickersCmp.noServices') : ''} nomes={semAchadas.slice(0, 12).map((r) => [r.id, [r.name, comEstado(r)].filter(Boolean).join(' · ')])} folga={achadas.length ? 'pt-4' : ''} />}
                {!achadas.length && semAchadas.length > 0 && verCidades}
                {!achadas.length && !semAchadas.length && !lugares.length && (buscando
                  ? <p className="text-[14px] text-gray-500 text-center py-8">{t('pickersCmp.searching')}</p>
                  : (
                    <div className="text-center py-8">
                      <p className="text-[15px] font-bold text-gray-900">{t('pickersCmp.notServed', { place: texto })}</p>
                      <p className="mt-1 text-[13px] text-gray-500">{t('pickersCmp.notServedHint')}</p>
                      {verCidades}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
