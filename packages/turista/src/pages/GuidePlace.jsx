import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, MapPin, Search } from 'lucide-react'
import { api } from '../lib/api'
import { findPlace, placePath } from '../lib/guidePlaces.mjs'
import { httpsUrl, isPublicArticle, matchesGuideText, postLinks } from '../lib/jeriGuideSearch.mjs'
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
  const authored = (Array.isArray(articles.data?.data) ? articles.data.data : [])
    .filter(a => a?.destination_slug === slug && isPublicArticle(a))
  const posts = (Array.isArray(feed.data) ? feed.data : feed.data?.data || [])
    .filter(p => p?.is_published === true && p.destination_slug === slug && postLinks(p).link)
  const matches = (...values) => matchesGuideText([place.name, ...values].join(' '), query)
  const sections = place.sections.filter(s => matches(s.title, s.text))
  const visibleArticles = authored.filter(a => matches(a.title, a.body, a.category))
  const visiblePosts = posts.filter(p => matches(p.title, p.body, p.location))
  const related = place.related.map(findPlace).filter(Boolean)

  useEffect(() => {
    if (/^#conteudo-[0-9a-f-]{36}$/i.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
    }
  }, [articles.data, hash])

  return <main className="max-w-4xl mx-auto px-4 py-6 lg:py-10 space-y-5">
    <nav aria-label="Localização" className="text-sm text-gray-500">
      <Link reloadDocument className="text-brand" to="/eventos/?aba=guia">Descubra a Vila · Guia Turiva</Link> / {place.name}
    </nav>
    <header className="bg-white rounded-3xl border border-gray-100 p-6 lg:p-10">
      <p className="flex items-center gap-2 text-brand font-semibold text-sm"><MapPin size={16} aria-hidden="true"/>{place.municipality} · {place.type}</p>
      <h1 className="text-3xl lg:text-4xl font-extrabold text-gray-900 mt-3">{place.name}</h1>
      <p className="text-gray-600 mt-3 leading-relaxed">{place.summary}</p>
      <a href={place.source} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-sm underline text-gray-600">
        {place.sourceLabel || 'Fonte da informação'}
      </a>
      <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 mt-5">
        <Search size={18} aria-hidden="true"/>
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} maxLength={150} placeholder="Pesquisar neste destino"
          aria-label="Pesquisar neste destino" className="flex-1 min-w-0 outline-none"/>
      </label>
    </header>
    {sections.length > 0 && <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-5">
      <h2 className="text-xl font-bold">Conheça este lugar</h2>
      {sections.map(s => <article key={s.title}>
        <h3 className="font-bold text-gray-900">{s.title}</h3><p className="text-gray-600 mt-2 leading-relaxed">{s.text}</p>
        {s.source && <a href={s.source} target="_blank" rel="noopener noreferrer" className="text-sm underline text-gray-600">{s.sourceLabel || 'Consultar fonte'}</a>}
      </article>)}
    </section>}
    {visibleArticles.length > 0 && <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-5">
      <h2 className="text-xl font-bold">Histórias e informações deste destino</h2>
      {visibleArticles.map(a => <article key={a.id} id={'conteudo-' + a.id} className="scroll-mt-24 border-b border-gray-100 pb-4 space-y-3">
        <h3 className="font-bold text-lg">{a.title}</h3>
        {httpsUrl(a.image_url) && <img loading="lazy" referrerPolicy="no-referrer" src={httpsUrl(a.image_url)} alt="" className="w-full max-h-80 object-contain rounded-xl"/>}
        <p className="text-gray-600 whitespace-pre-line break-words leading-relaxed">{a.body}</p>
        {httpsUrl(a.video_url) && <a href={httpsUrl(a.video_url)} target="_blank" rel="noopener noreferrer" className="block text-brand font-semibold">Assistir ao vídeo</a>}
        <a href={httpsUrl(a.source_url)} target="_blank" rel="noopener noreferrer" className="text-sm underline text-gray-500">Fonte da informação</a>
      </article>)}
    </section>}
    {articles.isError && <p role="status" className="text-sm text-amber-700">O conteúdo complementar está indisponível no momento.</p>}
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-3">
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
    <nav aria-label="Guias por destino" className="flex flex-wrap gap-4 text-brand font-semibold">
      <Link reloadDocument to="/jericoacoara/">Jericoacoara</Link><Link reloadDocument to="/prea/">Preá</Link>
    </nav>
  </main>
}

export default function GuidePlace() {
  const { slug } = useParams()
  const place = findPlace(slug)
  return place ? <PlaceProfile key={place.slug} place={place}/> : <UnknownPlace/>
}
