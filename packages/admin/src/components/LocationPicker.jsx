import { useState, useEffect, useRef } from 'react'
import { api } from '../lib/api'
import { Search, X, Loader, MapPin, CircleDot } from 'lucide-react'
import { interpretarCoordenadas } from '../lib/coordenadasLocal.js'

const ADMIN_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY

// Carrega o Google Maps SDK de forma lazy (sem pacote npm)
let _gmPromise = null
function loadAdminMaps() {
  if (!ADMIN_MAPS_KEY) return Promise.reject(new Error('no key'))
  if (window.google?.maps) return Promise.resolve(window.google.maps)
  if (_gmPromise) return _gmPromise
  _gmPromise = new Promise((resolve, reject) => {
    window.__giro_admin_gmcb = () => { delete window.__giro_admin_gmcb; resolve(window.google.maps) }
    const s = document.createElement('script')
    s.src = `https://maps.googleapis.com/maps/api/js?key=${ADMIN_MAPS_KEY}&libraries=places&callback=__giro_admin_gmcb&loading=async`
    s.onerror = () => { _gmPromise = null; reject() }
    document.head.appendChild(s)
  })
  return _gmPromise
}

// Preview com o Google Maps JS (mapa real, com marcador). Se a chave não
// existir ou o SDK falhar, cai para o embed do OpenStreetMap. Evitamos o
// Google Embed API: sem billing ele mostra o erro "não carregou o Google
// Maps corretamente" dentro do iframe, sem como detectar.
export function MapPreview({ lat, lon, radius = null, heightClass = 'h-[160px]', onPick = null }) {
  const mapRef = useRef(null)
  const onPickRef=useRef(onPick);onPickRef.current=onPick
  const [fallback, setFallback] = useState(!ADMIN_MAPS_KEY)

  useEffect(() => {
    if (!ADMIN_MAPS_KEY || lat == null || lon == null) return
    let alive = true
    loadAdminMaps()
      .then((maps) => {
        if (!alive || !mapRef.current) return
        // Zoom aproximado pela área de cobertura (raio em km) — sem raio, POI.
        const zoom = radius
          ? Math.max(7, Math.min(14, Math.round(13.5 - Math.log2(Math.max(radius, 2) / 2))))
          : 15
        const map = new maps.Map(mapRef.current, {
          center: { lat: Number(lat), lng: Number(lon) },
          zoom,
          disableDefaultUI: true,
          gestureHandling:  'cooperative',
        })
        new maps.Marker({ position: { lat: Number(lat), lng: Number(lon) }, map })
        if (onPick) map.addListener('click', (event) => {
          if (event.latLng) onPickRef.current?.({ lat: event.latLng.lat(), lon: event.latLng.lng(), source: 'manual', display_name: 'Ponto selecionado no mapa' })
        })
      })
      .catch(() => { if (alive) setFallback(true) })
    return () => { alive = false }
  }, [lat, lon, radius, Boolean(onPick)])

  if (lat == null || lon == null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return null

  if (fallback) {
    const delta = radius ? Math.min(radius / 111, 3) : 0.05
    const bbox = `${lon - delta},${lat - delta},${lon + delta},${lat + delta}`
    const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`
    return (
      <div className={`rounded-xl overflow-hidden border border-gray-700 ${heightClass} relative`}>
        <iframe title="mapa" src={src} className="w-full h-full" style={{ filter: 'invert(0.85) hue-rotate(180deg) brightness(0.9)' }} loading="lazy" />
        <div className="absolute bottom-2 right-2 bg-black/60 text-white text-[10px] px-2 py-1 rounded-lg">© OpenStreetMap</div>
      </div>
    )
  }

  return (
    <div className={`rounded-xl overflow-hidden border border-gray-700 ${heightClass}`}>
      <div ref={mapRef} className="w-full h-full" />
    </div>
  )
}

// Google Maps do navegador é a última alternativa se as credenciais do
// servidor não permitem consulta de mapa. Só ocorre após busca local vazia
// ou por botão explícito, e nunca envia coordenadas coladas ao provedor.
async function buscarNoMapaNavegador(q) {
  const maps=await loadAdminMaps()
  if(!maps.Geocoder)return []
  const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
  const palavras=norm(q).split(' ').filter(p=>p.length>1&&!['de','da','do','das','dos','em','brasil'].includes(p))
  return new Promise(resolve=>{
    const timeout=setTimeout(()=>resolve([]),6000)
    new maps.Geocoder().geocode({address:q,componentRestrictions:{country:'BR'},region:'br'},(items,status)=>{
      clearTimeout(timeout)
      if(status!=='OK'||!Array.isArray(items))return resolve([])
      resolve(items.filter(x=>!x.partial_match&&x.address_components?.some(c=>c.types?.includes('country')&&c.short_name==='BR'))
        .map(x=>{
          const c=t=>x.address_components.find(a=>a.types?.includes(t))
          const name=x.address_components[0]?.long_name||x.formatted_address
          const bolsa=norm(name+' '+x.formatted_address).split(' ')
          if(!palavras.every(p=>bolsa.includes(p)))return null
          return {place_id:'google:'+x.place_id,name,display_name:x.formatted_address,lat:x.geometry.location.lat(),lon:x.geometry.location.lng(),
            city:c('administrative_area_level_2')?.long_name||c('locality')?.long_name||null,state:c('administrative_area_level_1')?.long_name||null,
            uf:c('administrative_area_level_1')?.short_name||null,source:'google'}
        }).filter(Boolean).slice(0,6))
    })
  })
}

export function LocationSearch({ onSelect, onInvalidate }) {
  const [query, setQuery] = useState('')
  const [results,setResults] = useState([])
  const [loading,setLoading] = useState(false)
  const [open,setOpen] = useState(false)
  const [error,setError] = useState('')
  const [manual,setManual] = useState(false)
  const [lat,setLat] = useState(''), [lon,setLon] = useState('')
  const seq=useRef(0), debounceRef=useRef(null)
  const cache=useRef(new Map())
  useEffect(()=>()=>{clearTimeout(debounceRef.current);seq.current++},[])
  async function buscar(q,online=false,vez=++seq.current){
    const coord=interpretarCoordenadas(q)
    if(coord){
      if(coord.invalid){setResults([]);setError('As coordenadas estão fora dos limites válidos.');setOpen(false);setLoading(false);return}
      setResults([{...coord,source:'manual',place_id:'coord:'+coord.lat+','+coord.lon,display_name:'Usar coordenadas: '+coord.lat+', '+coord.lon}])
      setOpen(true);setLoading(false);setError('');return
    }
    setLoading(true);setOpen(true);setError('')
    try{
      let r=online?null:await api.searchRegionLocations(q,false)
      if(vez!==seq.current)return
      let lista=Array.isArray(r?.results)?r.results:[]
      // Municípios e regiões cadastradas têm prioridade. Só consulta serviços
      // de mapa quando a busca local não encontra nada (ou por botão).
      if(online||(!lista.length&&q.length>=3)){
        const chave=q.trim().toLowerCase()
        const memo=cache.current.get(chave)
        if(memo&&Date.now()-memo.em<5*60*1000)r=memo.r
        else {
          r=await api.searchRegionLocations(q,true)
          if(vez!==seq.current)return
          if(r?.unavailable&&ADMIN_MAPS_KEY){
            try{const alternativas=await buscarNoMapaNavegador(q);if(alternativas.length)r={unavailable:false,results:alternativas}}catch{}
          }
          if(vez!==seq.current)return
          if(!r?.unavailable&&cache.current.size<100)cache.current.set(chave,{r,em:Date.now()})
        }
        lista=Array.isArray(r?.results)?r.results:[]
      }
      if(vez!==seq.current)return
      setResults(lista)
      if(r?.unavailable)setError('Busca no mapa indisponível. Você pode colar as coordenadas ou informar latitude e longitude.')
    }catch(e){if(vez===seq.current){setResults([]);setError(e.message||'Não foi possível consultar localidades. Tente novamente.')}}
    finally{if(vez===seq.current)setLoading(false)}
  }
  function handleChange(val){
    setQuery(val);clearTimeout(debounceRef.current);const vez=++seq.current;setResults([]);setError('');setLoading(false)
    onInvalidate?.()
    if(val.trim().length<2){setOpen(false);return}
    if(interpretarCoordenadas(val)){buscar(val.trim(),false,vez);return}
    setOpen(true);setLoading(true);debounceRef.current=setTimeout(()=>buscar(val.trim(),false,vez),650)
  }
  function pick(r){
    if(r.lat==null||r.lon==null||!Number.isFinite(Number(r.lat))||!Number.isFinite(Number(r.lon))||Math.abs(Number(r.lat))>90||Math.abs(Number(r.lon))>180){
      setError('Local sem coordenadas válidas. Use a busca de endereço ou informe as coordenadas.');return
    }
    clearTimeout(debounceRef.current);seq.current++
    onSelect({...r,lat:Number(r.lat),lon:Number(r.lon)})
    setQuery(r.source==='manual'?Number(r.lat)+', '+Number(r.lon):r.display_name);setOpen(false);setLoading(false);setError('');setManual(false)
  }
  function manualPick(){
    if(!lat.trim()||!lon.trim())return
    const a=Number(lat.replace(',','.')),b=Number(lon.replace(',','.'))
    if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180){setError('Informe latitude e longitude válidas.');return}
    pick({lat:a,lon:b,name:interpretarCoordenadas(query)?undefined:query.trim()||undefined,display_name:'Coordenadas informadas',source:'manual'})
  }
  function enter(e){
    if(e.key!=='Enter')return
    e.preventDefault()
    const coord=interpretarCoordenadas(query)
    if(coord&&!coord.invalid){pick({...coord,display_name:'Coordenadas informadas',source:'manual'});return}
    if(query.trim().length>=2){clearTimeout(debounceRef.current);buscar(query.trim())}
  }
  return <div className="space-y-2 min-w-0">
    <label className="block text-xs font-medium text-gray-400">Buscar localização no mapa</label>
    <div className="flex items-center gap-2 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 focus-within:border-brand/60">
      {loading?<Loader size={15} className="text-gray-500 animate-spin shrink-0"/>:<Search size={15} className="text-gray-500 shrink-0"/>}
      <input type="text" value={query} onChange={e=>handleChange(e.target.value)} onKeyDown={enter} placeholder="Nome do lugar, endereço ou latitude, longitude" className="min-w-0 flex-1 bg-transparent text-base text-gray-200 placeholder-gray-600 outline-none" autoComplete="off"/>
      {query&&<button type="button" aria-label="Limpar busca" onClick={()=>handleChange('')}><X size={15}/></button>}
    </div>
    {open&&<div className="rounded-xl border border-gray-700 bg-gray-900 max-h-[220px] overflow-y-auto">
      {results.map(r=><button key={r.place_id} type="button" onClick={()=>pick(r)} className="w-full flex items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-800 border-b border-gray-800 last:border-0">
        <MapPin size={15} className="shrink-0 mt-0.5 text-brand"/><span className="text-sm text-gray-200">{r.display_name}<span className="block text-[11px] text-gray-400">{r.source==='regiao'?'Região cadastrada':r.source==='google'?'Google Maps':r.source==='geoapify'?'Endereço no mapa':r.source==='osm'?'Referência © OpenStreetMap (confirme o ponto exato)':r.source==='localidade'?'Localidade de referência Turiva':r.source==='manual'?'Ponto exato · clique para selecionar':'Município brasileiro'}</span></span>
      </button>)}
      {!loading&&!results.length&&<p className="p-3 text-xs text-gray-400">Nenhum ponto correspondente encontrado. Informe a cidade/estado ou cole as coordenadas.</p>}
    </div>}
    <div className="flex flex-wrap gap-3 text-xs font-semibold">
      <button type="button" disabled={loading||query.trim().length<3||!!interpretarCoordenadas(query)} onClick={()=>{clearTimeout(debounceRef.current);buscar(query.trim(),true)}} className="text-brand disabled:opacity-40">Buscar endereço no mapa</button>
      <button type="button" onClick={()=>setManual(v=>!v)} className="text-gray-300">Informar coordenadas</button>
    </div>
    {manual&&<div className="grid grid-cols-2 gap-2">
      <input aria-label="Latitude" placeholder="Latitude" value={lat} onChange={e=>setLat(e.target.value)} inputMode="decimal" className="min-w-0 rounded-lg bg-gray-900 border border-gray-700 p-2 text-base"/>
      <input aria-label="Longitude" placeholder="Longitude" value={lon} onChange={e=>setLon(e.target.value)} inputMode="decimal" className="min-w-0 rounded-lg bg-gray-900 border border-gray-700 p-2 text-base"/>
      <button type="button" onClick={manualPick} className="col-span-2 rounded-lg bg-brand p-2 text-sm font-bold text-white">Usar coordenadas</button>
    </div>}
    {error&&<p role="status" className="text-xs text-amber-300">{error}</p>}
    {results.some(r=>r.source==='geoapify')&&<p className="text-[10px] text-gray-400">Dados do mapa: Geoapify / OpenStreetMap.</p>}
  </div>
}

/**
 * Editor de localização opcional. Quando latitude/longitude/raio são null,
 * o componente exibe um aviso de "herdando da região" e oferece um botão
 * para sobrescrever. Quando há valores, mostra mapa, coords e slider de raio.
 *
 * Props:
 *   value:    { latitude, longitude, service_radius_km } — null/undefined = herda
 *   onChange: (next) => void — recebe o objeto completo (com nulls quando limpa)
 *   defaultRadius: número usado ao iniciar uma sobrescrita (default 50)
 */
export default function LocationPicker({ value, onChange, defaultRadius = 50 }) {
  const lat = value?.latitude  != null ? Number(value.latitude)  : null
  const lon = value?.longitude != null ? Number(value.longitude) : null
  const radius = value?.service_radius_km != null ? Number(value.service_radius_km) : null
  const hasOverride = lat != null && lon != null

  function handleLocationPick(coords) {
    onChange({
      latitude:          coords.lat,  // já é number
      longitude:         coords.lon,  // já é number
      service_radius_km: radius ?? defaultRadius,
    })
  }

  function clear() {
    onChange({ latitude: null, longitude: null, service_radius_km: null })
  }

  function startOverride() {
    onChange({ latitude: 0, longitude: 0, service_radius_km: defaultRadius })
  }

  if (!hasOverride) {
    return (
      <div className="bg-gray-900 border border-dashed border-gray-700 rounded-xl px-4 py-3 flex items-center gap-3">
        <MapPin size={16} className="text-gray-600 shrink-0" />
        <div className="flex-1">
          <p className="text-xs font-medium text-gray-300">Herdando localização e raio da região</p>
          <p className="text-[11px] text-gray-600 mt-0.5">Defina apenas se este item atende uma área diferente.</p>
        </div>
        <button
          type="button"
          onClick={startOverride}
          className="text-xs text-brand hover:text-brand/80 font-medium whitespace-nowrap"
        >
          Sobrescrever
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <LocationSearch onSelect={handleLocationPick} />

      {lat !== 0 && lon !== 0 && (
        <MapPreview lat={lat} lon={lon} />
      )}

      <div className="flex items-center gap-2 bg-gray-900 rounded-xl px-4 py-3">
        <CircleDot size={14} className="text-brand shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-xs text-gray-400">Coordenadas</p>
          <p className="text-sm font-mono text-gray-200">
            {lat !== 0 || lon !== 0 ? `${lat.toFixed(6)}, ${lon.toFixed(6)}` : 'Use a busca acima'}
          </p>
        </div>
        <button type="button" onClick={clear} className="p-1 text-gray-600 hover:text-gray-400" title="Voltar a herdar da região">
          <X size={13} />
        </button>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-medium text-gray-400">Raio operacional</label>
          <span className="text-sm font-bold text-brand">{radius ?? defaultRadius} km</span>
        </div>
        <input
          type="range"
          min={5} max={200} step={5}
          value={radius ?? defaultRadius}
          onChange={(e) => onChange({ ...value, service_radius_km: Number(e.target.value) })}
          className="w-full accent-brand"
        />
        <div className="flex justify-between text-[10px] text-gray-600 mt-0.5">
          <span>5 km</span><span>100 km</span><span>200 km</span>
        </div>
      </div>
    </div>
  )
}

