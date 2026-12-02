import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronRight, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { guidePhotoCredit } from '../lib/guidePhotoCredit.mjs'
import { directoryPlaces } from '../lib/jeriGuideSearch.mjs'
import { destinationLink, itineraryLimit, itineraryStorage, reorderStop, restoreItinerary } from '../lib/guideItinerary.mjs'

const panel = 'rounded-2xl border border-gray-200 bg-white p-5 sm:p-6'
const action = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-200 px-3 font-semibold text-gray-800 hover:border-brand disabled:opacity-40'

function PhotoCredit({ value }) {
  const credit=guidePhotoCredit(value)
  return credit.text ? <span> · {credit.text}{credit.source && <> · <a className="underline" href={credit.source} rel="noopener noreferrer">Fonte original</a> · <a className="underline" href={credit.license} rel="noopener noreferrer">Licença</a></>}</span> : null
}
export function GuidePlaceResources({ slug }) {
  const query = useQuery({ queryKey: ['guide-resources', slug], queryFn: () => api.getGuideResources(slug), staleTime: 30_000, retry: 1 })
  const { media = [], tours = [] } = query.data || {}
  return <>
    {query.isError && <p role="status" className="text-sm text-gray-600">Galeria e passeios indisponíveis no momento.</p>}
    {media.length > 0 && <section className={panel}><h2 className="text-xl font-bold">Galeria do destino</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{media.map(item => <figure key={item.id} className="min-w-0">
        {item.media_type === 'image' ? <img alt={item.caption} loading="lazy" src={item.url} className="max-h-80 w-full rounded-xl bg-gray-50 object-contain"/>
          : <video aria-label={item.caption} controls playsInline preload="none" src={item.url} className="max-h-80 w-full rounded-xl bg-black"/>}
        <figcaption className="mt-2 text-sm text-gray-600 break-words">{item.caption}<PhotoCredit value={item.credit}/></figcaption>
      </figure>)}</div>
    </section>}
    <section className={panel}>
      {tours.length > 0 && <><h2 className="text-xl font-bold">Passeios relacionados</h2>
        <ul className="mb-4 mt-2 divide-y divide-gray-100">{tours.map(tour => <li key={tour.id}><Link className="flex items-center justify-between gap-3 py-3 font-semibold text-brand" to={'/passeios/?passeio=' + tour.id}>{tour.name}<ChevronRight size={16}/></Link></li>)}</ul></>}
      <Link className="font-bold text-brand underline" to={'/eventos/?aba=guia&parada=' + encodeURIComponent(slug) + '#meu-roteiro'}>Planejar uma visita a este destino</Link>
    </section>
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
  useEffect(() => {
    if (window.location.hash === '#meu-roteiro') document.getElementById('meu-roteiro')?.scrollIntoView({ block: 'start' })
  }, [])
  return <section id="meu-roteiro" className={panel + ' scroll-mt-24'}>
    <h2 className="text-xl font-bold text-gray-900">Meu roteiro</h2>
    <p className="mt-1 text-sm text-gray-600">Escolha os destinos e coloque as visitas na ordem que preferir.</p>
    <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault()
      if (selection && visible.length < itineraryLimit) { update([...visible, selection]); setSelected('') }
    }}>
      <label className="min-w-0 flex-1 text-sm font-semibold text-gray-700">Destino
        <select value={selection} onChange={e => setSelected(e.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-2 text-gray-900">
          <option value="">Selecione um destino</option>{available.map(place => <option key={place.slug} value={place.slug}>{place.name}</option>)}
        </select>
      </label>
      <button type="submit" className="min-h-11 rounded-xl bg-brand px-4 font-bold text-white disabled:opacity-50" disabled={!selection || visible.length >= itineraryLimit}>Adicionar parada</button>
    </form>
    {visible.length >= itineraryLimit && <p className="mt-2 text-sm text-gray-600">Seu roteiro atingiu o limite de {itineraryLimit} paradas.</p>}
    {visible.length > 0 && <ol className="mt-4 space-y-2">{visible.map((slug, index) => {
      const name = bySlug.get(slug).name
      const url = destinationLink(slug)
      return <li key={slug} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 p-2">
        <span className="min-w-0 flex-1 break-words"><strong>{index + 1}.</strong> {bySlug.get(slug).external ? <a className="text-brand underline" href={url}>{name}</a> : <Link className="text-brand underline" to={url} reloadDocument>{name}</Link>}</span>
        <div className="flex gap-1">
          <button type="button" className={action} aria-label={'Subir ' + name} disabled={!index} onClick={() => update(reorderStop(visible, slug, -1))}><ArrowUp size={16}/></button>
          <button type="button" className={action} aria-label={'Descer ' + name} disabled={index === visible.length - 1} onClick={() => update(reorderStop(visible, slug, 1))}><ArrowDown size={16}/></button>
          <button type="button" className={action} aria-label={'Remover ' + name} onClick={() => update(visible.filter(stop => stop !== slug))}><X size={16}/></button>
        </div>
      </li>
    })}</ol>}
    {visible.length > 0 && <p role="status" className="mt-2 text-xs text-gray-500">{stored ? 'Roteiro salvo neste aparelho.' : 'Armazenamento indisponível. O roteiro fica nesta aba enquanto ela estiver aberta.'}</p>}
    {visible.length > 0 && <div className="mt-5 border-t border-gray-100 pt-4"><h3 className="font-bold text-gray-900">Passeios relacionados ao seu roteiro</h3>
      {tours.isLoading ? <p className="mt-1 text-sm text-gray-600">Consultando passeios...</p> : tours.isError ? <p role="status" className="mt-1 text-sm text-gray-600">Não foi possível consultar os passeios agora.</p>
        : !tours.data?.tours?.length ? <p className="mt-1 text-sm text-gray-600">Ainda não há passeios vinculados às paradas escolhidas.</p>
          : <ul className="mt-2 space-y-2">{tours.data.tours.map(tour => <li key={tour.id} className="rounded-xl border border-gray-200 p-3">
            <Link className="font-bold text-brand" to={'/passeios/?passeio=' + tour.id}>{tour.name}</Link>
            <p className="mt-1 text-sm text-gray-600">{visible.filter(slug => tour.stops.includes(slug)).map(slug => bySlug.get(slug).name).join(' · ')}</p>
          </li>)}</ul>}
    </div>}
  </section>
}
