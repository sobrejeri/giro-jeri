import { Link, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Flame, Compass, Search } from 'lucide-react'
import Feed from './Feed'
import JeriGuide from './JeriGuide'
import { useRegion } from '../contexts/RegionContext'
import { nomeDaCidade, guiaDaCidade } from '../lib/homeRegional.mjs'
import { setSEO } from '../lib/seo'

export default function DiscoverVillage(){
  const location=useLocation()
  const {t}=useTranslation()
  // O mesmo local que aparece em "Saindo de" na Lojinha.
  const {region}=useRegion()
  const cidade=nomeDaCidade(region)
  const guiaLocal=guiaDaCidade(region)
  const titulo=cidade?t('homePg.discoverPlace',{place:cidade}):t('homePg.discoverDefault')
  useEffect(()=>setSEO({title:titulo}),[titulo])
  const params=new URLSearchParams(location.search)
  // O botão Publicar continua entrando no feed, mesmo com aba anterior de guia.
  const guide=params.get('aba')==='guia'&&params.get('novo')!=='1'
  const initialQuery=typeof location.state?.guideQuery==='string'?location.state.guideQuery.slice(0,200):''
  // Celular e PC iguais: fundo branco e abas sublinhadas, como no Instagram.
  // No PC as abas ficam do tamanho do texto, alinhadas à esquerda.
  const tabClass=active=>'flex flex-1 items-center justify-center gap-1.5 h-11 text-[14px] font-semibold border-b-2 -mb-px transition-colors lg:flex-none lg:px-5 lg:h-12 lg:text-[15px] '+(active?'border-gray-900 text-gray-900':'border-transparent text-gray-400 hover:text-gray-700')
  return <div className="fundo-cheio min-h-full bg-white lg:min-h-[calc(100vh-56px)]">
    <nav aria-label={titulo} className="max-w-5xl lg:max-w-[2000px] mx-auto lg:px-6 2xl:px-10 pt-3 lg:pt-3">
      {/* Título da aba no celular (no PC o título vem da própria tela). */}
      <div className="relative lg:hidden px-4 mb-1.5">
        <h1 className="font-giro text-[24px] font-semibold text-gray-900 leading-tight">{titulo}</h1>
        <p className="text-[13px] text-gray-500 [text-wrap:balance]">{t('feedPg.happening',{region:cidade||t('homePg.genericPlace')})}</p>
        {/* Lupa: abre a busca das Novidades (no Guia, a busca já fica na tela). */}
        {!guide && <button type="button" onClick={() => window.dispatchEvent(new Event('turiva:busca-descubra'))} aria-label="Buscar na Descubra"
          className="absolute right-4 -top-1.5 flex h-10 w-10 items-center justify-center rounded-full text-gray-900 active:bg-gray-100"><Search size={22} /></button>}
      </div>
      <div className="flex items-center border-b border-gray-100 lg:border-gray-200 lg:gap-2">
        <Link to="/eventos/" aria-current={!guide?'page':undefined} className={tabClass(!guide)}><Flame size={17}/> Novidades</Link>
        <Link to="/eventos/?aba=guia" aria-current={guide?'page':undefined} className={tabClass(guide)}><Compass size={17}/> Guia e destinos</Link>
      </div>
    </nav>
    {guide?<><div className="px-4 pt-2 text-sm text-gray-500">{!guiaLocal && cidade ? t('feedPg.guideOtherDestinations') : null}</div><JeriGuide key={guiaLocal+':'+initialQuery} initialDestination={guiaLocal==='jericoacoara/'?'jeri':guiaLocal==='prea/'?'prea':'todos'} initialQuery={initialQuery} embedded/></>:<Feed/>}
  </div>
}
