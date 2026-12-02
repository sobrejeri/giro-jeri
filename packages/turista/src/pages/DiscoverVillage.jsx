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
  const tabClass=active=>'flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-3 lg:py-2 text-sm font-bold transition-colors '+(active?'bg-brand text-white':'text-gray-600 hover:bg-gray-50')
  return <div className="min-h-full">
    <nav aria-label="Descubra a Vila: seções" className="max-w-5xl lg:max-w-[1440px] mx-auto px-4 xl:px-6 pt-3">
      <div className="flex gap-1 rounded-2xl border border-gray-200 bg-white p-1">
        <Link to="/eventos/" aria-current={!guide?'page':undefined} className={tabClass(!guide)}><Newspaper size={17}/> Novidades</Link>
        <Link to="/eventos/?aba=guia" aria-current={guide?'page':undefined} className={tabClass(guide)}><BookOpen size={17}/> Guia e destinos</Link>
      </div>
    </nav>
    {guide?<JeriGuide key={initialQuery} initialDestination="todos" initialQuery={initialQuery} embedded/>:<Feed/>}
  </div>
}
