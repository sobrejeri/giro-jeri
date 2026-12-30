import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const IDIOMA = { pt: 'pt-BR', en: 'en-US', es: 'es-ES' }
export const idiomaDe = (i18n) => IDIOMA[String(i18n.language || 'pt').slice(0, 2)] || 'pt-BR'
const doDia = (dia) => new Date(`${dia}T12:00:00Z`)
export const escrever = (idioma, dia, o) => new Intl.DateTimeFormat(idioma, { timeZone: 'UTC', ...o }).format(doDia(dia))

// Mês inteiro na própria tela: o dia ocupado aparece riscado antes de a pessoa tocar.
export default function Calendario({ dias, dia, onEscolher }) {
  const { t, i18n } = useTranslation(), idioma = idiomaDe(i18n)
  const porDia = useMemo(() => new Map(dias.map((d) => [d.dia, d])), [dias])
  const [mes, setMes] = useState(dia.slice(0, 7)), primeiro = `${mes}-01`, vazios = doDia(primeiro).getUTCDay()
  useEffect(() => { setMes(dia.slice(0, 7)) }, [dia])
  const total = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0)).getUTCDate()
  const outro = (n) => { const d = doDia(`${mes}-15`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) }
  const seta = 'flex h-10 w-10 items-center justify-center rounded-full text-gray-800 active:bg-gray-100 disabled:text-gray-300'
  return (
    <div>
      <div className="flex items-center justify-between">
        <button type="button" className={seta} disabled={mes <= dias[0].dia.slice(0, 7)} onClick={() => setMes(outro(-1))} aria-label={t('aluguelPg.mesAnterior')}><ChevronLeft size={20} /></button>
        <p className="text-[15px] font-bold text-gray-900 first-letter:uppercase" aria-live="polite">{escrever(idioma, primeiro, { month: 'long', year: 'numeric' })}</p>
        <button type="button" className={seta} disabled={mes >= dias[dias.length - 1].dia.slice(0, 7)} onClick={() => setMes(outro(1))} aria-label={t('aluguelPg.proximoMes')}><ChevronRight size={20} /></button>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => <span key={i} className="py-1 text-[12px] font-semibold text-gray-600">{escrever(idioma, `2026-02-0${i + 1}`, { weekday: 'narrow' })}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {Array.from({ length: vazios }, (_, i) => <span key={`v${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const d = `${mes}-${String(i + 1).padStart(2, '0')}`, x = porDia.get(d), livre = !!x?.livre, sel = d === dia && livre
          return <button key={d} type="button" disabled={!livre} aria-pressed={sel} onClick={() => onEscolher(d)} aria-label={escrever(idioma, d, { day: 'numeric', month: 'long' }) + (x?.especial ? `, ${x.especial}` : '')}
            className={`relative mx-auto flex h-10 w-10 items-center justify-center rounded-full text-[15px] ${sel ? 'bg-brand font-bold text-white' : livre ? 'font-semibold text-gray-900 active:bg-gray-100' : x ? 'text-gray-500 line-through' : 'text-gray-300'}`}>
            {i + 1}{x?.especial && livre && <span className={`absolute bottom-1 h-1 w-1 rounded-full ${sel ? 'bg-white' : 'bg-amber-500'}`} />}
          </button>
        })}
      </div>
    </div>
  )
}
