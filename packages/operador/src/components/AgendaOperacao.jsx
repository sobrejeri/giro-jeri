// Agenda da tela de Operações: calendário do mês com a situação de cada dia,
// alertas do que pede ação e as reservas do dia escolhido.
// `renderReserva(b)` desenha o cartão de cada reserva (com os botões de sempre).
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, AlertTriangle, Clock, Wallet, CalendarDays, X } from 'lucide-react'
import { NIVEIS, situacaoReserva, marcasPorDia, resumoAlertas, semanasDoMes, ordenarPorAcao, isoDoDia } from '../lib/agendaOperacao'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const ALERTAS = [
  { nivel: 'vencida', rotulo: 'Vencidas', dica: 'agir agora', Icone: AlertTriangle, fundo: 'bg-red-50 text-red-700 ring-1 ring-red-100', icone: 'bg-red-500 text-white', ativo: 'bg-gradient-to-br from-red-500 to-red-600 text-white ring-0' },
  { nivel: 'urgente', rotulo: 'Atenção', dica: 'próximas 24h', Icone: Clock, fundo: 'bg-amber-50 text-amber-800 ring-1 ring-amber-100', icone: 'bg-amber-500 text-white', ativo: 'bg-gradient-to-br from-amber-400 to-amber-500 text-white ring-0' },
  { nivel: 'pagamento', rotulo: 'Pagamento', dica: 'aguardando cliente', Icone: Wallet, fundo: 'bg-sky-50 text-sky-800 ring-1 ring-sky-100', icone: 'bg-sky-500 text-white', ativo: 'bg-gradient-to-br from-sky-500 to-sky-600 text-white ring-0' },
]
const tituloDoDia = (iso, hoje) => {
  const d = new Date(iso + 'T12:00:00')
  const amanha = new Date(hoje + 'T12:00:00'); amanha.setDate(amanha.getDate() + 1)
  const nome = iso === hoje ? 'Hoje' : iso === isoDoDia(amanha) ? 'Amanhã' : DIAS_LONGOS[d.getDay()]
  return `${nome}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}`
}

