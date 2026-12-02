import { Link, useParams } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { MapPin, Search, ArrowRight } from 'lucide-react'
import { guidePlaces, findPlace, placePath } from '../lib/guidePlaces.mjs'
import { normalize } from '../lib/jeriGuideSearch.mjs'

export default function GuidePlace(){
  const {slug}=useParams()
  const place=findPlace(slug)
  const [query,setQuery]=useState('')
  const articles=useQuery({queryKey:['guide-content',slug],queryFn:()=>api.getGuideContent(slug),enabled:!!place,staleTime:30_000,retry:1})
  const extra=(Array.isArray(articles.data?.data)?articles.data.data:[]).filter(a=>a.is_published===true&&a.destination_slug===slug)
  useEffect(()=>{const hash=window.location.hash.slice(1);if(/^conteudo-[0-9a-f-]{36}$/i.test(hash))document.getElementById(hash)?.scrollIntoView({block:'start'})},[articles.data,slug])
  const feed=useQuery({queryKey:['feed'],queryFn:()=>api.getFeed(),enabled:!!place,staleTime:30_000})
  const relatedPosts=(Array.isArray(feed.data)?feed.data:feed.data?.data||[]).filter(p=>p.is_published===true&&p.destination_slug===slug);
  if(!place)return <main className="max-w-3xl mx-auto p-6"><h1 className="text-2xl font-bold">Local não encontrado</h1><Link to="/jericoacoara/" className="text-brand">Voltar ao Guia Turiva</Link></main>
  const q=normalize(query)
  const sections=place.sections.filter(s=>!q||normalize(s.title+' '+s.text).includes(q))
  return <main className="max-w-4xl mx-auto px-4 py-6 lg:py-10 space-y-5">
    <nav className="text-sm text-gray-500"><a className="text-brand" href="/eventos/?aba=guia">Descubra a Vila · Guia Turiva</a> / {place.name}</nav>
    <header className="bg-white rounded-3xl border border-gray-100 p-6 lg:p-10">
      <p className="flex items-center gap-2 text-brand font-semibold text-sm"><MapPin size={16}/>{place.municipality} · {place.type}</p>
      <h1 className="text-3xl lg:text-4xl font-extrabold text-gray-900 mt-3">{place.name}</h1>
      <p className="text-gray-600 mt-3 leading-relaxed">{place.summary}</p>
      <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 mt-5"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} maxLength={150} placeholder="Pesquisar neste destino" aria-label="Pesquisar neste destino" className="flex-1 min-w-0 outline-none"/></label>
    </header>
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-5">
      <h2 className="text-xl font-bold">Conheça este lugar</h2>
      {sections.map(s=><article key={s.title}><h3 className="font-bold text-gray-900">{s.title}</h3><p className="text-gray-600 mt-2 leading-relaxed">{s.text}</p></article>)}
      {!sections.length&&<p className="text-gray-600">Ainda não temos informação específica sobre essa pesquisa neste destino.</p>}
      <a href={place.source} target="_blank" rel="noopener noreferrer" className="text-sm underline text-gray-600">Fonte da informação</a>
    </section>
    {!!extra.length&&<section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-5"><h2 className="text-xl font-bold">Histórias e informações deste destino</h2>{extra.filter(a=>!q||normalize(a.title+' '+a.body+' '+a.category).includes(q)).map(a=><article key={a.id} id={'conteudo-'+a.id} className="scroll-mt-24 border-b border-gray-100 pb-4 space-y-3"><h3 className="font-bold text-lg">{a.title}</h3>{a.image_url&&<img loading="lazy" referrerPolicy="no-referrer" src={a.image_url} alt={a.title} className="w-full max-h-80 object-contain rounded-xl"/>}<p className="text-gray-600 whitespace-pre-line break-words leading-relaxed">{a.body}</p>{a.video_url&&<a href={a.video_url} target="_blank" rel="noopener noreferrer" className="block text-brand font-semibold">Assistir ao vídeo</a>}{a.source_url&&<a href={a.source_url} target="_blank" rel="noopener noreferrer" className="text-sm underline text-gray-500">Fonte da informação</a>}</article>)}</section>}
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-3">
      <h2 className="text-xl font-bold">Planeje a visita</h2><p className="text-gray-600">Consulte o roteiro, as condições de acesso e os serviços disponíveis. Confirme se a atração está incluída antes de reservar.</p>
      <div className="flex flex-wrap gap-4"><Link className="text-brand font-bold" to="/passeios">Consultar passeios <ArrowRight size={15} className="inline"/></Link><Link className="text-brand font-bold" to="/transfers">Consultar transfers</Link></div>
    </section>
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-3"><h2 className="text-xl font-bold">Publicações deste destino</h2>{feed.isLoading?<p>Carregando novidades...</p>:feed.isError?<p>Não foi possível consultar as novidades agora.</p>:!relatedPosts.length?<p className="text-gray-500 text-sm">Ainda não há publicações vinculadas a este local.</p>:relatedPosts.map(p=><article key={p.id} className="border border-gray-100 rounded-xl p-3"><h3 className="font-bold">{p.title}</h3><p className="text-sm text-gray-600 whitespace-pre-line break-words">{p.body?.slice(0,450)}</p>{/^https:\/\/conteudo\.turivabrasil\.com\/descubra\/publicacao\/[0-9a-f-]{36}$/i.test(p.public_url||'')?<a href={p.public_url} className="text-brand font-bold text-sm">Ver publicação</a>:<Link to="/eventos/" className="text-brand font-bold text-sm">Ver novidades</Link>}</article>)}</section>
    {!!place.related.length&&<section className="bg-white rounded-2xl border border-gray-100 p-6"><h2 className="text-xl font-bold">Outros destinos relacionados</h2><div className="grid sm:grid-cols-2 gap-3 mt-4">{place.related.map(findPlace).filter(Boolean).map(p=><a href={placePath(p.slug)} key={p.slug} className="rounded-xl border border-gray-200 p-4 hover:border-brand"><p className="font-bold">{p.name}</p><p className="text-sm text-gray-500">{p.municipality}</p></a>)}</div></section>}
    <nav className="flex flex-wrap gap-4 text-brand font-semibold"><a href="/jericoacoara/">Jericoacoara</a><a href="/prea/">Preá</a></nav>
  </main>
}
