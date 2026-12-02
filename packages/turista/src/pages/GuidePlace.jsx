import { Link, useParams } from 'react-router-dom'
import { useState } from 'react'
import { MapPin, Search, ArrowRight } from 'lucide-react'
import { guidePlaces, findPlace, placePath } from '../lib/guidePlaces.mjs'
import { normalize } from '../lib/jeriGuideSearch.mjs'

export default function GuidePlace(){
  const {slug}=useParams()
  const place=findPlace(slug)
  const [query,setQuery]=useState('')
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
    <section className="bg-white rounded-2xl border border-gray-100 p-6 space-y-3">
      <h2 className="text-xl font-bold">Planeje a visita</h2><p className="text-gray-600">Consulte o roteiro, as condições de acesso e os serviços disponíveis. Confirme se a atração está incluída antes de reservar.</p>
      <div className="flex flex-wrap gap-4"><Link className="text-brand font-bold" to="/passeios">Consultar passeios <ArrowRight size={15} className="inline"/></Link><Link className="text-brand font-bold" to="/transfers">Consultar transfers</Link></div>
    </section>
    {!!place.related.length&&<section className="bg-white rounded-2xl border border-gray-100 p-6"><h2 className="text-xl font-bold">Outros destinos relacionados</h2><div className="grid sm:grid-cols-2 gap-3 mt-4">{place.related.map(findPlace).filter(Boolean).map(p=><a href={placePath(p.slug)} key={p.slug} className="rounded-xl border border-gray-200 p-4 hover:border-brand"><p className="font-bold">{p.name}</p><p className="text-sm text-gray-500">{p.municipality}</p></a>)}</div></section>}
    <nav className="flex flex-wrap gap-4 text-brand font-semibold"><a href="/jericoacoara/">Jericoacoara</a><a href="/prea/">Preá</a></nav>
  </main>
}