export default function AgendaOperacao({ reservas = [], renderReserva }) {
  // "Agora" anda sozinho: uma reserva vira "vencida" sem precisar recarregar.
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 60_000); return () => clearInterval(t) }, [])
  const hoje = isoDoDia(agora)
  const [dia, setDia] = useState(hoje)
  const [mes, setMes] = useState(() => ({ ano: agora.getFullYear(), mes: agora.getMonth() }))
  const [filtro, setFiltro] = useState(null)   // 'vencida' | 'urgente' | 'pagamento' | null

  const marcas = useMemo(() => marcasPorDia(reservas, agora), [reservas, agora])
  const alertas = useMemo(() => resumoAlertas(reservas, agora), [reservas, agora])
  const semanas = useMemo(() => semanasDoMes(mes.ano, mes.mes), [mes])
  const doFiltro = useMemo(() => filtro ? ordenarPorAcao(reservas.filter((b) => situacaoReserva(b, agora)?.nivel === filtro), agora) : null, [filtro, reservas, agora])
  // No dia, ordem de horário (a linha do tempo mostra a hora à esquerda); a
  // situação de cada uma aparece na cor e no motivo.
  const doDia = useMemo(() => reservas.filter((b) => b.service_date === dia && situacaoReserva(b, agora))
    .sort((a, b) => String(a.service_time || '').localeCompare(String(b.service_time || ''))), [reservas, dia, agora])

  const andarMes = (n) => setMes(({ ano, mes: m }) => { const d = new Date(ano, m + n, 1); return { ano: d.getFullYear(), mes: d.getMonth() } })
  const irParaHoje = () => { setDia(hoje); setMes({ ano: agora.getFullYear(), mes: agora.getMonth() }); setFiltro(null) }
  const escolherDia = (iso) => { setDia(iso); setFiltro(null) }
  const lista = doFiltro || doDia

  const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const totalDia = lista.reduce((t, b) => t + Number(b.total_amount || 0), 0)
  const vencidasNaLista = lista.filter((b) => situacaoReserva(b, agora)?.nivel === 'vencida').length

  return (
    <div className="lg:grid lg:grid-cols-[minmax(330px,410px)_minmax(0,1fr)] lg:gap-6 lg:items-start space-y-4 lg:space-y-0">
      <div className="space-y-3 lg:sticky lg:top-4">
        {/* Alertas: o que precisa de ação, em qualquer data */}
        <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Reservas que pedem ação">
          {ALERTAS.map(({ nivel, rotulo, dica, Icone, fundo, icone, ativo }) => {
            const n = alertas[nivel]
            const on = filtro === nivel
            return (
              <button key={nivel} type="button" aria-pressed={on} disabled={!n && !on}
                onClick={() => setFiltro(on ? null : nivel)}
                className={`relative overflow-hidden rounded-2xl p-3 text-left shadow-sm transition-all active:scale-[.98] disabled:opacity-55 ${on ? ativo : fundo}`}>
                <span aria-hidden="true" className={`absolute -right-4 -top-4 h-14 w-14 rounded-full ${on ? 'bg-white/15' : 'bg-white/60'}`} />
                <span className={`relative grid h-8 w-8 place-items-center rounded-xl ${on ? 'bg-white/20 text-white' : icone}`}><Icone size={16} aria-hidden="true" /></span>
                <span className="relative mt-2 block text-[26px] font-extrabold leading-none tabular-nums">{n}</span>
                <span className="relative mt-1 block text-[11.5px] font-bold leading-tight">{rotulo}</span>
                <span className={`relative block text-[10px] leading-tight ${on ? 'text-white/80' : 'opacity-70'}`}>{dica}</span>
              </button>
            )
          })}
        </div>

        {/* Calendário */}
        <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#ff8a2a] via-[#ff6a00] to-[#e24400] p-3 pb-2 text-white shadow-[0_16px_34px_-16px_rgba(226,68,0,.7)]">
          <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-white/10" />
          <div className="relative flex items-center gap-1 px-1 pb-2">
            <button type="button" onClick={() => andarMes(-1)} aria-label="Mês anterior" className="grid h-9 w-9 place-items-center rounded-full bg-white/15 hover:bg-white/25"><ChevronLeft size={19} /></button>
            <p className="flex-1 text-center text-base font-extrabold tracking-wide" aria-live="polite">{MESES[mes.mes]} <span className="font-semibold text-white/80">{mes.ano}</span></p>
            <button type="button" onClick={() => andarMes(1)} aria-label="Próximo mês" className="grid h-9 w-9 place-items-center rounded-full bg-white/15 hover:bg-white/25"><ChevronRight size={19} /></button>
            <button type="button" onClick={irParaHoje} className="ml-1 rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-brand shadow-sm">Hoje</button>
          </div>
          <div className="relative grid grid-cols-7 text-center text-[11px] font-bold text-white/70">
            {SEMANA.map((d, i) => <span key={i} className="py-1">{d}</span>)}
          </div>
          {semanas.map((semana, i) => (
            <div key={i} className="relative grid grid-cols-7 border-t border-white/10">
              {semana.map((d) => {
                const m = marcas.get(d.iso)
                const escolhido = !filtro && d.iso === dia
                const ehHoje = d.iso === hoje
                return (
                  <button key={d.iso} type="button" onClick={() => escolherDia(d.iso)}
                    aria-label={`${d.dia}${m ? ` — ${m.total} ${m.total === 1 ? 'reserva' : 'reservas'}, ${NIVEIS[m.pior].rotulo.toLowerCase()}` : ''}`}
                    aria-pressed={escolhido}
                    className="flex h-[52px] flex-col items-center justify-center gap-1">
                    <span className={`grid h-8 w-8 place-items-center rounded-full text-[14px] transition-all ${
                      escolhido ? 'bg-white font-extrabold text-brand shadow-md scale-105'
                        : ehHoje ? 'font-extrabold ring-2 ring-white'
                        : d.doMes ? 'font-semibold' : 'font-medium text-white/40'}`}>{d.dia}</span>
                    {m ? (
                      <span className={`min-w-[18px] rounded-full px-1 text-[10px] font-extrabold leading-[15px] shadow-sm ${NIVEIS[m.pior].selo} ${d.doMes ? '' : 'opacity-60'}`}>{m.total}</span>
                    ) : <span className="h-[15px]" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          ))}
          <div className="relative mt-1 flex flex-wrap justify-center gap-1.5 border-t border-white/15 px-1 pt-2 text-[10.5px] font-semibold">
            {['vencida', 'urgente', 'pagamento', 'ok'].map((n) => (
              <span key={n} className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5">
                <span className={`h-2 w-2 rounded-full ring-1 ring-white/80 ${NIVEIS[n].cor}`} />{NIVEIS[n].rotulo}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Reservas do dia (ou do alerta escolhido) */}
      <section aria-live="polite" className="space-y-3">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-gray-100">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${filtro ? ALERTAS.find((a) => a.nivel === filtro).icone : 'bg-brand/10 text-brand'}`}>
            {filtro ? (() => { const I = ALERTAS.find((a) => a.nivel === filtro).Icone; return <I size={20} /> })() : <CalendarDays size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-extrabold text-gray-900">{filtro ? ALERTAS.find((a) => a.nivel === filtro).rotulo : tituloDoDia(dia, hoje)}</h3>
            <p className="text-xs text-gray-500">
              {lista.length} {lista.length === 1 ? 'reserva' : 'reservas'}{lista.length ? ` · ${moeda(totalDia)}` : ''}
              {!filtro && vencidasNaLista > 0 && <span className="font-bold text-red-600"> · {vencidasNaLista} {vencidasNaLista === 1 ? 'vencida' : 'vencidas'}</span>}
            </p>
          </div>
          {filtro && <button type="button" onClick={() => setFiltro(null)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-600"><X size={13} /> Ver o dia</button>}
        </div>
        {lista.length === 0 && (
          <div className="rounded-2xl bg-white py-10 text-center ring-1 ring-gray-100">
            <CalendarDays size={30} className="mx-auto mb-2 text-gray-200" />
            <p className="text-sm text-gray-400">{filtro ? 'Nada nesta situação.' : 'Nenhuma reserva neste dia.'}</p>
          </div>
        )}
        {/* Linha do tempo: horário à esquerda, a reserva à direita */}
        <ol className="space-y-3">
          {lista.map((b, i) => {
            const s = situacaoReserva(b, agora)
            const N = NIVEIS[s.nivel]
            const hora = (b.service_time || '').slice(0, 5)
            return (
              <li key={b.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                <div className="relative flex flex-col items-center pt-3">
                  <span className="text-[13px] font-extrabold tabular-nums text-gray-900">{hora || '—'}</span>
                  {filtro && <span className="mt-0.5 text-[10px] font-semibold text-gray-400">{b.service_date === hoje ? 'Hoje' : b.service_date.split('-').reverse().slice(0, 2).join('/')}</span>}
                  <span className={`mt-1.5 h-3 w-3 rounded-full ring-4 ${N.cor} ${N.anel}`} aria-hidden="true" />
                  {i < lista.length - 1 && <span className="mt-1 w-px flex-1 bg-gray-200" aria-hidden="true" />}
                </div>
                <div className="min-w-0 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">
                  <div className={`flex items-center gap-1.5 px-4 py-2 text-[11.5px] font-bold ${N.faixa}`}>
                    <span className={`h-2 w-2 rounded-full ${N.cor}`} />{s.motivo}
                  </div>
                  {renderReserva(b)}
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
