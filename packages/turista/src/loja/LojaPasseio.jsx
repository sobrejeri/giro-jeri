import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, ChevronLeft, Clock, Minus, Plus, Users, X } from 'lucide-react'
import { api } from '../lib/api'
import { duracao } from '../lib/formato'
import { dificuldade } from '../lib/dificuldade'
import { useLoja } from './LojaContext'
import { BotaoWhatsApp } from './pecas'

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(new Date())
const itens = (v) => String(v || '').split(/[,\n;]/).map(x => x.trim()).filter(Boolean)
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 })

export default function LojaPasseio() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { servicos, pedidosNoApp } = useLoja()
  const [data, setData] = useState('')
  const [pessoas, setPessoas] = useState(2)
  const naVitrine = servicos.find(s => s.id === id)
  const detalhe = useQuery({ queryKey: ['tour', id], queryFn: () => api.getTour(id), enabled: !!naVitrine, retry: 1, staleTime: 300_000 })
  useEffect(() => { window.scrollTo(0, 0) }, [id])

  // Passeio que a agência não vende não abre aqui, nem com o link na mão.
  if (!naVitrine) return <main className="px-6 py-16 text-center"><h1 className="text-lg font-bold text-gray-900">Este passeio não está nesta loja</h1>
    <Link to="/" replace className="mt-4 inline-flex h-11 items-center rounded-xl bg-brand px-5 font-bold text-white">Ver os passeios da loja</Link></main>

  const p = { ...(detalhe.data || {}), ...naVitrine }
  const dif = dificuldade(p.difficulty_level, t)
  const texto = p.full_description || p.short_description
  const outros = servicos.filter(s => s.id !== id).slice(0, 4)
  const listas = [['Incluído', itens(p.includes_text), Check, 'text-emerald-600'], ['Não incluído', itens(p.excludes_text), X, 'text-gray-400']].filter(l => l[1].length)
  const limite = Number(p.max_people) || 99
  const botao = 'grid h-10 w-10 place-items-center rounded-full border border-gray-200 bg-white disabled:opacity-40'

  return <main className="mx-auto max-w-5xl pb-24 lg:px-6 lg:pb-10 lg:pt-6">
    <div className="relative aspect-[4/3] bg-gradient-to-br from-brand-300 to-brand-600 lg:aspect-[21/9] lg:overflow-hidden lg:rounded-3xl">
      {p.cover_image_url && <img src={p.cover_image_url} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
      <button type="button" onClick={() => navigate('/')} aria-label="Voltar para a loja" className="absolute left-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white text-gray-800 shadow"><ChevronLeft size={22}/></button>
    </div>
    <div className="relative z-10 -mt-6 grid gap-6 rounded-t-3xl bg-white px-4 pb-6 pt-5 lg:mt-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:rounded-3xl lg:p-7">
      <div className="min-w-0">
        <h1 className="text-[23px] font-extrabold leading-tight text-gray-900">{p.name}</h1>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-gray-600">
          {p.duration_hours && <span className="inline-flex items-center gap-1.5"><Clock size={14} className="text-brand" aria-hidden="true"/>{duracao(p.duration_hours)}</span>}
          {p.max_people && <span className="inline-flex items-center gap-1.5"><Users size={14} className="text-brand" aria-hidden="true"/>Até {p.max_people} pessoas</span>}
          {dif && <span className="inline-flex items-center gap-1.5"><span className={'h-2 w-2 rounded-full ' + dif.cor}/>{dif.label}</span>}
        </p>
        <p className="mt-3 text-[20px] font-extrabold text-brand">{p.price_from ? brl(p.price_from) : 'Sob cotação'}
          {p.price_from && <span className="ml-1.5 text-[12.5px] font-medium text-gray-500">{p.own ? 'a partir de' : 'por pessoa'}</span>}</p>
        {texto && <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-gray-700">{texto}</p>}
        {listas.map(([titulo, xs, Ic, cor]) => <section key={titulo} className="mt-5"><h2 className="font-bold text-gray-900">{titulo}</h2>
          <ul className="mt-2 space-y-1.5">{xs.map(x => <li key={x} className="flex gap-2 text-[14px] text-gray-700"><Ic size={16} className={'mt-0.5 shrink-0 ' + cor} aria-hidden="true"/>{x}</li>)}</ul></section>)}
      </div>
      <section aria-label="Pedir cotação" className="h-fit rounded-2xl border border-gray-100 bg-gray-50 p-4">
        <label className="block text-[13px] font-semibold text-gray-700">Data (se já souber)
          <input type="date" min={hoje()} value={data} onChange={e => setData(e.target.value)} className="mt-1.5 block h-12 w-full min-w-0 appearance-none rounded-xl border border-gray-200 bg-white px-3 text-[15px] text-gray-900"/></label>
        <div className="mt-4 flex items-center justify-between"><span className="text-[13px] font-semibold text-gray-700">Pessoas</span>
          <div className="flex items-center gap-3"><button type="button" className={botao} disabled={pessoas <= 1} onClick={() => setPessoas(n => n - 1)} aria-label="Menos uma pessoa"><Minus size={16}/></button>
            <output aria-live="polite" className="w-6 text-center text-[17px] font-bold tabular-nums">{pessoas}</output>
            <button type="button" className={botao} disabled={pessoas >= limite} onClick={() => setPessoas(n => n + 1)} aria-label="Mais uma pessoa"><Plus size={16}/></button></div></div>
        {pedidosNoApp && <><Link to={'/passeio-personalizado?' + new URLSearchParams({ passeio: p.id || id, ...(data ? { data } : {}), pessoas })} className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-brand px-5 text-[15px] font-bold text-white">Pedir cotação</Link>
          <p className="mt-2 text-center text-[12.5px] text-gray-500">ou, se preferir conversar</p></>}
        <BotaoWhatsApp pedido={{ passeio: p.name, data, pessoas }} className={(pedidosNoApp ? 'mt-2' : 'mt-4') + ' w-full'}>{pedidosNoApp ? 'Falar no WhatsApp' : undefined}</BotaoWhatsApp>
      </section>
    </div>
    {outros.length > 0 && <section className="px-4 pt-6 lg:px-0"><h2 className="text-[17px] font-extrabold text-gray-900">Veja também</h2>
      <ul className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">{outros.map(s => <li key={s.id}><Link to={'/passeio/' + s.id} className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-sm">
        <span className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-brand-100">{s.cover_image_url && <img src={s.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover"/>}</span>
        <span className="min-w-0 flex-1 text-[14.5px] font-bold text-gray-900">{s.name}</span></Link></li>)}</ul></section>}
  </main>
}
