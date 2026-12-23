import { lojaAtual } from '../lib/lojaAtual'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronRight, X, Camera, Video, Compass, Route, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { directoryPlaces, httpsUrl } from '../lib/jeriGuideSearch.mjs'
import { destinationLink, itineraryLimit, itineraryStorage, reorderStop, restoreItinerary } from '../lib/guideItinerary.mjs'

// No celular os blocos são separados por uma linha (sem cartão); no PC, cartões.
const panel = 'border-t border-gray-100 pt-5 lg:rounded-2xl lg:border lg:border-gray-200 lg:bg-white lg:p-6'
const action = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-200 px-3 font-semibold text-gray-800 hover:border-brand disabled:opacity-40'

export function GuidePlaceResources({ slug }) {
  const query = useQuery({ queryKey: ['guide-resources', slug], queryFn: () => api.getGuideResources(slug), staleTime: 30_000, retry: 1 })
  const { media = [], tours = [] } = query.data || {}
  const catalog = useQuery({ queryKey: ['guide-public-tours'], queryFn: () => api.getTours(), staleTime: 60_000, retry: 1, enabled: tours.length > 0 })
  const catalogRows = Array.isArray(catalog.data) ? catalog.data : Array.isArray(catalog.data?.data) ? catalog.data.data : []
  return <>
    {query.isError && <p role="status" className="text-sm text-gray-600">Galeria e passeios indisponíveis no momento.</p>}
    {/* Galeria e passeios só aparecem quando têm conteúdo (nada de "ainda não há"). */}
    {media.length > 0 && <section id="galeria-destino" className={panel + ' scroll-mt-24'}>
      <h2 className="text-lg font-bold">Fotos e vídeos</h2>
      {
      <div className="mt-4 grid gap-4 sm:grid-cols-2 turiva-guide-gallery-grid" data-count={media.length}>{media.map(item => <figure key={item.id} className="min-w-0 overflow-hidden rounded-xl border border-gray-100 bg-gray-50">
        <div className="relative aspect-video bg-black overflow-hidden turiva-guide-gallery-media">
        {item.media_type === 'image' ? <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={'Ampliar ' + item.caption}><img alt={item.caption} loading="lazy" src={item.url} className="h-full w-full object-cover"/></a>
          : <video aria-label={item.caption} controls playsInline preload="metadata" src={item.url} className="h-full w-full object-contain"/>}
        <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/65 px-2 py-1 text-xs text-white flex items-center gap-1">{item.media_type === 'video' ? <><Video size={13}/> Vídeo</> : <><Camera size={13}/> Foto</>}</span>
        </div><figcaption className="p-3 text-sm text-gray-700 break-words"><span className="font-medium block">{item.caption}</span>{item.credit && <span className="text-xs text-gray-500 block mt-1 turiva-guide-media-credit">{item.credit}</span>}</figcaption>
      </figure>)}</div>}
    </section>}
    {tours.length > 0 && <section className={panel + " turiva-guide-related-tours"}>
      <h2 className="text-lg font-bold">Passeios que passam aqui</h2>
      {<ul className="mt-3 grid gap-3">{tours.map(tour => {
        const image = httpsUrl(catalogRows.find(row => row.id === tour.id)?.cover_image_url)
        return <li key={tour.id}><Link className="flex items-center gap-3 rounded-xl border border-gray-200 overflow-hidden hover:border-brand transition-colors" to={'/passeios/?passeio=' + tour.id}>
          <div className="w-28 shrink-0 aspect-[4/3] bg-orange-50 flex items-center justify-center">{image ? <img src={image} alt={tour.name} loading="lazy" className="w-full h-full object-cover"/> : <Compass size={28} className="text-brand"/>}</div>
          <div className="min-w-0 flex-1 py-2"><p className="font-semibold text-gray-900 break-words">{tour.name}</p><p className="text-xs font-semibold text-brand mt-1">Ver passeio</p></div><ChevronRight size={18} className="mr-3 text-brand shrink-0"/>
        </Link></li>})}</ul>}
    </section>}
  </>
}

