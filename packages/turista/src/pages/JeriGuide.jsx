import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search, MapPin, Compass, Car, BookOpen, Newspaper, ArrowRight, X } from 'lucide-react'
import { api } from '../lib/api'
import { buildIndex, searchGuide } from '../lib/jeriGuideSearch.mjs'
import { guidePlaces, placePath } from '../lib/guidePlaces.mjs'

const suggestions = {jeri:['O que fazer em Jeri?','Como surgiu a Pedra Furada?','Lagoa do Paraíso','História da igreja','O que fazer à noite?'],prea:['Onde fica o Preá?','Kitesurf no Preá','Mundial de kitesurf','Roteiro Preá e Jericoacoara','Como chegar ao Preá?'],todos:['O que fazer em Jeri?','Kitesurf no Preá','Roteiro Preá e Jericoacoara','Lagoa do Paraíso','Curiosidades']}
const categories = [['todos','Tudo',Search],['guia','Dúvidas e dicas',BookOpen],['local','Locais',MapPin],['historia','História',BookOpen],['curiosidade','Curiosidades',BookOpen],['cultura','Cultura',BookOpen],['natureza','Natureza e esportes',Compass],['passeio','Passeios e roteiros',Compass],['transfer','Transfers',Car],['publicacao','Novidades e locais',Newspaper]]
const labels = Object.fromEntries(categories.map(([id,name])=>[id,name]))

