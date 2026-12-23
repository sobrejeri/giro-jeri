// Agenda da tela de Operações: calendário do mês com a situação de cada dia,
// alertas do que pede ação e as reservas do dia escolhido.
// `renderReserva(b)` desenha o cartão de cada reserva (com os botões de sempre).
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, AlertTriangle, Clock, Wallet, CalendarDays, Search, X } from 'lucide-react'
import SeletorSemana from './SeletorSemana'
import { nomeServico, pessoas } from '../lib/textos'
import { NIVEIS, situacaoReserva, marcasPorDia, semanasDoMes, ordenarPorAcao, isoDoDia } from '../lib/agendaOperacao'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
export const ALERTAS = [
  { nivel: 'vencida', rotulo: 'Vencidas', dica: 'agir agora', Icone: AlertTriangle, chip: 'border-red-200 bg-red-50 text-red-700', chipAtivo: 'border-red-600 bg-red-600 text-white', fundo: 'bg-red-50 text-red-700 ring-1 ring-red-100', icone: 'bg-red-500 text-white', ativo: 'bg-gradient-to-br from-red-500 to-red-600 text-white ring-0' },
  { nivel: 'urgente', rotulo: 'Atenção 24h', dica: 'próximas 24h', Icone: Clock, chip: 'border-amber-200 bg-amber-50 text-amber-800', chipAtivo: 'border-amber-500 bg-amber-500 text-white', fundo: 'bg-amber-50 text-amber-800 ring-1 ring-amber-100', icone: 'bg-amber-500 text-white', ativo: 'bg-gradient-to-br from-amber-400 to-amber-500 text-white ring-0' },
  { nivel: 'pagamento', rotulo: 'Ag. pagamento', dica: 'aguardando cliente', Icone: Wallet, chip: 'border-sky-200 bg-sky-50 text-sky-800', chipAtivo: 'border-sky-600 bg-sky-600 text-white', fundo: 'bg-sky-50 text-sky-800 ring-1 ring-sky-100', icone: 'bg-sky-500 text-white', ativo: 'bg-gradient-to-br from-sky-500 to-sky-600 text-white ring-0' },
]
const tituloDoDia = (iso, hoje) => {
  const d = new Date(iso + 'T12:00:00')
  const amanha = new Date(hoje + 'T12:00:00'); amanha.setDate(amanha.getDate() + 1)
  const nome = iso === hoje ? 'Hoje' : iso === isoDoDia(amanha) ? 'Amanhã' : DIAS_LONGOS[d.getDay()]
  return `${nome}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}`
}

