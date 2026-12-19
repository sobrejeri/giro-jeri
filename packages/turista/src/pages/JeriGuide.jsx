import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, MapPin, Search, X, Sparkles, Lightbulb, Landmark, Gem, Palette, Waves, UtensilsCrossed, CalendarDays,
  Bus, Compass, Car, Newspaper, Mountain, Droplets, Umbrella, ChevronRight, LayoutGrid } from 'lucide-react'
import { api } from '../lib/api'
import { buildIndex, directoryPlaces, namedPlaces, searchGuide } from '../lib/jeriGuideSearch.mjs'
import { GuideItinerary } from '../components/GuideResources'

const suggestions = {
  jeri: ['O que fazer em Jeri?', 'Como surgiu a Pedra Furada?', 'Lagoa do Paraíso', 'História da igreja', 'O que fazer à noite?'],
  prea: ['Onde fica o Preá?', 'Kitesurf no Preá', 'Mundial de kitesurf', 'Roteiro Preá e Jericoacoara', 'Como chegar ao Preá?'],
  regiao: ['Tatajuba', 'Buraco Azul de Castelhano', 'Praia da Barrinha'],
  todos: ['O que fazer em Jeri?', 'Kitesurf no Preá', 'Buraco Azul', 'Lagoa do Paraíso', 'Curiosidades'],
}
const categories = {
  todos: 'Tudo', guia: 'Dúvidas e dicas', local: 'Locais', historia: 'História', curiosidade: 'Curiosidades',
  cultura: 'Cultura', natureza: 'Natureza e esportes', gastronomia: 'Gastronomia', evento: 'Eventos',
  transporte: 'Transporte', passeio: 'Passeios e roteiros', transfer: 'Transfers', publicacao: 'Publicações',
}
const regionLabels = { todos: 'Todos os destinos', jeri: 'Jericoacoara', prea: 'Preá', regiao: 'Outros pontos da região' }
const batch = 12
const categoryIcons = {
  todos: Sparkles, guia: Lightbulb, local: MapPin, historia: Landmark, curiosidade: Gem, cultura: Palette,
  natureza: Waves, gastronomia: UtensilsCrossed, evento: CalendarDays, transporte: Bus, passeio: Compass,
  transfer: Car, publicacao: Newspaper,
}
// Cores por região: dão identidade aos cartões quando ainda não há foto.
const regionTone = {
  jeri: 'from-[#ff8a2a] to-[#e24a00]', prea: 'from-[#19b5a6] to-[#0b6f86]', regiao: 'from-[#8a6cf0] to-[#4b3bc4]',
}
// Ícone e cor do ponto turístico pelo tipo cadastrado (lagoa, praia, rocha…).
const placeKinds = [
  [/lagoa|buraco|rio|cachoeira|água/, Droplets, 'from-[#2fb6e8] to-[#0b6fb0]'],
  [/praia|beach|enseada|mar|ilha/, Umbrella, 'from-[#ffb020] to-[#f06a00]'],
  [/rocha|pedra|serrote|duna|morro|formação/, Mountain, 'from-[#ff8a2a] to-[#c9400a]'],
  [/igreja|hist|museu|cultura|vila|centro/, Landmark, 'from-[#8a6cf0] to-[#4b3bc4]'],
  [/mangue|parque|árvore|natureza|trilha/, Waves, 'from-[#2fbf71] to-[#107a55]'],
]
const placeKind = type => placeKinds.find(([re]) => re.test(String(type || '').toLocaleLowerCase('pt-BR')))
export const placeIcon = type => placeKind(type)?.[1] || MapPin
export const toneFor = item => (item?.type && placeKind(item.type)?.[2]) || regionTone[item?.region || item?.destination] || 'from-[#ff8a2a] to-[#e24a00]'
// Prateleiras da página inicial do guia (sem pesquisa): uma por tipo de conteúdo.
const shelves = [
  { id: 'passeio', title: 'Passeios para reservar', variant: 'media' },
  { id: 'local', title: 'Lugares para conhecer', variant: 'media' },
  { id: 'publicacao', title: 'Novidades da vila', variant: 'media' },
  { id: 'guia', title: 'Dúvidas e dicas', variant: 'tip' },
  { id: 'transfer', title: 'Transfers', variant: 'media' },
]
const shelfKinds = new Set(shelves.map(s => s.id))

