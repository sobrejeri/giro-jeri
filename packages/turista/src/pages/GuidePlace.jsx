import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, MapPin, Search, Camera, Compass } from 'lucide-react'
import { api } from '../lib/api'
import { findPlace, placePath } from '../lib/guidePlaces.mjs'
import { directoryPlaces, httpsUrl, isPublicArticle, matchesGuideText, postLinks } from '../lib/jeriGuideSearch.mjs'
import { GuidePlaceResources } from '../components/GuideResources'

function UnknownPlace() {
  useEffect(() => {
    const tag = document.createElement('meta')
    tag.name = 'robots'
    tag.content = 'noindex'
    document.head.appendChild(tag)
    return () => tag.remove()
  }, [])
  return <main className="max-w-3xl mx-auto p-6">
    <h1 className="text-2xl font-bold">Local não encontrado</h1>
    <Link reloadDocument to="/eventos/?aba=guia" className="text-brand">Voltar ao Guia Turiva</Link>
  </main>
}

function PlaceProfile({ place }) {
  const { slug } = place
  const { hash } = useLocation()
  const [query, setQuery] = useState('')
  const articles = useQuery({ queryKey: ['guide-content', slug], queryFn: () => api.getGuideContent(slug), retry: 1 })
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 30_000, retry: 1 })
  const gallery = useQuery({ queryKey: ['guide-resources', slug], queryFn: () => api.getGuideResources(slug), staleTime: 30_000, retry: 1 })
  const cover = gallery.data?.media?.find(item => item.media_type === 'image' && httpsUrl(item.url))
  const authored = (Array.isArray(articles.data?.data) ? articles.data.data : [])
    .filter(a => a?.destination_slug === slug && isPublicArticle(a))
  const posts = (Array.isArray(feed.data) ? feed.data : feed.data?.data || [])
    .filter(p => p?.is_published === true && p.destination_slug === slug && postLinks(p).link)
  const matches = (...values) => matchesGuideText([place.name, ...values].join(' '), query)
  const sections = place.sections.filter(s => matches(s.title, s.text))
  const visibleArticles = authored.filter(a => matches(a.title, a.body, a.category))
  const visiblePosts = posts.filter(p => matches(p.title, p.body, p.location))
  const related = (Array.isArray(place.related) ? place.related : []).map(findPlace).filter(Boolean)

  useEffect(() => {
    if (/^#conteudo-[0-9a-f-]{36}$/i.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
    }
  }, [articles.data, hash])

  return <main className="max-w-[2000px] mx-auto px-4 lg:px-6 2xl:px-10 py-5 lg:py-6 space-y-5 turiva-place-premium">
    <nav aria-label="Localização" className="text-sm text-gray-500">
      <Link reloadDocument className="text-brand" to="/eventos/?aba=guia">Descubra a Vila · Guia Turiva</Link> / {place.name}
    </nav>
    <header className="overflow-hidden bg-white rounded-3xl border border-gray-100 shadow-sm lg:grid lg:grid-cols-2 turiva-place-hero" data-has-cover={Boolean(cover)}>
      <div className="relative min-h-48 lg:min-h-72 bg-gradient-to-br from-orange-100 via-amber-50 to-orange-200 overflow-hidden flex items-center justify-center turiva-place-cover">
        {cover ? <img src={cover.url} alt={cover.caption} className="absolute inset-0 h-full w-full object-cover" fetchPriority="high"/> : <div className="text-center px-8 py-10 text-orange-900"><Compass size={48} className="mx-auto mb-3 text-brand"/><p className="text-sm font-semibold tracking-widest uppercase">Guia Turiva</p><p className="text-lg font-bold mt-2">Descubra a região</p></div>}
        {cover && <p className="absolute bottom-3 left-3 right-3 text-white text-xs rounded-lg bg-black/60 px-3 py-2 w-fit max-w-[calc(100%-1.5rem)]">{cover.credit ? `Foto: ${cover.credit}` : cover.caption}</p>}
      </div>
      <div className="p-6 lg:p-8 flex flex-col justify-center turiva-place-intro">
      <p className="flex items-center gap-2 text-brand font-semibold text-sm"><MapPin size={16} aria-hidden="true"/>{place.municipality} · {place.type}</p>
      <h1 className="text-3xl lg:text-[30px] font-extrabold text-gray-900 mt-3">{place.name}</h1>
      <p className="text-gray-600 mt-3 leading-relaxed">{place.summary}</p>
      <a href={place.source} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-sm underline text-gray-600 turiva-place-source">
        {place.sourceLabel || 'Fonte da informação'}
      </a>
      <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 mt-5 turiva-place-search">
        <Search size={18} aria-hidden="true"/>
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} maxLength={150} placeholder="Pesquisar neste destino"
          aria-label="Pesquisar neste destino" className="flex-1 min-w-0 outline-none"/>
      </label>
      <div className="flex flex-wrap gap-3 mt-4 turiva-place-actions"><a href="#galeria-destino" className="inline-flex items-center gap-2 text-sm text-brand font-semibold"><Camera size={17}/> Fotos e vídeos</a><Link to={'/eventos/?aba=guia&parada=' + slug + '#meu-roteiro'} className="inline-flex items-center gap-2 text-sm text-brand font-semibold"><Compass size={17}/> Montar roteiro</Link></div>
      </div>
    </header>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start turiva-place-columns">
    <div className="min-w-0 space-y-5 turiva-place-reading">
    {sections.length > 0 && <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-5">
      <h2 className="text-xl font-bold">Conheça este lugar</h2>
      <div className="grid gap-3 sm:grid-cols-2 turiva-place-facts">{sections.map(s => <article key={s.title} className="rounded-xl border border-gray-100 bg-orange-50/30 p-4">
        <h3 className="font-bold text-gray-900">{s.title}</h3><p className="text-gray-600 mt-2 leading-relaxed">{s.text}</p>
        {s.source && <a href={s.source} target="_blank" rel="noopener noreferrer" className="text-sm underline text-gray-600">{s.sourceLabel || 'Consultar fonte'}</a>}
      </article>)}</div>
    </section>}
    {visibleArticles.length > 0 && <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-5">
      <h2 className="text-xl font-bold">Histórias e informações deste destino</h2>
      {visibleArticles.map(a => <article key={a.id} id={'conteudo-' + a.id} className="scroll-mt-24 rounded-xl border border-gray-200 p-4 lg:p-5 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand">Guia Turiva · Artigo</p>
        <h3 className="font-bold text-lg">{a.title}</h3>
        {httpsUrl(a.image_url) && <img loading="lazy" referrerPolicy="no-referrer" src={httpsUrl(a.image_url)} alt="" className="w-full max-h-80 object-contain rounded-xl"/>}
        <p className="text-gray-600 whitespace-pre-line break-words leading-relaxed">{a.body}</p>
        {httpsUrl(a.video_url) && <a href={httpsUrl(a.video_url)} target="_blank" rel="noopener noreferrer" className="block text-brand font-semibold">Assistir ao vídeo</a>}
        <a href={httpsUrl(a.source_url)} target="_blank" rel="noopener noreferrer" className="text-sm underline text-gray-500">Fonte da informação</a>
      </article>)}
    </section>}
    {articles.isError && <p role="status" className="text-sm text-amber-700">O conteúdo complementar está indisponível no momento.</p>}
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-3 turiva-place-publications" data-empty={!feed.isLoading && !feed.isError && !visiblePosts.length && !query}>
      <h2 className="text-xl font-bold">Publicações deste destino</h2>
      {feed.isLoading ? <p>Carregando novidades…</p> : feed.isError ? <p>Não foi possível consultar as novidades agora.</p> :
        !visiblePosts.length ? <p className="text-gray-500 text-sm">{query ? 'Nenhuma publicação corresponde à pesquisa.' : 'Ainda não há publicações vinculadas a este local.'}</p> :
        visiblePosts.map(p => {
          const { link, external } = postLinks(p)
          return <article key={p.id} className="border border-gray-100 rounded-xl p-3">
            <h3 className="font-bold">{p.title}</h3><p className="text-sm text-gray-600 whitespace-pre-line break-words">{p.body?.slice(0, 450)}</p>
            {external ? <a href={external} className="text-brand font-bold text-sm">Ver publicação</a> :
              <Link to={link} className="text-brand font-bold text-sm">Ver publicação</Link>}
          </article>
        })}
    </section>
    {query && !articles.isLoading && !feed.isLoading && !sections.length && !visibleArticles.length && !visiblePosts.length &&
      <p role="status" className="text-gray-600">Nenhuma informação encontrada neste destino para “{query}”.</p>}
    </div>
    <aside className="min-w-0 space-y-5 turiva-place-resources">
    <GuidePlaceResources slug={slug}/>
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-3">
      <h2 className="text-xl font-bold">Planeje a visita</h2>
      <p className="text-gray-600">Confirme o local de embarque, as paradas previstas e as condições do dia com o operador.</p>
      <div className="flex flex-wrap gap-4">
        <Link className="text-brand font-bold" to="/passeios/">Consultar passeios <ArrowRight size={15} className="inline"/></Link>
        <Link className="text-brand font-bold" to="/transfers/">Consultar transfers</Link>
      </div>
    </section>
    {related.length > 0 && <section className="bg-white rounded-2xl border border-gray-100 p-6">
      <h2 className="text-xl font-bold">Outros destinos relacionados</h2>
      <div className="grid sm:grid-cols-2 gap-3 mt-4">
        {related.map(p => <Link reloadDocument to={placePath(p.slug)} key={p.slug} className="rounded-xl border border-gray-200 p-4 hover:border-brand">
          <span className="block font-bold">{p.name}</span><span className="block text-sm text-gray-500">{p.municipality}</span>
        </Link>)}
      </div>
    </section>}
    </aside>
    </div>
    <nav aria-label="Guias por destino" className="flex flex-wrap gap-4 text-brand font-semibold">
      <Link reloadDocument to="/jericoacoara/">Jericoacoara</Link><Link reloadDocument to="/prea/">Preá</Link>
    </nav>
  </main>
}

