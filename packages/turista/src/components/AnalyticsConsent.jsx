import { useState, useEffect, useLayoutEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { validAnalyticsId, readAnalyticsChoice, writeAnalyticsChoice, syncAnalytics, ANALYTICS_CHOICE_EVENT, publicAnalyticsPath } from '../lib/analytics.mjs'
import { emPrevia } from '../loja/previa'

export function AnalyticsConsent({id}) {
  const {pathname,search}=useLocation()
  const [choice,setChoice]=useState(()=>readAnalyticsChoice())
  useEffect(()=>{
    const onChoice=e=>setChoice(e.detail)
    window.addEventListener(ANALYTICS_CHOICE_EVENT,onChoice)
    return ()=>window.removeEventListener(ANALYTICS_CHOICE_EVENT,onChoice)
  },[])
  useLayoutEffect(()=>{
    try{syncAnalytics({id,choice,pathname,search})}catch{/* Analytics never interrupts navigation. */}
  },[id,choice,pathname,search])
  if(!validAnalyticsId(id)||choice||emPrevia()||!publicAnalyticsPath(pathname,search))return null
  const choose=value=>{writeAnalyticsChoice(value);setChoice(value)}
  return <aside aria-label="Preferências de métricas" className="fixed z-[70] bottom-20 lg:bottom-4 left-4 right-4 lg:left-auto lg:right-6 max-w-md mx-auto lg:mx-0 bg-white text-gray-900 rounded-2xl border border-gray-200 shadow-lg p-4 space-y-3">
    <h2 className="font-semibold text-sm">Métricas de navegação</h2>
    <p className="text-xs text-gray-600 leading-relaxed">Com sua permissão, usamos o Google Analytics para entender quais páginas públicas do Turiva são visitadas. A escolha é opcional e pode ser alterada em Privacidade. <Link to="/privacidade" className="text-brand underline">Saiba mais</Link>.</p>
    <div className="flex gap-2">
      <button type="button" onClick={()=>choose('denied')} className="flex-1 py-2 px-3 text-sm font-semibold border border-gray-300 rounded-lg">Recusar</button>
      <button type="button" onClick={()=>choose('granted')} className="flex-1 py-2 px-3 text-sm font-semibold border border-gray-300 rounded-lg">Permitir métricas</button>
    </div>
  </aside>
}
export function AnalyticsPreferences(){
  const [choice,setChoice]=useState(()=>readAnalyticsChoice())
  function choose(value){writeAnalyticsChoice(value);setChoice(value)}
  return <section className="space-y-2 border-t border-gray-200 pt-4">
    <h2 className="text-[15px] font-bold text-gray-900">Métricas opcionais</h2>
    <p className="text-[13px] text-gray-600">O Google Analytics usa identificadores de navegador e cookies para medir visitas a páginas públicas. Não ativamos publicidade por esta opção. Você pode permitir ou recusar a medição a qualquer momento, sem impedir o uso do site.</p>
    <p role="status" className="text-xs text-gray-600">Preferência: {choice==='granted'?'permitida':choice==='denied'?'recusada':'não definida'}.</p>
    <div className="flex gap-2 flex-wrap">
      <button type="button" onClick={()=>choose('denied')} className="px-3 py-2 border rounded-lg text-sm">Recusar métricas</button>
      <button type="button" onClick={()=>choose('granted')} className="px-3 py-2 border rounded-lg text-sm">Permitir métricas</button>
    </div>
    <a className="text-xs text-brand underline" href="https://policies.google.com/privacy?hl=pt-BR" target="_blank" rel="noopener noreferrer">Política de Privacidade do Google</a>
  </section>
}
