// Seletor de semana (uma linha com 7 dias), usado na agenda do painel do
// operador e na agenda de reservas do Admin — o mesmo componente nos dois.
// Arrastar para os lados troca a semana (a linha acompanha o dedo); as setas
// do título trocam o mês; "Ver o mês inteiro" volta ao calendário completo.
import { useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import { NIVEIS } from '../lib/agendaOperacao.js'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

export default function SeletorSemana({ semana = [], mes, dia, hoje, marcas, filtro, onEscolher, onSemana, onMes, onHoje, onVerMes }) {
  const [toque, setToque] = useState(null)
  const [arraste, setArraste] = useState(0)
  const fim = (e) => {
    if (toque == null) return
    const dx = e.changedTouches[0].clientX - toque
    setToque(null); setArraste(0)
    if (Math.abs(dx) > 50) onSemana(dx < 0 ? 1 : -1)
  }
  const faixa = semana.length === 7 ? (() => {
    const a = new Date(semana[0].iso + 'T12:00:00'), b = new Date(semana[6].iso + 'T12:00:00')
    const m = (d) => MESES[d.getMonth()].slice(0, 3).toLowerCase()
    return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${m(b)}` : `${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`
  })() : ''

  return (
    <div className="overflow-hidden rounded-3xl bg-[#121214] text-white">
      <div className="flex items-center gap-1 px-3 pt-3">
        <button type="button" onClick={() => onMes(-1)} aria-label="Mês anterior" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15"><ChevronLeft size={18} /></button>
        <p className="min-w-0 flex-1 text-center" aria-live="polite"><span className="text-[17px] font-extrabold">{MESES[mes.mes]}</span> <span className="text-[13px] font-semibold text-white/70">{mes.ano}</span></p>
        <button type="button" onClick={() => onMes(1)} aria-label="Próximo mês" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15"><ChevronRight size={18} /></button>
      </div>
      <div className="flex items-center justify-center gap-2 pb-1 text-[11.5px] font-semibold text-white/75">
        <span>{faixa}</span>
        {dia !== hoje && <button type="button" onClick={onHoje} className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-extrabold text-white">Hoje</button>}
      </div>
      <div onTouchStart={(e) => setToque(e.touches[0].clientX)} onTouchMove={(e) => toque != null && setArraste(Math.max(-120, Math.min(120, e.touches[0].clientX - toque)))} onTouchEnd={fim}
        className="relative flex items-center px-1 pb-2 pt-1">
        <button type="button" onClick={() => onSemana(-1)} aria-label="Semana anterior" className="hidden h-10 w-7 shrink-0 place-items-center text-white/70 sm:grid"><ChevronLeft size={16} /></button>
        <div className="grid flex-1 grid-cols-7 gap-1 px-1" style={{ transform: `translateX(${arraste}px)`, transition: toque == null ? 'transform .2s ease' : 'none', opacity: 1 - Math.abs(arraste) / 300 }}>
          {semana.map((d, k) => {
            const m = marcas?.get(d.iso)
            const escolhido = !filtro && d.iso === dia
            const ehHoje = d.iso === hoje
            return (
              <button key={d.iso} type="button" onClick={() => onEscolher(d.iso)} aria-pressed={escolhido}
                aria-label={`${DIAS_LONGOS[k]}, ${d.dia}${m ? ` — ${m.total} ${m.total === 1 ? 'reserva' : 'reservas'}, ${NIVEIS[m.pior].rotulo.toLowerCase()}` : ''}${ehHoje ? ' (hoje)' : ''}`}
                className={`flex h-[64px] flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors active:scale-95 ${
                  escolhido ? 'bg-brand text-white shadow-lg shadow-black/30' : ehHoje ? 'bg-white/[0.07] ring-2 ring-inset ring-brand' : 'bg-white/[0.07] hover:bg-white/15'}`}>
                <span className={`text-[10px] font-bold uppercase ${escolhido ? 'text-white/85' : 'text-white/55'}`}>{SEMANA[k]}</span>
                <span className="text-[17px] font-extrabold leading-none">{d.dia}</span>
                {m ? <span className={`mt-0.5 h-[6px] w-[6px] rounded-full ${escolhido ? 'bg-white' : NIVEIS[m.pior].cor}`} aria-hidden="true" /> : <span className="mt-0.5 h-[6px]" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => onSemana(1)} aria-label="Próxima semana" className="hidden h-10 w-7 shrink-0 place-items-center text-white/70 sm:grid"><ChevronRight size={16} /></button>
      </div>
      {onVerMes && <button type="button" onClick={onVerMes} aria-expanded={false}
        className="flex w-full items-center justify-center gap-1 border-t border-white/10 py-2 text-[11.5px] font-bold text-sky-400 hover:bg-white/5">
        Ver o mês inteiro <ChevronDown size={14} />
      </button>}
    </div>
  )
}
