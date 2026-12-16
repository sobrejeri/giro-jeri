// Topo da tela de Operações: a faixa "Hoje" (quantos serviços, valor e quantos
// estão sem despacho) e a PRÓXIMA SAÍDA com o botão certo a um toque.
// Substitui os 4 cartões de contagem, que repetiam as abas de filtro.
import { useEffect, useMemo, useState } from 'react'
import { CalendarCheck, Wallet, Truck, MapPin, Users, UserCheck, Play, Clock } from 'lucide-react'
import { proximaSaida, resumoDoDia, quandoSai } from '../lib/agendaOperacao'

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function ResumoHoje({ reservas = [], onDespachar, onIniciar }) {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30_000); return () => clearInterval(t) }, [])
  const hoje = useMemo(() => resumoDoDia(reservas, agora), [reservas, agora])
  const prox = useMemo(() => proximaSaida(reservas, agora), [reservas, agora])

  return (
    <div className="space-y-3">
      {/* Faixa "Hoje" */}
      <div className="grid grid-cols-3 divide-x divide-gray-100 rounded-2xl bg-white py-3 shadow-sm ring-1 ring-gray-100" aria-label="Resumo de hoje">
        {[
          [CalendarCheck, hoje.servicos, hoje.servicos === 1 ? 'serviço hoje' : 'serviços hoje', 'text-brand'],
          [Wallet, moeda(hoje.valor), 'valor do dia', 'text-emerald-600'],
          [Truck, hoje.semDespacho, 'sem despacho', hoje.semDespacho ? 'text-amber-600' : 'text-gray-400'],
        ].map(([Icone, valor, rotulo, cor]) => (
          <div key={rotulo} className="flex min-w-0 flex-col items-center px-2 text-center">
            <Icone size={16} className={cor} aria-hidden="true" />
            <span className="mt-1 truncate text-[17px] font-extrabold leading-tight text-gray-900 tabular-nums">{valor}</span>
            <span className="text-[11px] leading-tight text-gray-500">{rotulo}</span>
          </div>
        ))}
      </div>

      {/* Próxima saída */}
      {prox ? (() => {
        const { b, acao } = prox
        const q = quandoSai(b, agora)
        return (
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-gray-900 to-gray-800 p-4 text-white shadow-sm">
            <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-brand/25 blur-2xl" />
            <div className="relative flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-white/60">Próxima saída</p>
                <p className={`mt-0.5 flex items-center gap-1.5 text-[17px] font-extrabold ${q.logo ? 'text-amber-300' : ''}`}>
                  <Clock size={16} aria-hidden="true" className="shrink-0" />{q.texto}
                </p>
                <p className="mt-1 truncate text-sm font-semibold">{b.users?.full_name || 'Cliente'} · <span className="text-white/70">{b.service_type === 'tour' ? 'Passeio' : 'Transfer'}</span></p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-white/65">
                  {(b.pickup_place_name || b.origin_text) && <span className="flex min-w-0 items-center gap-1"><MapPin size={12} className="shrink-0" /><span className="truncate">{b.pickup_place_name || b.origin_text}</span></span>}
                  {b.people_count ? <span className="flex items-center gap-1"><Users size={12} />{b.people_count} pax</span> : null}
                </p>
              </div>
              <div className="shrink-0 self-center">
                {acao === 'despachar' && <button type="button" onClick={() => onDespachar(b)} className="flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2.5 text-sm font-bold active:scale-95"><UserCheck size={15} />Despachar</button>}
                {acao === 'iniciar' && <button type="button" onClick={() => onIniciar(b)} className="flex items-center gap-1.5 rounded-xl bg-green-600 px-3.5 py-2.5 text-sm font-bold active:scale-95"><Play size={14} />Iniciar</button>}
                {acao === 'pagamento' && <span className="block rounded-xl bg-white/10 px-3 py-2 text-center text-xs font-bold leading-tight text-sky-200">Aguardando<br />pagamento</span>}
              </div>
            </div>
          </div>
        )
      })() : (
        <div className="rounded-2xl bg-white px-4 py-3 text-sm text-gray-500 shadow-sm ring-1 ring-gray-100">Nenhuma saída marcada daqui para frente.</div>
      )}
    </div>
  )
}
