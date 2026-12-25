// Agenda de reservas do Admin — o MESMO modelo da tela de Operações do
// operador (calendário do mês com a situação de cada dia, alertas do que pede
// ação e a linha do tempo do dia), nas cores do painel escuro do Admin.
// As regras (vencida, atenção 24h, aguardando pagamento) são as mesmas do
// operador: vêm de packages/operador/src/lib/agendaOperacao.js.
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronLeft, ChevronRight, ChevronDown, AlertTriangle, Clock, Wallet, CalendarDays, X,
  Search, Car, MapPin, Radio, Inbox, UserRound, Truck,
} from 'lucide-react'
import { api } from '../lib/api'
import Badge from './ui/Badge'
import { BotaoBaixa, podeDarBaixa } from './PagamentoManual'
import { DevolucaoDaReserva, useDevolucoes } from './Devolucao'
import { NIVEIS, situacaoReserva, marcasPorDia, semanasDoMes, ordenarPorAcao, isoDoDia, resumoAlertas } from '../../../operador/src/lib/agendaOperacao.js'
// Mesmo seletor de semana do painel do operador.
import SeletorSemana from '../../../operador/src/components/SeletorSemana.jsx'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

// Cores do painel escuro para cada situação (a regra é a do operador).
const ESCURO = {
  vencida:   { faixa: 'bg-red-900/30 text-red-300',         anel: 'ring-red-900/50' },
  urgente:   { faixa: 'bg-amber-900/30 text-amber-300',     anel: 'ring-amber-900/50' },
  pagamento: { faixa: 'bg-sky-900/30 text-sky-300',         anel: 'ring-sky-900/50' },
  ok:        { faixa: 'bg-emerald-900/30 text-emerald-300', anel: 'ring-emerald-900/50' },
  concluida: { faixa: 'bg-gray-800 text-gray-400',          anel: 'ring-gray-800' },
  cancelada: { faixa: 'bg-gray-800 text-gray-500',          anel: 'ring-gray-800' },
}
export const ALERTAS_ADMIN = [
  { nivel: 'vencida', rotulo: 'Vencidas', Icone: AlertTriangle, chip: 'border-red-800/60 text-red-300', ativo: 'border-red-600 bg-red-600 text-white', icone: 'bg-red-500 text-white' },
  { nivel: 'urgente', rotulo: 'Atenção 24h', Icone: Clock, chip: 'border-amber-800/60 text-amber-300', ativo: 'border-amber-500 bg-amber-500 text-white', icone: 'bg-amber-500 text-white' },
  { nivel: 'pagamento', rotulo: 'Ag. pagamento', Icone: Wallet, chip: 'border-sky-800/60 text-sky-300', ativo: 'border-sky-600 bg-sky-600 text-white', icone: 'bg-sky-500 text-white' },
]
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const tituloDoDia = (iso, hoje) => {
  const d = new Date(iso + 'T12:00:00')
  const amanha = new Date(hoje + 'T12:00:00'); amanha.setDate(amanha.getDate() + 1)
  const nome = iso === hoje ? 'Hoje' : iso === isoDoDia(amanha) ? 'Amanhã' : DIAS_LONGOS[d.getDay()]
  return `${nome}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}`
}
const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Cartão da reserva (painel escuro): o que é, de quem, quem executa e o despacho.
function CartaoReserva({ b, onRoteamento, onBaixa, onDevolucao, devolvido }) {
  const a = b.operational_assignments?.[0]
  const despacho = [a?.real_vehicle_text, a?.driver_name].filter(Boolean).join(' · ')
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-3">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${b.service_type === 'transfer' ? 'bg-teal-900/40 text-teal-300' : 'bg-orange-900/40 text-brand'}`}>
        {b.service_type === 'transfer' ? <Car size={16} /> : <MapPin size={16} />}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-gray-100 truncate">{b.service_name || (b.service_type === 'tour' ? 'Passeio' : 'Transfer')}</p>
          <span className="text-[10px] font-mono text-gray-500">{b.booking_code}</span>
        </div>
        <p className="text-[12px] text-gray-400 truncate">
          {b.users?.full_name || 'Cliente'} · {b.people_count || 1}p · {b.booking_mode === 'private' ? 'Privativo' : 'Compartilhado'}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          <span className="inline-flex items-center gap-1 text-gray-400"><UserRound size={12} className="text-gray-500" />{b.operator?.full_name || 'Sem operador'}</span>
          <span className={`inline-flex items-center gap-1 ${despacho ? 'text-emerald-300' : 'text-gray-500'}`}><Truck size={12} />{despacho || 'Sem despacho'}</span>
        </div>
      </div>
      <div className="shrink-0 flex flex-col items-end gap-1">
        <Badge value={b.status_commercial} />
        <p className="text-sm font-semibold text-gray-100">{moeda(b.total_amount)}</p>
        {podeDarBaixa(b) && <BotaoBaixa onClick={() => onBaixa?.(b)} />}
        <button onClick={() => onRoteamento?.(b)} title="Quem recebeu esta solicitação, e por quê"
          className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] text-gray-500 hover:text-brand hover:bg-gray-700/40 transition-colors">
          <Radio size={13} /> Roteamento
        </button>
      </div>
      {/* Linha própria: ao lado do valor, apertava o nome da agência no celular. */}
      <div className="flex w-full justify-end empty:hidden"><DevolucaoDaReserva b={b} resumo={devolvido} onClick={() => onDevolucao?.(b)} /></div>
    </div>
  )
}