export function GuideItinerary({ destinations = [] }) {
  const places = useMemo(() => directoryPlaces(destinations), [destinations])
  const bySlug = useMemo(() => new Map(places.map(place => [place.slug, place])), [places])
  const requested = new URLSearchParams(window.location.search).get('parada') || ''
  const [selected, setSelected] = useState(requested)
  const [stops, setStops] = useState(() => {
    try { return restoreItinerary(localStorage.getItem(itineraryStorage)) } catch { return [] }
  })
  const [stored, setStored] = useState(true)
  const visible = stops.filter(slug => bySlug.has(slug))
  const available = places.filter(place => !visible.includes(place.slug))
  const selection = available.some(place => place.slug === selected) ? selected : ''
  const queryStops = [...visible].sort()
  const tours = useQuery({
    queryKey: ['guide-itinerary-tours', queryStops], queryFn: () => api.getGuideItineraryTours(queryStops),
    enabled: queryStops.length > 0, staleTime: 30_000, retry: 1,
  })
  const update = next => {
    setStops(next)
    try { localStorage.setItem(itineraryStorage, JSON.stringify(next)); setStored(true) } catch { setStored(false) }
  }
  // Fechado por padrão: vira uma linha só. Abre sozinho quando a pessoa chega
  // pelo botão "Montar roteiro" de um destino.
  const [aberto, setAberto] = useState(() => Boolean(requested) || window.location.hash === '#meu-roteiro')
  useEffect(() => {
    if (window.location.hash === '#meu-roteiro') document.getElementById('meu-roteiro')?.scrollIntoView({ block: 'start' })
  }, [])
  return <section id="meu-roteiro" className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white lg:max-w-xl">
    <h2><button type="button" aria-expanded={aberto} aria-controls="meu-roteiro-conteudo" onClick={() => setAberto(v => !v)} className="flex w-full items-center gap-3 p-3 text-left">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand"><Route size={20} aria-hidden="true"/></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-extrabold text-gray-900">Meu roteiro</span>
        <span className="block truncate text-[13px] text-gray-500">{visible.length ? visible.map(slug => bySlug.get(slug).name).join(' → ') : 'Monte a ordem das suas visitas'}</span>
      </span>
      <ChevronRight size={18} aria-hidden="true" className={'shrink-0 text-gray-400 transition-transform ' + (aberto ? '-rotate-90' : 'rotate-90')}/>
    </button></h2>
    {aberto && <div id="meu-roteiro-conteudo" className="border-t border-gray-100 p-4 pt-3 text-gray-900">
    <form className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" onSubmit={e => {
      e.preventDefault()
      if (selection && visible.length < itineraryLimit) { update([...visible, selection]); setSelected('') }
    }}>
      <label className="min-w-0 text-xs font-semibold text-gray-500">Destino
        <select value={selection} onChange={e => setSelected(e.target.value)} className="mt-1 block min-h-12 w-full rounded-xl border border-gray-200 bg-white px-3 text-[15px] text-gray-900">
          <option value="">Selecione um destino</option>{available.map(place => <option key={place.slug} value={place.slug}>{place.name}</option>)}
        </select>
      </label>
      <button type="submit" className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-brand px-5 font-bold text-white disabled:bg-gray-100 disabled:text-gray-400" disabled={!selection || visible.length >= itineraryLimit}><Plus size={18} aria-hidden="true"/>Adicionar parada</button>
    </form>
    {visible.length >= itineraryLimit && <p className="mt-2 text-sm text-gray-500">Seu roteiro atingiu o limite de {itineraryLimit} paradas.</p>}
    {visible.length > 0 && <ol className="mt-4 space-y-2">{visible.map((slug, index) => {
      const name = bySlug.get(slug).name
      const url = destinationLink(slug)
      return <li key={slug} className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50 p-2 pl-3 text-gray-900">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-xs font-extrabold text-white">{index + 1}</span>
        <span className="min-w-0 flex-1 break-words font-semibold">{bySlug.get(slug).external ? <a {...(lojaAtual() ? { target: '_blank', rel: 'noreferrer' } : {})} className="text-gray-900 underline decoration-brand/40 underline-offset-2" href={url}>{name}</a> : <Link className="text-gray-900 underline decoration-brand/40 underline-offset-2" to={url} reloadDocument>{name}</Link>}</span>
        <div className="flex gap-1">
          <button type="button" className={action} aria-label={'Subir ' + name} disabled={!index} onClick={() => update(reorderStop(visible, slug, -1))}><ArrowUp size={16}/></button>
          <button type="button" className={action} aria-label={'Descer ' + name} disabled={index === visible.length - 1} onClick={() => update(reorderStop(visible, slug, 1))}><ArrowDown size={16}/></button>
          <button type="button" className={action} aria-label={'Remover ' + name} onClick={() => update(visible.filter(stop => stop !== slug))}><X size={16}/></button>
        </div>
      </li>
    })}</ol>}
    {visible.length > 0 && <p role="status" className="mt-2 text-xs text-gray-500">{stored ? 'Roteiro salvo neste aparelho.' : 'Armazenamento indisponível. O roteiro fica nesta aba enquanto ela estiver aberta.'}</p>}
    {visible.length > 0 && <div className="mt-4 border-t border-gray-100 pt-3"><h3 className="font-bold">Passeios que passam pelo seu roteiro</h3>
      {tours.isLoading ? <p className="mt-1 text-sm text-gray-500">Consultando passeios...</p> : tours.isError ? <p role="status" className="mt-1 text-sm text-gray-500">Não foi possível consultar os passeios agora.</p>
        : !tours.data?.tours?.length ? <p className="mt-1 text-sm text-gray-500">Ainda não há passeios vinculados às paradas escolhidas.</p>
          : <ul className="mt-2 space-y-2">{tours.data.tours.map(tour => <li key={tour.id} className="rounded-xl bg-gray-50 p-3">
            <Link className="font-bold text-gray-900 underline decoration-brand underline-offset-2" to={'/passeios/?passeio=' + tour.id}>{tour.name}</Link>
            <p className="mt-1 text-sm text-gray-500">{visible.filter(slug => tour.stops.includes(slug)).map(slug => bySlug.get(slug).name).join(' · ')}</p>
          </li>)}</ul>}
    </div>}
    </div>}
  </section>
}
