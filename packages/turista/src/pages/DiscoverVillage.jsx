import { Link, useLocation } from 'react-router-dom'
import { BookOpen, Newspaper, Flame, Compass, Search } from 'lucide-react'
import Feed from './Feed'
import JeriGuide from './JeriGuide'

export default function DiscoverVillage(){
  const location=useLocation()
  const params=new URLSearchParams(location.search)
  // O botão Publicar continua entrando no feed, mesmo com aba anterior de guia.
  const guide=params.get('aba')==='guia'&&params.get('novo')!=='1'
  const initialQuery=typeof location.state?.guideQuery==='string'?location.state.guideQuery.slice(0,200):''
  // PC: abas em pílula (a ativa em laranja). Celular: fundo branco e abas
  // sublinhadas, como no Instagram, sem cantos redondos.
  const tabClass=active=>'flex flex-1 items-center justify-center gap-1.5 h-11 text-[14px] font-semibold border-b-2 transition-colors lg:h-auto lg:border-b-0 lg:gap-2 lg:rounded-xl lg:px-3 lg:py-2 lg:text-sm lg:font-bold '+(active?'border-gray-900 text-gray-900 lg:bg-brand lg:text-white lg:shadow-sm':'border-transparent text-gray-400 lg:text-gray-600 lg:hover:bg-gray-50')
  return <div className="min-h-full bg-white lg:bg-transparent">
    <nav aria-label="Descubra a Vila: seções" className="max-w-5xl lg:max-w-[2000px] mx-auto lg:px-6 2xl:px-10 pt-3 lg:pt-3">
      {/* Título da aba no celular (no PC o título vem da própria tela). */}
      <div className="lg:hidden px-4 mb-1.5 flex items-start gap-3">
        <div className="min-w-0 flex-1"><h1 className="font-giro text-[24px] font-semibold text-gray-900 leading-tight">Descubra</h1><p className="text-[13px] text-gray-500">O que está acontecendo em Jeri e região</p></div>
        {/* Lupa: abre a busca das Novidades (no Guia, a busca já fica na tela). */}
        {!guide && <button type="button" onClick={() => window.dispatchEvent(new Event('turiva:busca-descubra'))} aria-label="Buscar na Descubra"
          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gray-900 active:bg-gray-100"><Search size={22} /></button>}
      </div>
      <div className="flex items-center border-b border-gray-100 lg:gap-1 lg:rounded-2xl lg:border lg:border-gray-200 lg:bg-white lg:p-1 lg:shadow-sm">
        <Link to="/eventos/" aria-current={!guide?'page':undefined} className={tabClass(!guide)}><Flame size={17} className="lg:hidden"/><Newspaper size={17} className="hidden lg:block"/> Novidades</Link>
        <Link to="/eventos/?aba=guia" aria-current={guide?'page':undefined} className={tabClass(guide)}><Compass size={17} className="lg:hidden"/><BookOpen size={17} className="hidden lg:block"/> Guia e destinos</Link>
      </div>
    </nav>
    {guide?<JeriGuide key={initialQuery} initialDestination="todos" initialQuery={initialQuery} embedded/>:<Feed/>}
  </div>
}
