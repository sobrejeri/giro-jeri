import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, MapPin, Search, X } from 'lucide-react'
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

  return (
    <main className="max-w-5xl lg:max-w-[1440px] mx-auto px-4 xl:px-6 py-5 lg:py-4 space-y-6 lg:space-y-4 turiva-guide-premium">
      {!embedded && <nav aria-label="Localização" className="text-sm text-gray-500">
        <Link to="/" className="text-brand">Início</Link> / <Link to="/eventos/?aba=guia" className="text-brand">Descubra a Vila</Link> / Guia Turiva
      </nav>}
      <header className="turiva-guide-hero rounded-3xl lg:rounded-2xl bg-white border border-gray-100 shadow-sm px-5 py-8 lg:px-6 lg:py-6">
        <p className="inline-flex items-center gap-1 text-sm font-bold text-brand"><MapPin size={16} aria-hidden="true"/> Guia Turiva</p>
        <h1 className="text-2xl lg:text-[30px] font-extrabold text-gray-900 mt-2">O que você quer descobrir?</h1>
        <p className="text-gray-600 mt-2">Pesquise histórias, lugares e roteiros de Jericoacoara, do Preá e da região.</p>
        <form onSubmit={e => { e.preventDefault(); search(draft) }} className="mt-5 space-y-3 lg:space-y-0 lg:grid lg:grid-cols-[minmax(200px,1fr)_minmax(0,2fr)] lg:gap-3 lg:items-end">
          <label className="block text-sm font-semibold text-gray-700">
            Pesquisar em
            <select value={destination} onChange={e => { setDestination(e.target.value); setStrictRegion(true); setVisibleCount(batch) }}
              className="block w-full sm:w-auto lg:w-full max-w-full rounded-xl border border-gray-200 bg-white px-3 py-2 mt-1 text-base lg:text-sm">
              {Object.entries(regionLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              <optgroup label="Pontos turísticos">
                {places.map(p => <option key={p.slug} value={'destino:' + p.slug}>{p.name}</option>)}
              </optgroup>
            </select>
          </label>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-2xl border border-gray-200 p-2 bg-gray-50 focus-within:ring-2 focus-within:ring-brand/30">
            <Search size={22} aria-hidden="true" className="text-gray-400 ml-2 shrink-0"/>
            <input aria-label="Pergunta ou pesquisa turística" type="text" enterKeyHint="search" value={draft} maxLength={200}
              onChange={e => setDraft(e.target.value)} placeholder={destination === 'prea' ? 'Ex.: Kitesurf no Preá' : 'Ex.: Como surgiu a Pedra Furada?'}
              className="flex-1 min-w-0 bg-transparent outline-none px-1 py-3 lg:py-1.5 text-gray-900 text-base lg:text-sm"/>
            {draft && <button type="button" onClick={reset} aria-label="Limpar pesquisa" className="p-2 text-gray-500"><X size={18}/></button>}
            <button type="submit" className="w-full sm:w-auto rounded-xl bg-brand text-white px-6 py-3 lg:py-2 font-bold">Buscar</button>
          </div>
        </form>
        <div className="mt-4 flex flex-wrap gap-2 turiva-guide-suggestions" aria-label="Sugestões de pesquisa">
          {examples.map(example => <button key={example} type="button" onClick={() => { setKind('todos'); search(example) }}
            className="rounded-full border border-gray-200 px-3 py-2 text-xs sm:text-sm text-gray-700 hover:border-brand hover:text-brand">{example}</button>)}
        </div>
      </header>
      {!query && <details className="rounded-2xl bg-white border border-gray-100 p-5 turiva-guide-directory">
        <summary className="cursor-pointer font-bold text-lg">Explore os destinos ({directory.length})</summary>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-2 mt-4">
          {directory.map(p => <GuideLink item={{ ...p, profile: true }} key={p.slug} className="min-w-0 rounded-xl border border-gray-200 p-3 hover:border-brand">
            <span className="block break-words font-semibold text-gray-900">{p.name}</span>
            <span className="block text-xs text-gray-500">{p.municipality}</span>
          </GuideLink>)}
        </div>
      </details>}
      {!query && <GuideItinerary destinations={destinations.data?.available !== false ? destinations.data?.data || [] : []}/>}
      <div className="flex gap-2 overflow-x-auto pb-2 turiva-guide-subjects" role="group" aria-label="Filtrar resultados por assunto">
        {Object.entries(categories).map(([id, label]) => <button key={id} type="button" aria-pressed={kind === id}
          onClick={() => { setKind(id); setVisibleCount(batch) }}
          data-primary={['todos','guia','local','passeio'].includes(id)} className={'shrink-0 rounded-full px-4 py-2 text-sm font-semibold border ' + (kind === id ? 'bg-brand text-white border-brand' : 'bg-white text-gray-700 border-gray-200')}>{label}</button>)}
        <label className="hidden lg:flex turiva-guide-subject-select"><span className="sr-only">Mais assuntos</span><select aria-label="Mais assuntos" value={['todos','guia','local','passeio'].includes(kind) ? '' : kind} onChange={e => { setKind(e.target.value || 'todos'); setVisibleCount(batch) }}><option value="">Mais assuntos</option>{Object.entries(categories).filter(([id]) => !['todos','guia','local','passeio'].includes(id)).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2 className="text-xl font-bold text-gray-900">{query ? 'Resultados para “' + query + '”' : kind === 'todos' ? 'Conheça a região' : categories[kind]}</h2>
        {query && <p className="text-sm text-gray-500 mt-1">{results.length === 1 ? '1 resultado' : results.length + ' resultados'} nesta seleção</p>}
        {loading && <p className="text-sm text-gray-500 mt-2">Carregando o catálogo e as publicações…</p>}
        {partial && <p className="text-sm text-amber-700 mt-2">Parte do catálogo está indisponível. Tente novamente em instantes.</p>}
      </div>
      {!results.length && !loading && <section className="bg-white rounded-2xl p-6 border border-gray-100">
        <h3 className="font-bold text-gray-900">Ainda não encontramos conteúdo relacionado.</h3>
        <p className="text-gray-600 mt-2">Tente outro termo, assunto ou destino.</p>
        <div className="mt-3 flex flex-wrap gap-4">
          {destination !== 'todos' && <button type="button" onClick={() => { setDestination('todos'); setStrictRegion(true) }} className="text-brand font-bold">Pesquisar em todos os destinos</button>}
          <button type="button" onClick={reset} className="text-brand font-bold">Voltar às sugestões</button>
        </div>
      </section>}
      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 turiva-guide-results">
        {results.slice(0, visibleCount).map(item => <article key={item.id} className="rounded-2xl bg-white border border-gray-100 p-5 flex flex-col gap-3 min-w-0">
          {item.image && <img loading="lazy" src={item.image} alt="" className="w-full h-40 object-cover rounded-xl" referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true }}/>}
          <div className="flex flex-wrap gap-2 items-center text-xs text-gray-500">
            <span className="font-bold text-brand">{categories[item.kind]}</span>
            <span>· {item.kind === 'publicacao' ? 'Descubra a Vila' : ['passeio', 'transfer'].includes(item.kind) ? 'Catálogo Turiva' : 'Guia Turiva'}</span>
            {item.date && <time dateTime={item.date}>{item.date.split('-').reverse().join('/')}</time>}
          </div>
          <h3 className="text-lg font-bold text-gray-900 break-words">{item.title}</h3>
          <p className="text-sm leading-relaxed text-gray-600 whitespace-pre-line break-words turiva-guide-excerpt">{item.text.length > 450 ? item.text.slice(0, 450) + '…' : item.text}</p>
          {item.source && <a href={item.source} target="_blank" rel="noopener noreferrer" className="text-xs text-gray-600 underline">{item.sourceLabel || 'Consultar fonte'}</a>}
          <GuideLink item={item} className="inline-flex items-center gap-1 text-brand font-bold text-sm mt-auto">{item.action}<ArrowRight size={15} aria-hidden="true"/></GuideLink>
        </article>)}
      </div>
      {results.length > visibleCount && <button type="button" onClick={() => setVisibleCount(count => count + batch)}
        className="mx-auto block rounded-full border border-brand px-5 py-2 text-brand font-semibold">Mostrar mais resultados</button>}
      <nav aria-label="Guias por destino" className="flex flex-wrap justify-center gap-4 text-sm font-semibold text-brand">
        <Link reloadDocument to="/jericoacoara/">Guia de Jericoacoara</Link><Link reloadDocument to="/prea/">Guia do Preá</Link>
      </nav>
    </main>
  )
}