export default function JeriGuide({ initialDestination='jeri', initialQuery='', embedded=false }) {
  const [destination,setDestination]=useState(initialDestination)
  const [draft,setDraft] = useState(initialQuery)
  const [query,setQuery] = useState(initialQuery.trim())
  const [kind,setKind] = useState('todos')
  const tours = useQuery({queryKey:['guide-public-tours'],queryFn:()=>api.getTours(),staleTime:60_000,retry:1})
  const transfers = useQuery({queryKey:['transfer-routes'],queryFn:()=>api.getTransferRoutes(),staleTime:60_000,retry:1})
  const posts = useQuery({queryKey:['feed'],queryFn:()=>api.getFeed(),staleTime:60_000,retry:1})
  const destinations=useQuery({queryKey:['guide-destinations'],queryFn:()=>api.getGuideDestinations(),staleTime:30_000,retry:1})
  const articles=useQuery({queryKey:['guide-content'],queryFn:()=>api.getGuideContent(),staleTime:30_000,retry:1})
  const index = useMemo(()=>buildIndex({tours:tours.data,transfers:transfers.data,posts:posts.data,articles:articles.data,destinations:destinations.data}),[tours.data,transfers.data,posts.data,articles.data,destinations.data])
  const results = useMemo(()=>searchGuide(index,query,kind,destination),[index,query,kind,destination])
  const loading = [tours,transfers,posts,articles,destinations].some(q=>q.isLoading)
  const partial = [tours,transfers,posts,articles,destinations].some(q=>q.isError)
  const search = value=>{setDraft(value);setQuery(value.trim().slice(0,200))}
  const reset=()=>{search('');setKind('todos')}
  return (
    <main className="max-w-5xl mx-auto px-4 py-5 lg:py-10 space-y-6">
      {!embedded&&<nav aria-label="Localização" className="text-sm text-gray-500"><Link to="/" className="text-brand">Início</Link> / <Link to="/eventos/?aba=guia" className="text-brand">Descubra a Vila</Link> / Guia Turiva</nav>}
      <header className="rounded-3xl bg-white border border-gray-100 shadow-sm px-5 py-8 lg:px-12 lg:py-12 text-center">
        <p className="inline-flex items-center gap-1 text-sm font-bold text-brand"><MapPin size={16}/> Guia Turiva · Jericoacoara, Preá e região</p>
        <h1 className="text-2xl lg:text-4xl font-extrabold text-gray-900 mt-3">O que você quer descobrir?</h1>
        <p className="text-gray-600 mt-3 max-w-xl mx-auto">Descubra histórias, curiosidades, cultura, natureza, lugares, roteiros e serviços em Jericoacoara, no Preá e nos pontos turísticos da região.</p>
        <div className="flex flex-wrap justify-center gap-2 mt-5" aria-label="Destino da pesquisa">{[['todos','Todos os destinos'],['jeri','Jericoacoara'],['prea','Preá']].map(([id,label])=><button key={id} type="button" aria-pressed={destination===id} onClick={()=>{setDestination(id);setQuery('');setDraft('');setKind('todos')}} className={'rounded-full border px-4 py-2 font-semibold text-sm '+(destination===id?'bg-brand text-white border-brand':'bg-white text-gray-700 border-gray-200')}>{label}</button>)}</div>
        <form onSubmit={e=>{e.preventDefault();search(draft)}} className="flex flex-wrap sm:flex-nowrap items-center gap-2 mt-6 max-w-3xl mx-auto rounded-2xl border border-gray-200 p-2 bg-gray-50 focus-within:ring-2 focus-within:ring-brand/30">
          <Search size={22} className="text-gray-400 ml-2 shrink-0"/>
          <input aria-label="Pergunta ou pesquisa turística" value={draft} maxLength={200} onChange={e=>setDraft(e.target.value)} placeholder={destination==='prea'?'Ex.: Por que o Preá é famoso pelo kite?':'Ex.: Como surgiu a Pedra Furada?'} className="flex-1 min-w-0 bg-transparent outline-none px-1 py-3 text-gray-900 text-base"/>
          {draft&&<button type="button" onClick={reset} aria-label="Limpar pesquisa" className="p-2 text-gray-500"><X size={18}/></button>}
          <button type="submit" className="w-full sm:w-auto rounded-xl bg-brand text-white px-6 py-3 font-bold">Buscar</button>
        </form>
        <div className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Sugestões de pesquisa">
          {suggestions[destination].map(s=><button key={s} type="button" onClick={()=>{setKind('todos');search(s)}} className="rounded-full border border-gray-200 px-3 py-2 text-xs sm:text-sm text-gray-700 hover:border-brand hover:text-brand">{s}</button>)}
        </div>
      </header>
      {!query&&<section className="rounded-2xl bg-white border border-gray-100 p-5"><h2 className="text-xl font-bold">Explore cada destino</h2><p className="text-sm text-gray-500 mt-1">Cada local possui informações e curiosidades próprias.</p><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-4">{guidePlaces.map(p=><a key={p.slug} href={placePath(p.slug)} className="border border-gray-200 rounded-xl p-3 hover:border-brand"><p className="font-semibold text-gray-900">{p.name}</p><p className="text-xs text-gray-500">{p.municipality}</p></a>)}</div></section>}
      <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Filtrar resultados">
        {categories.map(([id,name,Icon])=><button key={id} type="button" aria-pressed={kind===id} onClick={()=>setKind(id)} className={'shrink-0 rounded-full flex items-center gap-2 px-4 py-2 text-sm font-semibold border '+(kind===id?'bg-brand text-white border-brand':'bg-white text-gray-700 border-gray-200')}><Icon size={16}/>{name}</button>)}
      </div>
      <div aria-live="polite">
        <h2 className="text-xl font-bold text-gray-900">{query?'Resultados para “'+query+'”':kind==='todos'?'Explore conhecimentos e curiosidades':labels[kind]}</h2>
        {query&&<p className="text-sm text-gray-500 mt-1">{results.length} resultado(s) nesta seleção</p>}
        {loading&&<p className="text-sm text-gray-500 mt-2">Consultando catálogo e publicações...</p>}
        {partial&&<p className="text-sm text-amber-700 mt-2">Parte do catálogo está indisponível. As informações do guia continuam acessíveis.</p>}
      </div>
      {!results.length&&!loading&&<section className="bg-white rounded-2xl p-6 border border-gray-100"><h3 className="font-bold text-gray-900">Ainda não encontramos conteúdo relacionado.</h3><p className="text-gray-600 mt-2">Tente o nome de uma atração, um passeio ou uma rota. Não temos uma resposta verificada para todas as perguntas.</p><button onClick={reset} className="text-brand font-bold mt-3">Voltar às sugestões</button></section>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {results.map(item=><article key={item.id} className="rounded-2xl bg-white border border-gray-100 p-5 flex flex-col gap-3 min-w-0">
          {item.image&&<img loading="lazy" src={item.image} alt={item.title} className="w-full h-40 object-cover rounded-xl" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>}
          <div className="flex flex-wrap gap-2 items-center text-xs text-gray-500"><span className="font-bold text-brand">{labels[item.kind]}</span><span>· {item.kind==='publicacao'?'Descubra a Vila':['passeio','transfer'].includes(item.kind)?'Catálogo Turiva':'Guia Turiva'}</span>{item.date&&<time dateTime={item.date}>{item.date}</time>}</div>
          <h3 className="text-lg font-bold text-gray-900 break-words">{item.title}</h3>
          <p className="text-sm leading-relaxed text-gray-600 whitespace-pre-line break-words">{item.text.length>450?item.text.slice(0,450)+'…':item.text}</p>
          {item.source&&<a href={item.source} target="_blank" rel="noopener noreferrer" className="text-xs text-gray-600 underline">Consultar fonte oficial</a>}
          {(item.placeSlug||item.id.startsWith('article-'))?<a href={item.link} className="inline-flex items-center gap-1 text-brand font-bold text-sm mt-auto">{item.action}<ArrowRight size={15}/></a>:item.external?<a href={item.external} className="inline-flex items-center gap-1 text-brand font-bold text-sm mt-auto">{item.action}<ArrowRight size={15}/></a>:<Link to={item.link} state={item.state} className="inline-flex items-center gap-1 text-brand font-bold text-sm mt-auto">{item.action}<ArrowRight size={15}/></Link>}
        </article>)}
      </div>
      <nav aria-label="Guias por destino" className="flex flex-wrap justify-center gap-4 text-sm font-semibold text-brand"><a href="/jericoacoara/">Guia de Jericoacoara</a><a href="/prea/">Guia do Preá</a></nav>
      <p className="text-xs text-gray-500 text-center">Busca baseada em conteúdos cadastrados, não em respostas geradas por inteligência artificial. Consulte as condições atuais antes de reservar.</p>
    </main>
  )
}
