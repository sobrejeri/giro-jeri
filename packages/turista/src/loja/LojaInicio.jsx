import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BadgeCheck, Car, ChevronRight, Compass, Flame, Instagram, MapPin, MessageCircle, MessagesSquare, CalendarCheck, Search, Share2, Sparkles, Star, X } from 'lucide-react'
import HeaderLanguagePicker from '../components/HeaderLanguagePicker'
import TourCard from '../components/tours/TourCard'
import PromoBanner from '../components/tours/PromoBanner'
import SectionHeader from '../components/tours/SectionHeader'
import BenefitsStrip from '../components/tours/BenefitsStrip'
import '../pages/ToursVisual2026.css'
import { raizDoApp } from '../lib/lojaAtual.js'
import { useLoja } from './LojaContext'
import { LogoDaLoja } from './pecas'
import { linkCotacao, paraCartao } from './cotacao'

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Pedido dentro da loja; enquanto não estiver liberado, segue pelo WhatsApp.
function Pedir({ para, zap, noApp, icon: Icone, titulo, texto }) {
  const cls = 'flex items-center gap-3 rounded-2xl border border-brand-100 bg-white px-4 py-3.5 shadow-md active:scale-[0.99]'
  const miolo = <><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand"><Icone size={18} aria-hidden="true"/></span>
    <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold text-gray-900">{titulo}</span><span className="block text-[12.5px] text-gray-500">{texto}</span></span>
    <ChevronRight size={18} className="shrink-0 text-brand" aria-hidden="true"/></>
  return noApp ? <Link to={para} className={cls}>{miolo}</Link> : <a href={zap} target="_blank" rel="noopener noreferrer" className={cls}>{miolo}</a>
}