function GuideLink({ item, children, className }) {
  if (item.external) return <a href={item.external} className={className}>{children}</a>
  return <Link to={item.link} reloadDocument={Boolean(item.profile || item.placeSlug || item.link?.startsWith('/destinos/'))}
    className={className}>{children}</Link>
}

export default function JeriGuide({ initialDestination = 'jeri', initialQuery = '', embedded = false }) {
  const [destination, setDestination] = useState(initialDestination)
  const [strictRegion, setStrictRegion] = useState(false)
  const [draft, setDraft] = useState(initialQuery)
  const [query, setQuery] = useState(initialQuery.trim())
  const [kind, setKind] = useState('todos')
  const [visibleCount, setVisibleCount] = useState(batch)
  const tours = useQuery({ queryKey: ['guide-public-tours'], queryFn: () => api.getTours(), staleTime: 60_000, retry: 1 })
  const transfers = useQuery({ queryKey: ['guide-public-transfers'], queryFn: () => api.getTransfers(), staleTime: 60_000, retry: 1 })
  const posts = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 30_000, retry: 1 })
  const destinations = useQuery({ queryKey: ['guide-destinations'], queryFn: () => api.getGuideDestinations(), retry: 1 })
  const articles = useQuery({ queryKey: ['guide-content'], queryFn: () => api.getGuideContent(), retry: 1 })
  const places = useMemo(() => directoryPlaces(destinations.data), [destinations.data])
  const place = places.find(p => 'destino:' + p.slug === destination)
  const named = useMemo(() => query ? namedPlaces(places, query) : [], [places, query])
  const linkedSlug = place?.slug || (named.length === 1 ? named[0].slug : null)
  const resources = useQuery({
    queryKey: ['guide-resources', linkedSlug], queryFn: () => api.getGuideResources(linkedSlug),
    enabled: Boolean(linkedSlug), staleTime: 30_000, retry: 1,
  })
  const index = useMemo(() => buildIndex({
    tours: tours.data, transfers: transfers.data, posts: posts.data, articles: articles.data, places,
    linkedTours: linkedSlug && { slug: linkedSlug, tours: resources.data?.tours || [] },
  }), [tours.data, transfers.data, posts.data, articles.data, places, linkedSlug, resources.data])
  const results = useMemo(() => searchGuide(index, query, kind, destination, strictRegion), [index, query, kind, destination, strictRegion])
  const sources = [tours, transfers, posts, articles, destinations, ...(linkedSlug ? [resources] : [])]
  const loading = sources.some(source => source.isLoading)
  const partial = sources.some(source => source.isError)
  const directory = places.filter(p => destination === 'todos' || p.region === destination || p.slug === place?.slug)
  const examples = place ? [place.name, ...place.sections.slice(0, 2).map(s => s.title)] : suggestions[destination] || []

  function search(value) {
    setDraft(value)
    setQuery(value.trim().slice(0, 200))
    setVisibleCount(batch)
  }
  function reset() {
    search('')
    setKind('todos')
  }

  const showShelves = !query && kind === 'todos'
  // O tipo do ponto (lagoa, praia…) dá a cor e o ícone dos cartões sem foto.
  const typeBySlug = useMemo(() => new Map(places.map(p => [p.slug, p.type])), [places])
  const withType = item => ({ ...item, type: item.type || typeBySlug.get(item.placeSlug || item.destinationSlug) })
  // Sem pesquisa, cada assunto é consultado à parte: a busca geral deixa de fora
  // passeios, transfers e publicações, mas as prateleiras e os números os mostram.
  const byKind = useMemo(() => query ? {} : Object.fromEntries(Object.keys(categories).filter(id => id !== 'todos')
    .map(id => [id, searchGuide(index, '', id, destination, strictRegion)])), [index, query, destination, strictRegion])
  const counts = useMemo(() => Object.fromEntries(Object.entries(byKind).map(([id, list]) => [id, list.length])), [byKind])
  const extras = showShelves ? results.filter(item => !shelfKinds.has(item.kind)) : []
  const [allPlaces, setAllPlaces] = useState(false)
  const pick = id => { setKind(id); setVisibleCount(batch); document.getElementById('guia-resultados')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }

  return (
    <main className="max-w-5xl lg:max-w-[2000px] mx-auto px-4 lg:px-6 2xl:px-10 py-4 lg:py-4 space-y-6 turiva-guide-premium">
      {!embedded && <nav aria-label="Localização" className="text-sm text-gray-500">
        <Link to="/" className="text-brand">Início</Link> / <Link to="/eventos/?aba=guia" className="text-brand">Descubra a Vila</Link> / Guia Turiva
      </nav>}

      {/* Capa do guia: busca em destaque sobre a cor da marca */}
      <header className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#ff8a2a] via-[#ff6a00] to-[#d94400] px-5 pt-6 pb-5 lg:px-8 lg:py-8 text-white shadow-[0_18px_40px_-18px_rgba(217,68,0,.65)]">
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10"/>
        <span aria-hidden="true" className="pointer-events-none absolute -left-10 bottom-[-70px] h-44 w-44 rounded-full bg-white/10"/>
        <div className="relative">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur"><MapPin size={14} aria-hidden="true"/> Guia Turiva</p>
          <h1 className="mt-3 text-[28px] leading-[1.1] lg:text-[38px] font-extrabold tracking-tight">O que você quer descobrir?</h1>
          <p className="mt-2 text-sm lg:text-base text-white/85">Histórias, lugares e roteiros de Jericoacoara, do Preá e da região.</p>
          <form onSubmit={e => { e.preventDefault(); search(draft) }} className="mt-5 space-y-2.5 lg:grid lg:grid-cols-[minmax(220px,1fr)_minmax(0,2.2fr)] lg:gap-3 lg:space-y-0">
            <label className="relative block">
              <span className="sr-only">Pesquisar em</span>
              <MapPin size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white"/>
              <select value={destination} onChange={e => { setDestination(e.target.value); setStrictRegion(true); setVisibleCount(batch) }}
                className="block w-full appearance-none rounded-2xl border border-white/30 bg-white/15 py-3 pl-10 pr-9 text-[15px] font-semibold text-white backdrop-blur focus:outline-none focus:ring-2 focus:ring-white/70 [&>option]:text-gray-900 [&>optgroup]:text-gray-900">
                {Object.entries(regionLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                <optgroup label="Pontos turísticos">
                  {places.map(p => <option key={p.slug} value={'destino:' + p.slug}>{p.name}</option>)}
                </optgroup>
              </select>
              <ChevronRight size={16} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rotate-90 text-white"/>
            </label>
            <div className="flex items-center gap-1 rounded-2xl bg-white p-1.5 pl-3.5 shadow-lg shadow-black/10 focus-within:ring-2 focus-within:ring-white/70">
              <Search size={20} aria-hidden="true" className="shrink-0 text-gray-400"/>
              <input aria-label="Pergunta ou pesquisa turística" type="text" enterKeyHint="search" value={draft} maxLength={200}
                onChange={e => setDraft(e.target.value)} placeholder={destination === 'prea' ? 'Ex.: Kitesurf no Preá' : 'Ex.: Como surgiu a Pedra Furada?'}
                className="min-w-0 flex-1 bg-transparent px-1.5 py-2.5 text-base lg:text-[15px] text-gray-900 outline-none placeholder:text-gray-400"/>
              {draft && <button type="button" onClick={reset} aria-label="Limpar pesquisa" className="p-2 text-gray-400"><X size={18}/></button>}
              <button type="submit" aria-label="Buscar" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand text-white active:scale-95 transition-transform"><ArrowRight size={20} aria-hidden="true"/></button>
            </div>
          </form>
          <div className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1 scrollbar-hide lg:mx-0 lg:flex-wrap lg:px-0" aria-label="Sugestões de pesquisa">
            {examples.map(example => <button key={example} type="button" onClick={() => { setKind('todos'); search(example) }}
              className="shrink-0 rounded-full border border-white/30 bg-white/15 px-3.5 py-2 text-[13px] font-semibold text-white backdrop-blur hover:bg-white/25">{example}</button>)}
          </div>
          {showShelves && !loading && <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[[directory.length, 'destinos'], [counts.passeio || 0, 'passeios'], [(counts.guia || 0) + (counts.historia || 0) + (counts.curiosidade || 0) + (counts.cultura || 0) + (counts.natureza || 0), 'dicas e histórias']].map(([n, label]) =>
              <div key={label} className="rounded-2xl bg-black/10 px-2 py-2.5"><dt className="sr-only">{label}</dt><dd><span className="block text-xl font-extrabold leading-none">{n}</span><span className="mt-1 block text-[11px] font-semibold text-white/85">{label}</span></dd></div>)}
          </dl>}
        </div>
      </header>

      {/* Destinos: carrossel de cartões; "Ver todos" abre a grade completa */}
      {!query && <section aria-labelledby="guia-destinos">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div><h2 id="guia-destinos" className="text-lg font-extrabold text-gray-900">Explore os destinos</h2>
            <p className="text-xs text-gray-500">{directory.length} {directory.length === 1 ? 'ponto turístico' : 'pontos turísticos'}</p></div>
          <button type="button" aria-expanded={allPlaces} onClick={() => setAllPlaces(v => !v)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand">
            <LayoutGrid size={14} aria-hidden="true"/> {allPlaces ? 'Ver menos' : 'Ver todos'}
          </button>
        </div>
        <div className={allPlaces ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3' : '-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 scrollbar-hide lg:mx-0 lg:px-0'}>
          {directory.map(p => <GuideLink item={{ ...p, profile: true }} key={p.slug} className={'group relative flex min-w-0 snap-start flex-col justify-end overflow-hidden rounded-2xl bg-gradient-to-br p-3 text-white shadow-sm ' + toneFor(p) + (allPlaces ? ' h-36' : ' h-44 w-36 shrink-0')}>
            {p.image ? <img src={p.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={e => { e.currentTarget.hidden = true }}/> : null}
            {(() => { const Icon = placeIcon(p.type); return <Icon aria-hidden="true" size={64} strokeWidth={1.4} className="absolute -right-3 top-3 text-white/25 transition-transform group-hover:scale-110"/> })()}
            <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent"/>
            <span className="relative block break-words text-[15px] font-extrabold leading-tight">{p.name}</span>
            <span className="relative mt-0.5 block truncate text-[11px] font-semibold text-white/85">{p.type ? p.type + ' · ' : ''}{p.municipality}</span>
          </GuideLink>)}
        </div>
      </section>}

      {!query && <GuideItinerary destinations={destinations.data?.available !== false ? destinations.data?.data || [] : []}/>}

      {/* Assuntos */}
      <div id="guia-resultados" className="-mx-4 flex scroll-mt-20 gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Filtrar resultados por assunto">
        {Object.entries(categories).map(([id, label]) => { const Icon = categoryIcons[id]; return <button key={id} type="button" aria-pressed={kind === id}
          onClick={() => { setKind(id); setVisibleCount(batch) }}
          className={'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors ' + (kind === id ? 'bg-gray-900 text-white shadow-sm' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-brand/50')}>
          {Icon && <Icon size={15} aria-hidden="true" className={kind === id ? 'text-white' : 'text-brand'}/>}{label}{!query && counts[id] ? <span className={'rounded-full px-1.5 text-[11px] ' + (kind === id ? 'bg-white/20' : 'bg-gray-100 text-gray-500')}>{counts[id]}</span> : null}</button> })}
      </div>

      <div aria-live="polite" aria-atomic="true">
        {!showShelves && <h2 className="text-xl font-extrabold text-gray-900">{query ? 'Resultados para “' + query + '”' : categories[kind]}</h2>}
        {query && <p className="text-sm text-gray-500 mt-1">{results.length === 1 ? '1 resultado' : results.length + ' resultados'} nesta seleção</p>}
        {loading && <div className="mt-3 flex gap-3 overflow-hidden" aria-label="Carregando o catálogo e as publicações">{[0, 1, 2].map(i => <div key={i} className="h-48 w-60 shrink-0 animate-pulse rounded-2xl bg-gray-200/70"/>)}</div>}
        {partial && <p className="text-sm text-amber-700 mt-2">Parte do catálogo está indisponível. Tente novamente em instantes.</p>}
      </div>
      {!results.length && !loading && <section className="rounded-3xl bg-white p-6 text-center ring-1 ring-gray-100">
        <Search size={32} className="mx-auto text-brand/60" aria-hidden="true"/>
        <h3 className="mt-2 font-bold text-gray-900">Ainda não encontramos conteúdo relacionado.</h3>
        <p className="text-gray-600 mt-1 text-sm">Tente outro termo, assunto ou destino.</p>
        <div className="mt-3 flex flex-wrap justify-center gap-4">
          {destination !== 'todos' && <button type="button" onClick={() => { setDestination('todos'); setStrictRegion(true) }} className="text-brand font-bold">Pesquisar em todos os destinos</button>}
          <button type="button" onClick={reset} className="text-brand font-bold">Voltar às sugestões</button>
        </div>
      </section>}

      {showShelves ? <>
        {shelves.map(shelf => {
          // Só o próprio tipo: a dica "O que fazer" também fala de passeio, mas não é um.
          const items = (byKind[shelf.id] || []).filter(item => item.kind === shelf.id).slice(0, 10).map(withType)
          if (!items.length) return null
          return <section key={shelf.id} aria-labelledby={'prateleira-' + shelf.id}>
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 id={'prateleira-' + shelf.id} className="text-lg font-extrabold text-gray-900">{shelf.title}</h2>
              <button type="button" onClick={() => pick(shelf.id)} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-bold text-brand">Ver tudo<ChevronRight size={16} aria-hidden="true"/></button>
            </div>
            <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 scrollbar-hide lg:mx-0 lg:px-0">
              {items.map(item => shelf.variant === 'tip' ? <TipCard key={item.id} item={item}/> : <MediaCard key={item.id} item={item}/>)}
            </div>
          </section>
        })}
        {extras.length > 0 && <section aria-labelledby="prateleira-historias">
          <h2 id="prateleira-historias" className="mb-3 text-lg font-extrabold text-gray-900">Histórias e curiosidades</h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">{extras.slice(0, visibleCount - batch + 6).map(item => <ListCard key={item.id} item={withType(item)}/>)}</div>
          {extras.length > visibleCount - batch + 6 && <button type="button" onClick={() => setVisibleCount(count => count + batch)}
            className="mx-auto mt-4 block rounded-full bg-white px-5 py-2.5 text-sm font-bold text-brand ring-1 ring-brand/40">Mostrar mais</button>}
        </section>}
      </> : <>
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">
          {results.slice(0, visibleCount).map(item => <ListCard key={item.id} item={withType(item)}/>)}
        </div>
        {results.length > visibleCount && <button type="button" onClick={() => setVisibleCount(count => count + batch)}
          className="mx-auto block rounded-full bg-white px-5 py-2.5 text-sm font-bold text-brand ring-1 ring-brand/40">Mostrar mais resultados</button>}
      </>}

      <nav aria-label="Guias por destino" className="grid grid-cols-2 gap-3">
        <Link reloadDocument to="/jericoacoara/" className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#ff8a2a] to-[#e24a00] p-4 text-white">
          <Mountain aria-hidden="true" size={56} strokeWidth={1.4} className="absolute -right-2 -bottom-2 text-white/25"/>
          <span className="relative block text-[11px] font-semibold text-white/85">Guia completo</span><span className="relative block font-extrabold">Jericoacoara</span></Link>
        <Link reloadDocument to="/prea/" className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#19b5a6] to-[#0b6f86] p-4 text-white">
          <Waves aria-hidden="true" size={56} strokeWidth={1.4} className="absolute -right-2 -bottom-2 text-white/25"/>
          <span className="relative block text-[11px] font-semibold text-white/85">Guia completo</span><span className="relative block font-extrabold">Preá</span></Link>
      </nav>
    </main>
  )
}

// Rótulo de origem do conteúdo (catálogo, publicação ou guia).
const originLabel = item => item.kind === 'publicacao' ? 'Descubra a Vila' : ['passeio', 'transfer'].includes(item.kind) ? 'Catálogo Turiva' : 'Guia Turiva'
const fmtDate = date => date ? date.split('-').reverse().join('/') : ''
// Capa do cartão: foto quando houver; senão, cor da região com o ícone do assunto.
function Cover({ item, className = '' }) {
  const [broken, setBroken] = useState(false)
  const Icon = item.kind === 'local' ? placeIcon(item.type) : categoryIcons[item.kind] || Sparkles
  return <div className={'relative overflow-hidden bg-gradient-to-br ' + toneFor(item) + ' ' + className}>
    {item.image && !broken ? <img loading="lazy" src={item.image} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full object-cover"/>
      : <Icon aria-hidden="true" size={56} strokeWidth={1.4} className="absolute right-3 bottom-2 text-white/35"/>}
  </div>
}
// O link da ação "estica" sobre o cartão inteiro (o cartão todo é tocável),
// mas o nome acessível continua sendo o texto da ação.
const stretch = 'after:absolute after:inset-0 after:content-[""] focus:outline-none focus-visible:after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-brand'

function MediaCard({ item }) {
  return <article className="relative flex w-60 shrink-0 snap-start flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-100 transition-shadow hover:shadow-md">
    <Cover item={item} className="h-32"/>
    <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold text-gray-800 backdrop-blur">{categories[item.kind]}</span>
    <div className="flex flex-1 flex-col gap-1 p-3">
      <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-gray-900">{item.title}</h3>
      <p className="line-clamp-2 text-xs text-gray-500">{item.date ? fmtDate(item.date) + ' · ' : ''}{item.text}</p>
      <GuideLink item={item} className={'mt-auto inline-flex items-center gap-1 pt-1 text-[13px] font-bold text-brand ' + stretch}>{item.action}<ArrowRight size={14} aria-hidden="true"/></GuideLink>
    </div>
  </article>
}

function TipCard({ item }) {
  const Icon = categoryIcons[item.kind] || Lightbulb
  return <article className="relative flex w-64 shrink-0 snap-start flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-100">
    <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand"><Icon size={20} aria-hidden="true"/></span>
    <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-gray-900">{item.title}</h3>
    <p className="line-clamp-3 text-xs leading-relaxed text-gray-500">{item.text}</p>
    <GuideLink item={item} className={'mt-auto inline-flex items-center gap-1 text-[13px] font-bold text-brand ' + stretch}>{item.action}<ArrowRight size={14} aria-hidden="true"/></GuideLink>
  </article>
}

function ListCard({ item }) {
  return <article className="relative flex min-w-0 gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-gray-100">
    <Cover item={item} className="h-[88px] w-[88px] shrink-0 rounded-xl"/>
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-gray-500"><span className="font-bold text-brand">{categories[item.kind]}</span><span>· {originLabel(item)}</span>{item.date && <time dateTime={item.date}>· {fmtDate(item.date)}</time>}</p>
      <h3 className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-gray-900">{item.title}</h3>
      <p className="line-clamp-2 break-words text-[13px] leading-snug text-gray-500">{item.text}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <GuideLink item={item} className={'inline-flex items-center gap-1 text-[13px] font-bold text-brand ' + stretch}>{item.action}<ArrowRight size={14} aria-hidden="true"/></GuideLink>
        {item.source && <a href={item.source} target="_blank" rel="noopener noreferrer" className="relative z-10 text-[11px] text-gray-500 underline">{item.sourceLabel || 'Consultar fonte'}</a>}
      </div>
    </div>
  </article>
}