export default function AgendaReservas({ onRoteamento, onVerAguardandoAceite, onBaixa, onDevolucao }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-agenda-reservas'],
    queryFn: () => api.getOperational({ date: 'all' }),
    refetchInterval: 30_000,
  })
  const todas = useMemo(() => {
    const cols = data?.columns || {}
    return [...Object.values(cols).flat(), ...(data?.cancelled || [])].filter(Boolean)
  }, [data])

  const [busca, setBusca] = useState('')
  const [tipo, setTipo] = useState('')
  const [operador, setOperador] = useState('')
  const [filtro, setFiltro] = useState(null)
  const operadores = useMemo(() => {
    const m = new Map()
    for (const b of todas) if (b.operator_id) m.set(b.operator_id, b.operator?.full_name || 'Operador')
    return [...m.entries()].sort((x, y) => x[1].localeCompare(y[1]))
  }, [todas])
  const reservas = useMemo(() => todas.filter((b) =>
    (!tipo || b.service_type === tipo) &&
    (!operador || (operador === 'sem' ? !b.operator_id : b.operator_id === operador)) &&
    (!busca.trim() || normal(`${b.booking_code} ${b.users?.full_name} ${b.service_name}`).includes(normal(busca.trim())))
  ), [todas, tipo, operador, busca])
  const aguardandoAceite = todas.filter((b) => b.status_commercial === 'awaiting_acceptance').length

  // "Agora" anda sozinho: uma reserva vira "vencida" sem recarregar a tela.
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 60_000); return () => clearInterval(t) }, [])
  const hoje = isoDoDia(agora)
  const [dia, setDia] = useState(hoje)
  const [mes, setMes] = useState(() => ({ ano: agora.getFullYear(), mes: agora.getMonth() }))
  const alertas = useMemo(() => resumoAlertas(reservas, agora), [reservas, agora])
  const marcas = useMemo(() => marcasPorDia(reservas, agora), [reservas, agora])
  const semanas = useMemo(() => semanasDoMes(mes.ano, mes.mes), [mes])
  const lista = useMemo(() => filtro
    ? ordenarPorAcao(reservas.filter((b) => situacaoReserva(b, agora)?.nivel === filtro), agora)
    : reservas.filter((b) => b.service_date === dia && situacaoReserva(b, agora))
      .sort((x, y) => String(x.service_time || '').localeCompare(String(y.service_time || ''))), [filtro, reservas, dia, agora])

  const devolucoes = useDevolucoes(lista)

  const andarMes = (n) => setMes(({ ano, mes: m }) => { const d = new Date(ano, m + n, 1); return { ano: d.getFullYear(), mes: d.getMonth() } })
  const irParaHoje = () => { setDia(hoje); setMes({ ano: agora.getFullYear(), mes: agora.getMonth() }); setFiltro(null) }
  const escolherDia = (iso) => {
    setDia(iso); setFiltro(null)
    const d = new Date(iso + 'T12:00:00')
    if (d.getMonth() !== mes.mes) setMes({ ano: d.getFullYear(), mes: d.getMonth() })
  }
  // Semana (seletor de uma linha) ou mês inteiro — começa na semana no celular.
  const [semanaSo, setSemanaSo] = useState(() => {
    try { const v = localStorage.getItem('admin_agenda_semana'); if (v === '1' || v === '0') return v === '1' } catch { /* sem armazenamento */ }
    return typeof window !== 'undefined' && window.innerWidth < 1024
  })
  const alternarSemana = () => setSemanaSo((v) => { try { localStorage.setItem('admin_agenda_semana', v ? '0' : '1') } catch { /* sem armazenamento */ } return !v })
  const andarSemana = (n) => { const d = new Date(dia + 'T12:00:00'); d.setDate(d.getDate() + 7 * n); setDia(isoDoDia(d)); setMes({ ano: d.getFullYear(), mes: d.getMonth() }); setFiltro(null) }
  const andarMesNaSemana = (n) => {
    const d = new Date(mes.ano, mes.mes + n, 1)
    const alvo = d.getFullYear() === agora.getFullYear() && d.getMonth() === agora.getMonth() ? hoje : isoDoDia(d)
    setDia(alvo); setMes({ ano: d.getFullYear(), mes: d.getMonth() }); setFiltro(null)
  }
  const semanaAtual = semanas.find((sem) => sem.some((d) => d.iso === dia)) || semanas[0] || []
  const totalLista = lista.reduce((t, b) => t + Number(b.total_amount || 0), 0)
  const alertaAtivo = ALERTAS_ADMIN.find((x) => x.nivel === filtro)

  if (isLoading) return <div className="py-16 text-center text-sm text-gray-500">Carregando agenda…</div>
  if (error) return <div className="py-16 text-center text-sm text-red-400">{error.message || 'Não foi possível carregar a agenda.'}</div>

  const chip = 'shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-[13px] font-semibold transition-colors'
  return (
    <div className="space-y-4">
      {/* Busca e filtros — mesma fileira do painel do operador */}
      <div className="rounded-2xl border border-gray-700 bg-gray-800/60 p-3 space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row">
          <div className="relative flex-1 min-w-0">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente, código ou serviço…" aria-label="Buscar reserva"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-100 placeholder-gray-600 focus:outline-none focus:border-brand" />
          </div>
          <select value={operador} onChange={(e) => setOperador(e.target.value)} aria-label="Operador"
            className="h-10 pl-3 pr-8 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 focus:outline-none focus:border-brand lg:w-64">
            <option value="">Todos os operadores</option>
            <option value="sem">Sem operador</option>
            {operadores.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-0.5">
          {aguardandoAceite > 0 && (
            <button type="button" onClick={onVerAguardandoAceite} className={`${chip} border-violet-700/60 text-violet-300 hover:bg-violet-900/30`}>
              <Inbox size={14} /> Aguardando aceite <span className="tabular-nums">{aguardandoAceite}</span>
            </button>
          )}
          {ALERTAS_ADMIN.map(({ nivel, rotulo, Icone, chip: cor, ativo }) => (
            <button key={nivel} type="button" aria-pressed={filtro === nivel} onClick={() => setFiltro(filtro === nivel ? null : nivel)}
              className={`${chip} ${filtro === nivel ? ativo : `${cor} bg-gray-900 hover:bg-gray-800`}`}>
              <Icone size={14} /> {rotulo} <span className="tabular-nums opacity-80">{alertas[nivel]}</span>
            </button>
          ))}
          <span className="mx-1 h-6 w-px bg-gray-700 shrink-0" aria-hidden="true" />
          {[['', 'Todos'], ['tour', 'Passeios'], ['transfer', 'Transfers']].map(([id, rotulo]) => (
            <button key={id || 'todos'} type="button" aria-pressed={tipo === id} onClick={() => setTipo(id)}
              className={`${chip} ${tipo === id ? 'border-brand bg-brand/15 text-brand' : 'border-gray-700 bg-gray-900 text-gray-400 hover:text-gray-200'}`}>
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(330px,410px)_minmax(0,1fr)] lg:gap-6 lg:items-start space-y-4 lg:space-y-0">
        {/* Calendário (igual ao do operador) */}
        <div className="space-y-3 lg:sticky lg:top-4">
          {semanaSo && <SeletorSemana dia={dia} hoje={hoje} marcas={marcas} filtro={filtro}
            onEscolher={escolherDia} onMesVisivel={(ano, m) => setMes((x) => (x.ano === ano && x.mes === m ? x : { ano, mes: m }))} onVerMes={alternarSemana} />}
          {!semanaSo && <div className="relative overflow-hidden rounded-3xl bg-[#121214] text-white ring-1 ring-white/10">
            <div className="relative flex items-center gap-2 px-4 pt-4 pb-3">
              <div className="min-w-0 flex-1" aria-live="polite">
                <p className="text-[22px] font-extrabold leading-none tracking-tight">{MESES[mes.mes]}</p>
                <p className="mt-1 text-xs font-semibold text-white/75">{mes.ano}</p>
              </div>
              <button type="button" onClick={irParaHoje} className="rounded-full bg-brand px-3 py-1.5 text-xs font-extrabold text-white shadow-sm active:scale-95">Hoje</button>
              <div className="flex rounded-full bg-white/10 p-0.5">
                <button type="button" onClick={() => andarMes(-1)} aria-label="Mês anterior" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/20"><ChevronLeft size={18} /></button>
                <button type="button" onClick={() => andarMes(1)} aria-label="Próximo mês" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/20"><ChevronRight size={18} /></button>
              </div>
            </div>
            <div className="relative grid grid-cols-7 px-2 text-center text-[10.5px] font-bold uppercase tracking-wide text-white/70">
              {SEMANA.map((d, i) => <span key={i} className={i === 0 || i === 6 ? 'text-white/55' : ''}>{d}</span>)}
            </div>
            <div className="relative space-y-1 px-2 pb-3 pt-1.5">
              {semanas.map((semana, i) => (
                <div key={i} className="grid grid-cols-7 gap-1">
                  {semana.map((d) => {
                    const m = marcas.get(d.iso)
                    const escolhido = !filtro && d.iso === dia
                    const ehHoje = d.iso === hoje
                    return (
                      <button key={d.iso} type="button" onClick={() => escolherDia(d.iso)} aria-pressed={escolhido}
                        aria-label={`${d.dia}${m ? ` — ${m.total} ${m.total === 1 ? 'reserva' : 'reservas'}, ${NIVEIS[m.pior].rotulo.toLowerCase()}` : ''}`}
                        className={`relative flex h-[50px] flex-col items-center justify-center gap-[3px] rounded-2xl transition-all active:scale-95 ${
                          escolhido ? 'bg-brand text-white shadow-lg shadow-black/30' : m && d.doMes ? 'bg-white/[.09] hover:bg-white/15' : 'hover:bg-white/10'
                        } ${ehHoje && !escolhido ? 'ring-2 ring-inset ring-brand' : ''}`}>
                        <span className={`text-[15px] leading-none ${escolhido || ehHoje ? 'font-extrabold' : d.doMes ? 'font-semibold' : 'font-medium text-white/35'}`}>{d.dia}</span>
                        {m ? (
                          <span className={`inline-flex items-center gap-[3px] rounded-full px-1.5 text-[9.5px] font-extrabold leading-[14px] ${escolhido ? 'bg-white/25 text-white' : 'bg-white ' + NIVEIS[m.pior].texto} ${d.doMes ? '' : 'opacity-60'}`}>
                            <span className={`h-[5px] w-[5px] rounded-full ${NIVEIS[m.pior].cor}`} />{m.total}
                          </span>
                        ) : <span className="h-[14px]" aria-hidden="true" />}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
            <button type="button" onClick={alternarSemana} aria-expanded
              className="relative flex w-full items-center justify-center gap-1 border-t border-white/10 py-2 text-[11.5px] font-bold text-sky-400 hover:bg-white/5">
              Ver só a semana <ChevronDown size={14} className="rotate-180" />
            </button>
          </div>}
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 px-2 text-[11px] font-medium text-gray-400">
            {['vencida', 'urgente', 'pagamento', 'ok'].map((n) => (
              <span key={n} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${NIVEIS[n].cor}`} />{NIVEIS[n].rotulo}</span>
            ))}
          </div>
        </div>

        {/* Reservas do dia (ou do alerta escolhido) */}
        <section aria-live="polite" className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl border border-gray-700 bg-gray-800/60 p-3.5">
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${alertaAtivo ? alertaAtivo.icone : 'bg-brand/15 text-brand'}`}>
              {alertaAtivo ? <alertaAtivo.Icone size={20} /> : <CalendarDays size={20} />}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[15px] font-extrabold text-gray-100">{alertaAtivo ? alertaAtivo.rotulo : tituloDoDia(dia, hoje)}</h3>
              <p className="text-xs text-gray-400">{lista.length} {lista.length === 1 ? 'reserva' : 'reservas'}{lista.length ? ` · ${moeda(totalLista)}` : ''}</p>
            </div>
            {filtro && <button type="button" onClick={() => setFiltro(null)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-700 px-3 py-1.5 text-xs font-bold text-gray-200"><X size={13} /> Ver o dia</button>}
          </div>
          {lista.length === 0 && (
            <div className="rounded-2xl border border-gray-700 bg-gray-800/40 py-10 text-center">
              <CalendarDays size={30} className="mx-auto mb-2 text-gray-600" />
              <p className="text-sm text-gray-500">{filtro ? 'Nada nesta situação.' : 'Nenhuma reserva neste dia.'}</p>
            </div>
          )}
          <ol className="space-y-3">
            {lista.map((b, i) => {
              const s = situacaoReserva(b, agora)
              const N = NIVEIS[s.nivel], E = ESCURO[s.nivel]
              return (
                <li key={b.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                  <div className="relative flex flex-col items-center pt-3">
                    <span className="text-[13px] font-extrabold tabular-nums text-gray-100">{(b.service_time || '').slice(0, 5) || '—'}</span>
                    {filtro && <span className="mt-0.5 text-[10px] font-semibold text-gray-500">{b.service_date === hoje ? 'Hoje' : String(b.service_date || '').split('-').reverse().slice(0, 2).join('/')}</span>}
                    <span className={`mt-1.5 h-3 w-3 rounded-full ring-4 ${N.cor} ${E.anel}`} aria-hidden="true" />
                    {i < lista.length - 1 && <span className="mt-1 w-px flex-1 bg-gray-700" aria-hidden="true" />}
                  </div>
                  <div className="min-w-0 overflow-hidden rounded-2xl border border-gray-700 bg-gray-800/70">
                    <div className={`flex items-center gap-1.5 px-4 py-2 text-[11.5px] font-bold ${E.faixa}`}>
                      <span className={`h-2 w-2 rounded-full ${N.cor}`} />{s.motivo}
                    </div>
                    <CartaoReserva b={b} onRoteamento={onRoteamento} onBaixa={onBaixa} onDevolucao={onDevolucao} devolvido={devolucoes?.[b.id]} />
                  </div>
                </li>
              )
            })}
          </ol>
        </section>
      </div>
    </div>
  )
}
