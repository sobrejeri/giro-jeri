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
  const tabClass=active=>'flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold transition-colors lg:flex-1 lg:gap-2 lg:rounded-xl lg:px-3 lg:py-2 lg:text-sm lg:font-bold '+(active?'text-brand lg:bg-brand lg:text-white':'text-gray-600 lg:hover:bg-gray-50')
  return <div className="min-h-full">
    <nav aria-label="Descubra a Vila: seções" className="max-w-5xl lg:max-w-[2000px] mx-auto px-4 lg:px-6 2xl:px-10 pt-1 lg:pt-3">
      <div className="flex items-center justify-center gap-3 lg:gap-1 lg:rounded-2xl lg:border lg:border-gray-200 lg:bg-white lg:p-1">
        <Link to="/eventos/" aria-current={!guide?'page':undefined} className={tabClass(!guide)}><Newspaper size={17}/> Novidades</Link>
        <Link to="/eventos/?aba=guia" aria-current={guide?'page':undefined} className={tabClass(guide)}><BookOpen size={17}/> Guia e destinos</Link>
      </div>
    </nav>
    {guide?<JeriGuide key={initialQuery} initialDestination="todos" initialQuery={initialQuery} embedded/>:<Feed/>}
  </div>
}