// Início da loja personalizada: o visual da Lojinha do Turiva com a marca, as
// cores e só os passeios da agência. Todo pedido vai para o WhatsApp dela.
export default function LojaInicio() {
  const navigate = useNavigate()
  const { dados, loja, nome, slug, servicos, pedidosNoApp } = useLoja()
  const [buscando, setBuscando] = useState(false)
  const [termo, setTermo] = useState('')
  const [copiado, setCopiado] = useState(false)
  const q = semAcento(termo.trim())
  const lista = servicos.filter(s => !q || semAcento(s.name + ' ' + (s.short_description || '')).includes(q))
  const grupos = [
    { id: 'mais', icon: Flame, titulo: 'Mais procurados', itens: lista.filter(s => s.featured) },
    { id: 'nossos', icon: Sparkles, titulo: `Só na ${nome}`, itens: lista.filter(s => s.own) },
    { id: 'todos', icon: Compass, titulo: 'Passeios', itens: lista.filter(s => !s.own && !s.featured) },
  ].filter(g => g.itens.length)
  const capa = loja.cover_url || servicos.find(s => s.cover_image_url)?.cover_image_url

  async function compartilhar() {
    const url = window.location.origin + raizDoApp().replace(/\/$/, '')
    try {
      if (navigator.share) await navigator.share({ title: nome, url })
      else { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }
    } catch { /* cancelado */ }
  }
  const redondo = 'grid h-10 w-10 place-items-center rounded-full bg-white text-gray-700 shadow-sm active:scale-95'

  return <div className="turiva-tours-visual2026 lg:pb-10">
    <header className="loja-topo px-4 pb-12 pt-6 text-white lg:mx-6 lg:mt-6 lg:rounded-3xl lg:px-8 lg:pb-14">
      <div className="flex items-start gap-3">
        <LogoDaLoja tamanho="h-[52px] w-[52px] text-2xl"/>
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="line-clamp-2 text-[19px] font-extrabold leading-tight lg:text-[26px]">{nome}<BadgeCheck size={17} className="ml-1 inline align-[-2px]" aria-label="Parceiro verificado"/></h1>
          <p className="mt-1 truncate text-[12.5px] text-white/85">@{slug.replace(/^@/, '')}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => { setBuscando(v => !v); setTermo('') }} aria-label="Buscar passeio" aria-expanded={buscando} className={redondo}>{buscando ? <X size={18}/> : <Search size={18}/>}</button>
          <button type="button" onClick={compartilhar} aria-label="Compartilhar a loja" className={redondo}><Share2 size={17}/></button>
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-white/90">
          {loja.city && <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true"/>{loja.city}</span>}
          {dados.rating_count > 0 && <span className="inline-flex items-center gap-1 font-semibold"><Star size={13} className="fill-amber-300 text-amber-300" aria-hidden="true"/>{Number(dados.rating_average).toLocaleString('pt-BR', { minimumFractionDigits: 1 })} ({dados.rating_count})</span>}
          {loja.instagram && <a href={'https://instagram.com/' + loja.instagram} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:underline"><Instagram size={13} aria-hidden="true"/>{loja.instagram}</a>}
        </p>
        <div className="loja-idiomas shrink-0"><HeaderLanguagePicker/></div>
      </div>
      {copiado && <p role="status" className="mt-2 text-[12.5px] font-semibold">Link copiado</p>}
      {buscando && <input autoFocus type="search" value={termo} onChange={e => setTermo(e.target.value)} placeholder="Buscar passeio" aria-label="Buscar passeio"
        className="mt-3 h-11 w-full rounded-xl bg-white px-4 text-[15px] text-gray-900 outline-none placeholder:text-gray-400"/>}
    </header>

    <div className="relative z-10 -mt-7 space-y-5 px-4 lg:px-6">
      <div className="grid gap-2.5 lg:grid-cols-2">
        <Pedir para="/passeio-personalizado" zap={linkCotacao(loja.whatsapp, nome, 'um passeio sob medida')} noApp={pedidosNoApp} icon={Sparkles} titulo="Montar meu passeio" texto={`Escolha o roteiro e receba o valor de ${nome}.`}/>
        <Pedir para="/translado" zap={linkCotacao(loja.whatsapp, nome, 'um translado')} noApp={pedidosNoApp} icon={Car} titulo="Pedir translado" texto="Aeroporto, vila, pousada: diga de onde e para onde."/>
      </div>

      {!q && capa && <PromoBanner foto={capa} titulo="As melhores experiências" destaque={loja.city ? 'em ' + loja.city : 'com ' + nome}
        onCta={() => document.getElementById('passeios-da-loja')?.scrollIntoView({ behavior: 'smooth' })}/>}
      {!q && loja.bio && <p className="text-[14.5px] leading-relaxed text-gray-700">{loja.bio}</p>}

      <div id="passeios-da-loja" className="scroll-mt-4 space-y-6">
        {grupos.map(g => <section key={g.id} aria-label={g.titulo}>
          <SectionHeader icon={g.icon} title={g.titulo}/>
          <div className="loja-cartoes -mr-4 flex snap-x gap-3 overflow-x-auto pb-2 pr-4 scrollbar-hide lg:mr-0 lg:flex-wrap lg:overflow-visible lg:pr-0">
            {g.itens.map(s => <TourCard key={s.id} tour={paraCartao(s)} onSelect={() => navigate('/passeio/' + s.id)}/>)}
          </div>
        </section>)}
        {!grupos.length && <p className="rounded-2xl bg-white p-6 text-center text-[14px] text-gray-500">{q ? 'Nenhum passeio encontrado com esse nome.' : 'Peça pelo WhatsApp os passeios disponíveis.'}</p>}
      </div>

      <BenefitsStrip itens={[
        { icon: Compass, titulo: 'Escolha', texto: 'o passeio e os detalhes' },
        { icon: MessagesSquare, titulo: 'Converse', texto: 'direto com a agência' },
        { icon: CalendarCheck, titulo: 'Combine', texto: 'data, pessoas e valor' },
      ]}/>
      <a href={linkCotacao(loja.whatsapp, nome)} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#1fa855] text-[15px] font-bold text-white lg:mx-auto lg:w-80"><MessageCircle size={18} aria-hidden="true"/>Falar com a agência</a>
      <p className="pb-4 text-center text-[12px] text-gray-500">Loja criada com Turiva</p>
    </div>
  </div>
}