// `filtro` / `onFiltro`: o alerta escolhido na fileira de filtros da tela de
// Operações (Vencidas, Atenção, Pagamento). Sem ele, mostra o dia escolhido.
// `busca`: com texto na busca, mostra o que foi achado em QUALQUER dia — antes só
// procurava no dia aberto, e um código de outro dia parecia não existir.
export default function AgendaOperacao({ reservas = [], renderReserva, filtro = null, onFiltro = () => {}, busca = '', onLimparBusca = () => {} }) {
  // "Agora" anda sozinho: uma reserva vira "vencida" sem precisar recarregar.
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 60_000); return () => clearInterval(t) }, [])
  const hoje = isoDoDia(agora)
  const [dia, setDia] = useState(hoje)
  const [mes, setMes] = useState(() => ({ ano: agora.getFullYear(), mes: agora.getMonth() }))
  const setFiltro = onFiltro

  const marcas = useMemo(() => marcasPorDia(reservas, agora), [reservas, agora])
  const semanas = useMemo(() => semanasDoMes(mes.ano, mes.mes), [mes])
  const doFiltro = useMemo(() => filtro ? ordenarPorAcao(reservas.filter((b) => situacaoReserva(b, agora)?.nivel === filtro), agora) : null, [filtro, reservas, agora])
  // No dia, ordem de horário (a linha do tempo mostra a hora à esquerda); a
  // situação de cada uma aparece na cor e no motivo.
  const doDia = useMemo(() => reservas.filter((b) => b.service_date === dia && situacaoReserva(b, agora))
    .sort((a, b) => String(a.service_time || '').localeCompare(String(b.service_time || ''))), [reservas, dia, agora])

  const andarMes = (n) => setMes(({ ano, mes: m }) => { const d = new Date(ano, m + n, 1); return { ano: d.getFullYear(), mes: d.getMonth() } })
  // Mês inteiro ou só a semana do dia escolhido (ocupa menos no celular).
  const [semanaSo, setSemanaSo] = useState(() => {
    try { const v = localStorage.getItem('agenda_semana'); if (v === '1' || v === '0') return v === '1' } catch { /* sem armazenamento */ }
    return typeof window !== 'undefined' && window.innerWidth < 1024 // celular: começa na semana
  })
  const alternarSemana = () => setSemanaSo((v) => { try { localStorage.setItem('agenda_semana', v ? '0' : '1') } catch { /* sem armazenamento */ } return !v })
  const andarSemana = (n) => {
    const d = new Date(dia + 'T12:00:00'); d.setDate(d.getDate() + 7 * n)
    setDia(isoDoDia(d)); setMes({ ano: d.getFullYear(), mes: d.getMonth() }); setFiltro(null)
  }
  const andar = (n) => (semanaSo ? andarSemana(n) : andarMes(n))
  const semanasVisiveis = semanaSo ? [semanas.find((sem) => sem.some((d) => d.iso === dia)) || semanas[0]] : semanas
  // Deslizar o dedo para o lado troca de mês (ou de semana).
  const [toque, setToque] = useState(null)
  const fimDoToque = (e) => {
    if (toque == null) return
    const dx = e.changedTouches[0].clientX - toque
    setToque(null)
    if (Math.abs(dx) > 50) andar(dx < 0 ? 1 : -1)
  }
  // Semana como seletor: muda o mês pelas setas do título (vai para a 1ª semana
  // do mês, ou para hoje se for o mês atual).
  const andarMesNaSemana = (n) => {
    const d = new Date(mes.ano, mes.mes + n, 1)
    const alvo = d.getFullYear() === agora.getFullYear() && d.getMonth() === agora.getMonth() ? hoje : isoDoDia(d)
    setDia(alvo); setMes({ ano: d.getFullYear(), mes: d.getMonth() }); setFiltro(null)
  }
  const semanaAtual = semanasVisiveis[0] || []
  const irParaHoje = () => { setDia(hoje); setMes({ ano: agora.getFullYear(), mes: agora.getMonth() }); setFiltro(null) }
  const escolherDia = (iso) => {
    setDia(iso); setFiltro(null)
    const d = new Date(iso + 'T12:00:00')
    if (d.getMonth() !== mes.mes) setMes({ ano: d.getFullYear(), mes: d.getMonth() })
  }
  const buscando = !filtro && !!busca
  const daBusca = useMemo(() => buscando ? reservas.filter((b) => situacaoReserva(b, agora)) : null, [buscando, reservas, agora])
  const lista = doFiltro || daBusca || doDia
  // Cada reserva começa recolhida (cliente, serviço e valor); tocar abre o resto.
  const [abertas, setAbertas] = useState(() => new Set())
  const alternar = (id) => setAbertas((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n })

  const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const totalDia = lista.reduce((t, b) => t + Number(b.total_amount || 0), 0)
  const vencidasNaLista = lista.filter((b) => situacaoReserva(b, agora)?.nivel === 'vencida').length

  return (
    <div className="lg:grid lg:grid-cols-[minmax(330px,410px)_minmax(0,1fr)] lg:gap-6 lg:items-start space-y-4 lg:space-y-0">
      <div className="space-y-3 lg:sticky lg:top-4">
        {/* Semana (padrão no celular): seletor de uma linha, o mesmo do Admin. */}
        {semanaSo && <SeletorSemana dia={dia} hoje={hoje} marcas={marcas} filtro={filtro}
          onEscolher={escolherDia} onMesVisivel={(ano, m) => setMes((x) => (x.ano === ano && x.mes === m ? x : { ano, mes: m }))} onVerMes={alternarSemana} />}
        {!semanaSo && <>
        {/* Calendário do mês */}
        <div onTouchStart={(e) => setToque(e.touches[0].clientX)} onTouchEnd={fimDoToque}
          className="relative overflow-hidden rounded-3xl bg-[#121214] text-white">
          <div className="relative flex items-center gap-2 px-4 pt-4 pb-3">
            <div className="min-w-0 flex-1" aria-live="polite">
              <p className="text-[22px] font-extrabold leading-none tracking-tight">{MESES[mes.mes]}</p>
              <p className="mt-1 text-xs font-semibold text-white/75">{mes.ano}{semanaSo ? ' · semana' : ''}</p>
            </div>
            <button type="button" onClick={irParaHoje} className="rounded-full bg-brand px-3 py-1.5 text-xs font-extrabold text-white shadow-sm active:scale-95">Hoje</button>
            <div className="flex rounded-full bg-white/10 p-0.5">
              <button type="button" onClick={() => andar(-1)} aria-label={semanaSo ? 'Semana anterior' : 'Mês anterior'} className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/20 active:bg-white/25"><ChevronLeft size={18} /></button>
              <button type="button" onClick={() => andar(1)} aria-label={semanaSo ? 'Próxima semana' : 'Próximo mês'} className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/20 active:bg-white/25"><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="relative grid grid-cols-7 px-2 text-center text-[10.5px] font-bold uppercase tracking-wide text-white/70">
            {SEMANA.map((d, i) => <span key={i} className={i === 0 || i === 6 ? 'text-white/55' : ''}>{d}</span>)}
          </div>
          <div className="relative space-y-1 px-2 pb-2 pt-1.5">
            {semanasVisiveis.map((semana, i) => (
              <div key={i} className="grid grid-cols-7 gap-1">
                {semana.map((d) => {
                  const m = marcas.get(d.iso)
                  const escolhido = !filtro && d.iso === dia
                  const ehHoje = d.iso === hoje
                  return (
                    <button key={d.iso} type="button" onClick={() => escolherDia(d.iso)}
                      aria-label={`${d.dia}${m ? ` — ${m.total} ${m.total === 1 ? 'reserva' : 'reservas'}, ${NIVEIS[m.pior].rotulo.toLowerCase()}` : ''}`}
                      aria-pressed={escolhido}
                      className={`relative flex h-[50px] flex-col items-center justify-center gap-[3px] rounded-2xl transition-all active:scale-95 ${
                        escolhido ? 'bg-brand text-white shadow-lg shadow-black/30'
                          : m && d.doMes ? 'bg-white/[.09] hover:bg-white/15'
                          : 'hover:bg-white/10'
                      } ${ehHoje && !escolhido ? 'ring-2 ring-inset ring-brand' : ''}`}>
                      <span className={`text-[15px] leading-none ${escolhido || ehHoje ? 'font-extrabold' : d.doMes ? 'font-semibold' : 'font-medium text-white/35'}`}>{d.dia}</span>
                      {m ? (
                        <span className={`inline-flex items-center gap-[3px] rounded-full px-1.5 text-[9.5px] font-extrabold leading-[14px] ${
                          escolhido ? 'bg-white/25 text-white' : 'bg-white ' + NIVEIS[m.pior].texto} ${d.doMes ? '' : 'opacity-60'}`}>
                          <span className={`h-[5px] w-[5px] rounded-full ${NIVEIS[m.pior].cor}`} />{m.total}
                        </span>
                      ) : <span className="h-[14px]" aria-hidden="true" />}
                      {ehHoje && !escolhido && <span className="sr-only">(hoje)</span>}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
          <button type="button" onClick={alternarSemana} aria-expanded={!semanaSo}
            className="relative flex w-full items-center justify-center gap-1 border-t border-white/15 py-2 text-[11.5px] font-bold text-white/90 hover:bg-white/10">
            {semanaSo ? 'Ver o mês inteiro' : 'Ver só a semana'}
            <ChevronDown size={14} className={`transition-transform ${semanaSo ? '' : 'rotate-180'}`} />
          </button>
        </div>
        </>}
        <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 px-2 text-[11px] font-medium text-gray-500">
          {['vencida', 'urgente', 'pagamento', 'ok', 'concluida'].map((n) => (
            <span key={n} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${NIVEIS[n].cor}`} />{NIVEIS[n].rotulo}</span>
          ))}
        </div>
      </div>

      {/* Reservas do dia (ou do alerta escolhido) */}
      <section aria-live="polite" className="space-y-3">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-gray-100">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${filtro ? ALERTAS.find((a) => a.nivel === filtro).icone : 'bg-brand/10 text-brand'}`}>
            {filtro ? (() => { const I = ALERTAS.find((a) => a.nivel === filtro).Icone; return <I size={20} /> })() : buscando ? <Search size={20} /> : <CalendarDays size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-extrabold text-gray-900">{filtro ? ALERTAS.find((a) => a.nivel === filtro).rotulo : buscando ? `Busca: ${busca}` : tituloDoDia(dia, hoje)}</h3>
            <p className="text-xs text-gray-500">
              {lista.length} {lista.length === 1 ? 'reserva' : 'reservas'}{buscando ? ' em todas as datas' : ''}{lista.length ? ` · ${moeda(totalDia)}` : ''}
              {!filtro && vencidasNaLista > 0 && <span className="font-bold text-red-600"> · {vencidasNaLista} {vencidasNaLista === 1 ? 'vencida' : 'vencidas'}</span>}
            </p>
          </div>
          {filtro && <button type="button" onClick={() => setFiltro(null)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-600"><X size={13} /> Ver o dia</button>}
          {buscando && <button type="button" onClick={onLimparBusca} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-600"><X size={13} /> Limpar</button>}
        </div>
        {lista.length === 0 && (
          <div className="rounded-2xl bg-white py-10 text-center ring-1 ring-gray-100">
            <CalendarDays size={30} className="mx-auto mb-2 text-gray-200" />
            <p className="text-sm text-gray-400">{filtro ? 'Nada nesta situação.' : buscando ? 'Nenhuma reserva com esse nome ou código.' : 'Nenhuma reserva neste dia.'}</p>
          </div>
        )}
        {/* Linha do tempo: horário à esquerda, a reserva à direita */}
        <ol className="space-y-3">
          {lista.map((b, i) => {
            const s = situacaoReserva(b, agora)
            const N = NIVEIS[s.nivel]
            const hora = (b.service_time || '').slice(0, 5)
            const aberta = abertas.has(b.id)
            return (
              <li key={b.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                <div className="relative flex flex-col items-center pt-3">
                  <span className="text-[13px] font-extrabold tabular-nums text-gray-900">{hora || '—'}</span>
                  {(filtro || buscando) && b.service_date && <span className="mt-0.5 text-[10px] font-semibold text-gray-500">{b.service_date === hoje ? 'Hoje' : b.service_date.split('-').reverse().slice(0, 2).join('/')}</span>}
                  <span className={`mt-1.5 h-3 w-3 rounded-full ring-4 ${N.cor} ${N.anel}`} aria-hidden="true" />
                  {i < lista.length - 1 && <span className="mt-1 w-px flex-1 bg-gray-200" aria-hidden="true" />}
                </div>
                <div className="min-w-0 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">
                  <button type="button" onClick={() => alternar(b.id)} aria-expanded={aberta} aria-controls={`reserva-${b.id}`} className="block w-full text-left">
                    <span className={`flex items-center gap-1.5 px-4 py-2 text-[11.5px] font-bold ${N.faixa}`}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${N.cor}`} /><span className="min-w-0 flex-1">{s.motivo}</span>
                      <span className="font-semibold">{aberta ? 'Recolher' : 'Ver mais'}</span>
                      <ChevronDown size={15} aria-hidden="true" className={`shrink-0 transition-transform ${aberta ? 'rotate-180' : ''}`} />
                    </span>
                    {!aberta && <span className="flex items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-gray-900">{b.users?.full_name || 'Cliente'}</span>
                        <span className="block truncate text-[12px] text-gray-500">{nomeServico(b)}{b.people_count ? ` · ${pessoas(b.people_count)}` : ''}</span>
                      </span>
                      <span className="shrink-0 text-[14px] font-extrabold tabular-nums text-gray-900">{moeda(b.total_amount)}</span>
                    </span>}
                  </button>
                  <div id={`reserva-${b.id}`} hidden={!aberta}>{aberta && renderReserva(b)}</div>
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