export default function GuidePlace() {
  const { slug } = useParams()
  const fixed = findPlace(slug)
  // O catálogo local contém somente perfis fixos; os demais são editoriais
  // publicados no banco. Reuse a mesma validação do diretório público.
  const valid = typeof slug === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 2 && slug.length <= 100
  const destinations = useQuery({
    queryKey: ['guide-destinations'], queryFn: () => api.getGuideDestinations(),
    enabled: !fixed && valid, retry: 1, staleTime: 0,
  })
  if (fixed) return <PlaceProfile key={fixed.slug} place={fixed}/>
  if (!valid) return <UnknownPlace/>
  if (destinations.isPending || destinations.isFetching) return <main className="max-w-3xl mx-auto p-6" role="status">Carregando destino…</main>
  if (destinations.isError || destinations.data?.available === false) return <main className="max-w-3xl mx-auto p-6 space-y-3"><h1 className="text-xl font-bold">Não foi possível consultar o destino</h1><p>O Guia Turiva está temporariamente indisponível.</p><button type="button" className="text-brand font-semibold" onClick={() => destinations.refetch()}>Tentar novamente</button><Link to="/eventos/?aba=guia" className="block text-brand">Voltar ao Guia Turiva</Link></main>
  const place = directoryPlaces(destinations.data).find(p => p.slug === slug)
  return place ? <PlaceProfile key={place.slug} place={place}/> : <UnknownPlace/>
}
