import { Link, useLocation } from 'react-router-dom'
import { BookOpen, Newspaper } from 'lucide-react'
import Feed from './Feed'
import JeriGuide from './JeriGuide'

export default function DiscoverVillage(){
  const location=useLocation()
  const params=new URLSearchParams(location.search)
  // O botão Publicar continua entrando no feed, mesmo com aba anterior de guia.
  const guide=params.get('aba')==='guia'&&params.get('novo')!=='1'
  const initialQuery=typeof location.state?.guideQuery==='string'?location.state.guideQuery.slice(0,200):''
  // Abas em pílula (celular e PC): a ativa em laranja, a outra em cinza.
  const tabClass=active=>'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition-colors lg:gap-2 lg:rounded-xl lg:py-2 lg:text-sm '+(active?'bg-brand text-white shadow-sm':'text-gray-600 hover:bg-gray-50')
  return <div className="min-h-full">
    <nav aria-label="Descubra a Vila: seções" className="max-w-5xl lg:max-w-[2000px] mx-auto px-4 lg:px-6 2xl:px-10 pt-3 lg:pt-3">
      {/* Título da aba no celular (no PC o título vem da própria tela). */}
      <div className="lg:hidden mb-2.5"><h1 className="font-giro text-[24px] font-semibold text-gray-900 leading-tight">Descubra</h1><p className="text-[13px] text-gray-500">O que está acontecendo em Jeri e região</p></div>
      <div className="flex items-center gap-1 rounded-full lg:rounded-2xl border border-gray-200 bg-white p-1 shadow-sm">
        <Link to="/eventos/" aria-current={!guide?'page':undefined} className={tabClass(!guide)}><Newspaper size={17}/> Novidades</Link>
        <Link to="/eventos/?aba=guia" aria-current={guide?'page':undefined} className={tabClass(guide)}><BookOpen size={17}/> Guia e destinos</Link>
      </div>
    </nav>
    {guide?<JeriGuide key={initialQuery} initialDestination="todos" initialQuery={initialQuery} embedded/>:<Feed/>}
  </div>
}
