import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ParkingSquare, Clock3, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'

// Até confirmar disponibilidade no servidor, não monta o catálogo nem o
// formulário. A página é compartilhada entre loja, site, celular e desktop.
export default function EstacionamentoDisponibilidade({ children }) {
  const { t } = useTranslation()
  const { data, isError } = useQuery({ queryKey: ['public-settings'], queryFn: api.getPublicSettings, staleTime: 0, refetchOnMount: 'always' })
  if (!isError && data?.parking_paused === false) return children
  return <main className="mx-auto max-w-3xl px-4 pb-24 pt-8 sm:px-6 lg:pt-12">
    <header className="mb-6"><h1 className="text-xl font-extrabold text-gray-900">{t('estacionamentoPg.wait.title')}</h1></header>
    <section aria-labelledby="estacionamento-breve" className="relative overflow-hidden rounded-3xl border border-gray-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10 sm:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-brand" />
      <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-brand/10 text-brand"><ParkingSquare size={44} strokeWidth={1.7}/></div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800"><Clock3 size={14}/>{t('estacionamentoPg.wait.badge')}</span>
      <h2 id="estacionamento-breve" className="mx-auto mt-4 max-w-lg text-2xl font-black leading-tight text-gray-900 sm:text-3xl">{t('estacionamentoPg.wait.heading')}</h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-gray-600 sm:text-base">{t('estacionamentoPg.wait.message')}</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link to="/passeios" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-white">{t('estacionamentoPg.wait.tours')} <ArrowRight size={15}/></Link>
        <Link to="/transfers" className="inline-flex min-h-11 items-center rounded-xl border border-gray-200 px-5 py-3 text-sm font-bold text-gray-700">{t('estacionamentoPg.wait.transfers')}</Link>
      </div>
    </section>
  </main>
}
