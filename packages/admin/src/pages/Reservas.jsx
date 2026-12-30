import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { Search, ChevronLeft, ChevronRight, CalendarDays, Radio, Check, X, CheckCircle2, Package, Car, KeyRound, MapPin } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Card from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Input from '../components/ui/Input'
import { diaBR, diaLocal, duracao, horaLocal } from '../../../api/src/lib/aluguel.js'
import AgendaReservas from '../components/AgendaReservas'
import BaixaManual, { BotaoBaixa, podeDarBaixa } from '../components/PagamentoManual'
import Devolucao, { DevolucaoDaReserva, useDevolucoes } from '../components/Devolucao'

const periodoDoAluguel = (b) => (b.aluguel ? `${duracao(b.aluguel.unidade, b.aluguel.quantidade)}, até ${diaBR(diaLocal(b.aluguel.fim))} ${horaLocal(b.aluguel.fim)}` : 'Aluguel de veículo')

// Na ordem do ciclo de vida da reserva, não alfabética: é assim que a fila é
// lida. `awaiting_acceptance` entrou no enum na migration 035 e nunca chegou
// aqui — o filtro simplesmente não oferecia a fila de aceite.
const STATUS_LABELS = {
  awaiting_acceptance: 'Ag. aceite',
  draft:            'Rascunho',
  awaiting_payment: 'Ag. pagamento',
  paid:             'Pago',
  payment_failed:   'Pgto. falhou',
  cancelled:        'Cancelado',
  refunded:         'Reembolsado',
}

// `sempre: true` = aparece mesmo zerada. Ver "0 aguardando aceite" é uma
// informação útil; uma aba de "Reembolsado" vazia é só ruído.
// ── Forma de recebimento ─────────────────────────────────────────────────────
// Sai da tentativa de pagamento APROVADA. Sem aprovada, mostra a última que o
// cliente tentou, apagada e com "·" — saber que ele TENTOU no cartão e não
// passou é informação, e confundir isso com pagamento confirmado não é.
const PAGAMENTO = {
  pix:         { rotulo: 'PIX',      cor: 'bg-teal-900/40 text-teal-300' },
  credit_card: { rotulo: 'Crédito',  cor: 'bg-indigo-900/40 text-indigo-300' },
  debit_card:  { rotulo: 'Débito',   cor: 'bg-sky-900/40 text-sky-300' },
  // Reservas criadas pelo Admin: forma registrada na baixa manual.
  dinheiro:      { rotulo: 'Dinheiro',      cor: 'bg-emerald-900/40 text-emerald-300' },
  transferencia: { rotulo: 'Transferência', cor: 'bg-violet-900/40 text-violet-300' },
}
function FormaPagamento({ metodo, confirmado }) {
  if (!metodo) return <span className="text-gray-600 text-xs">—</span>
  const m = PAGAMENTO[metodo] || { rotulo: metodo, cor: 'bg-gray-800 text-gray-400' }
  return (
    <span
      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
        confirmado ? m.cor : 'bg-gray-800 text-gray-500'
      }`}
      title={confirmado ? 'Pagamento confirmado' : 'Tentativa não confirmada'}
    >
      {m.rotulo}{confirmado ? '' : ' ·'}
    </span>
  )
}

const ABAS_STATUS = [
  { id: '',                    label: 'Todas',         sempre: true },
  { id: 'awaiting_acceptance', label: 'Ag. aceite',    sempre: true },
  { id: 'awaiting_payment',    label: 'Ag. pagamento', sempre: true },
  { id: 'paid',                label: 'Pagas',         sempre: true },
  { id: 'cancelled',           label: 'Canceladas' },
  { id: 'payment_failed',      label: 'Pgto. falhou' },
  { id: 'refunded',            label: 'Reembolsadas' },
  { id: 'draft',               label: 'Rascunho' },
]

const fmt = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Quem recebeu esta solicitação, e por quê.
//
// Existe porque "a notificação foi para todo mundo" não dá para confirmar nem
// desmentir olhando a tela: o filtro roda no servidor e não deixa rastro. Sem
// isso, a conversa vira palpite dos dois lados.
//
// O servidor responde chamando as MESMAS funções do roteamento real — não uma
// cópia da regra, que poderia divergir e fazer esta tela mentir.
function PainelRoteamento({ booking, onClose }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['routing', booking?.id],
    queryFn:  () => api.getBookingRouting(booking.id),
    enabled:  !!booking?.id,
  })

  if (!booking) return null
  const receberam = (data?.operadores || []).filter((o) => o.recebeu)
  const barrados  = (data?.operadores || []).filter((o) => !o.recebeu)

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative bg-gray-900 border border-gray-800 rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg max-h-[85vh] overflow-auto">
        <div className="sticky top-0 bg-gray-900 border-b border-gray-800 px-5 py-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-200">Quem recebeu esta solicitação</p>
            <p className="text-xs text-gray-500">{booking.booking_code}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {isLoading && <p className="text-sm text-gray-500">Consultando…</p>}
          {error && <p className="text-sm text-red-400">{error.message}</p>}

          {data && (
            <>
              {/* O aviso vem PRIMEIRO quando o filtro não pôde ser aplicado:
                  é a explicação de "foi para todo mundo". */}
              {data.explicacao && (
                <div className="rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-3">
                  <p className="text-[13px] text-amber-300">{data.explicacao}</p>
                </div>
              )}

              <div className="text-[13px] text-gray-400 space-y-1">
                <p>
                  <span className="text-gray-500">Veículos do serviço: </span>
                  {data.veiculos?.length
                    ? data.veiculos.map((v) => `${v.nome}${v.modal ? ` (${v.modal})` : ''}`).join(', ')
                    : '—'}
                </p>
                {data.combo && <p className="text-amber-400">Pedido combinado — exige quem opera todos os meios.</p>}
              </div>

              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-500 mb-1.5">
                  Recebeu ({receberam.length})
                </p>
                {receberam.length === 0 && <p className="text-sm text-gray-600">Ninguém.</p>}
                <ul className="space-y-1">
                  {receberam.map((o) => (
                    <li key={o.id} className="flex items-start gap-2 text-[13px]">
                      <Check size={14} className="text-emerald-500 mt-0.5 shrink-0" />
                      <span className="text-gray-300">{o.nome}</span>
                      <span className="text-gray-600 text-[12px]">· {o.motivo}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">
                  Não recebeu ({barrados.length})
                </p>
                {barrados.length === 0 && <p className="text-sm text-gray-600">Nenhum operador foi barrado.</p>}
                <ul className="space-y-1">
                  {barrados.map((o) => (
                    <li key={o.id} className="flex items-start gap-2 text-[13px]">
                      <X size={14} className="text-gray-600 mt-0.5 shrink-0" />
                      <span className="text-gray-400">{o.nome}</span>
                      <span className="text-gray-600 text-[12px]">· {o.motivo}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <p className="text-[11px] text-gray-600 pt-1 border-t border-gray-800">
                O admin recebe sempre, independente do filtro.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Reservas() {
  const [page, setPage]           = useState(1)
  const [search, setSearch]       = useState('')
  // "Cobrar" e outros atalhos da Visão geral chegam aqui com ?status=…: abre a
  // lista já filtrada, sem trocar a visão guardada neste aparelho.
  const [params] = useSearchParams()
  const statusDoLink = params.get('status')
  const pedido = statusDoLink && STATUS_LABELS[statusDoLink] ? statusDoLink : ''
  const [statusFilter, setStatus] = useState(pedido)
  const [typeFilter, setType]     = useState('')
  const [dateFrom, setDateFrom]   = useState('')
  const [dateTo, setDateTo]       = useState('')
  const [roteando, setRoteando]   = useState(null)
  const [baixando, setBaixando]   = useState(null)
  const [devolvendo, setDevolvendo] = useState(null)
  // Calendário (padrão, igual ao painel de Operações do operador) ou lista.
  // Guardado neste aparelho.
  const [visao, setVisaoState] = useState(() => { if (pedido) return 'lista'; try { return localStorage.getItem('admin_reservas_visao') || 'agenda' } catch { return 'agenda' } })
  const setVisao = (v) => { setVisaoState(v); try { localStorage.setItem('admin_reservas_visao', v) } catch { /* sem armazenamento */ } }
  // Celular: o período fica recolhido atrás de um botão (as duas datas
  // empilhadas ocupavam metade da tela). Abre sozinho se já houver data.
  const [verPeriodo, setVerPeriodo] = useState(false)

  // Uma requisição por tecla fazia respostas chegarem fora de ordem e repintar
  // a lista com o resultado de uma busca anterior. Espera a pausa.
  const [buscaAplicada, setBuscaAplicada] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  const { data, isLoading } = useQuery({
    queryKey: ['admin-bookings', page, buscaAplicada, statusFilter, typeFilter, dateFrom, dateTo],
    queryFn: () => api.getAdminBookings({
      page,
      limit: 30,
      ...(buscaAplicada ? { search: buscaAplicada } : {}),
      ...(statusFilter ? { status: statusFilter }  : {}),
      ...(typeFilter   ? { service_type: typeFilter } : {}),
      ...(dateFrom     ? { date_from: dateFrom }   : {}),
      ...(dateTo       ? { date_to: dateTo }       : {}),
    }),
    keepPreviousData: true,
  })

  const qc = useQueryClient()
  const forceComplete = useMutation({
    mutationFn: (id) => api.forceCompleteBooking(id),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['admin-bookings'] }),
    onError:    (e) => alert(e.message || 'Não foi possível concluir.'),
  })
  function concluirSemPin(b) {
    if (!confirm(`Concluir a corrida ${b.booking_code} SEM o PIN do cliente?\n\nUse só em exceção (cliente sem acesso ao código). Ficará registrado que foi conclusão forçada pelo admin.`)) return
    forceComplete.mutate(b.id)
  }

  // Aluguel cujo período já passou e ninguém encerrou: o cliente não apareceu ou a agência
  // não registrou a devolução.
  const podeEncerrarAluguel = (b) => b.service_type === 'rental' && b.status_commercial === 'paid' && !['completed', 'cancelled'].includes(b.status_operational) && Date.parse(b.aluguel?.fim) < Date.now()
  function encerrarAluguel(b) {
    const texto = b.status_operational === 'in_progress'
      ? `Encerrar o aluguel ${b.booking_code}?\n\nA agência entregou o veículo e não registrou a devolução. Confirme com ela que o veículo voltou.`
      : `Encerrar o aluguel ${b.booking_code} sem retirada?\n\nO período terminou e a entrega não foi registrada. O sinal fica com a agência. Para devolver o dinheiro ao cliente, use a devolução.`
    if (confirm(texto)) forceComplete.mutate(b.id)
  }

  const bookings = data?.data || []
  const devolucoes = useDevolucoes(bookings)
  const total    = data?.total || 0
  const counts   = data?.counts || {}
  const pages    = Math.ceil(total / 30)

  const comboShort = (id) => {
    const s = String(id || '').replace(/[^a-zA-Z0-9]/g, '')
    return s ? s.slice(-4).toUpperCase() : ''
  }
  // Agrupa os cards do mobile por pedido (order_group_id): combos aparecem
  // juntos num bloco, o resto fica avulso — antes vinham todos empilhados.
  const mobileUnits = (() => {
    const grupos = new Map()
    const ordem  = []
    for (const b of bookings) {
      if (b.combo && b.order_group_id) {
        if (!grupos.has(b.order_group_id)) { grupos.set(b.order_group_id, []); ordem.push({ type: 'combo', gid: b.order_group_id }) }
        grupos.get(b.order_group_id).push(b)
      } else {
        ordem.push({ type: 'single', b })
      }
    }
    return ordem.map((u) => u.type === 'combo' ? { ...u, items: grupos.get(u.gid) } : u)
  })()

  // Card de reserva no MESMO estilo do "Acompanhamento operacional": ícone do
  // tipo (passeio/transfer), serviço + código, uma linha de contexto (cliente ·
  // data · pax · modo) e, à direita, o status comercial, o valor e as ações.
  // Reutilizado avulso e dentro de um combo; serve mobile e desktop.
  const CardReserva = ({ b, dentroDeCombo = false }) => (
    <div className="flex items-center gap-3 px-3 sm:px-4 py-2.5 hover:bg-gray-800/30 transition-colors">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${b.service_type === 'transfer' ? 'bg-teal-900/40 text-teal-300' : b.service_type === 'rental' ? 'bg-amber-900/40 text-amber-300' : 'bg-orange-900/40 text-brand'}`}>
        {b.service_type === 'transfer' ? <Car size={16} /> : b.service_type === 'rental' ? <KeyRound size={16} /> : <MapPin size={16} />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-gray-200 truncate">
            {b.service_name || (b.service_type === 'tour' ? 'Passeio' : b.service_type === 'rental' ? 'Aluguel' : 'Transfer')}
          </p>
          <span className="text-[10px] font-mono text-gray-500 shrink-0">{b.booking_code}</span>
          {!dentroDeCombo && b.combo && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-900/40 text-amber-400">Combo {b.combo_total}</span>
          )}
          {b.modal && b.modal !== 'terrestre' && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-gray-800 text-gray-400 capitalize">{b.modal}</span>
          )}
        </div>
        <p className="text-[11px] text-gray-500 truncate">
          {b.users?.full_name || 'Cliente'} · {b.service_date ? format(parseISO(b.service_date), 'dd/MM/yyyy') : '—'}{b.service_time ? ` ${b.service_time.slice(0, 5)}` : ''} · {b.service_type === 'rental' ? periodoDoAluguel(b) : `${b.people_count || 1}p · ${b.booking_mode === 'private' ? 'Privativo' : 'Compartilhado'}`}
        </p>
        <div className="flex items-center gap-2 mt-1 flex-wrap">
          {b.payment_method && <FormaPagamento metodo={b.payment_method} confirmado={b.payment_confirmed} />}
          {b.category_name && <span className="text-[11px] text-gray-400 truncate">{b.category_name}</span>}
        </div>
      </div>
      <div className="shrink-0 flex flex-col items-end gap-1">
        <Badge value={b.status_commercial} />
        <p className="text-sm font-semibold text-gray-200">{fmt(b.total_amount)}</p>
        {podeDarBaixa(b) && <BotaoBaixa onClick={() => setBaixando(b)} />}
        <DevolucaoDaReserva b={b} resumo={devolucoes?.[b.id]} onClick={() => setDevolvendo(b)} />
        <div className="flex items-center gap-0.5">
          {/* Antes era só o ícone (sem nome, sem hover no celular). */}
          {b.service_type !== 'rental' && <button onClick={() => setRoteando(b)} title="Quem recebeu esta solicitação, e por quê"
            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] text-gray-500 hover:text-brand hover:bg-gray-700/40 transition-colors">
            <Radio size={13} /> Roteamento
          </button>}
          {podeEncerrarAluguel(b) && (
            <button onClick={() => encerrarAluguel(b)} disabled={forceComplete.isPending} className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-emerald-400 hover:bg-gray-700/40 disabled:opacity-50">
              <CheckCircle2 size={13} /> Encerrar
            </button>
          )}
          {b.service_type !== 'rental' && b.status_operational === 'in_progress' && (
            <button onClick={() => concluirSemPin(b)} disabled={forceComplete.isPending} title="Concluir sem o PIN (exceção — cliente sem acesso ao código)" className="p-1 text-gray-600 hover:text-emerald-500 transition-colors disabled:opacity-50">
              <CheckCircle2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  )

  const alternador = (
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm text-gray-400">{visao === 'agenda' ? 'Calendário com a situação de cada dia, como no painel de Operações.' : 'Todas as reservas, com filtros por status e período.'}</p>
      <div role="group" aria-label="Forma de ver as reservas" className="flex shrink-0 rounded-full border border-gray-700 bg-gray-900 p-1">
        {[['agenda', 'Calendário'], ['lista', 'Lista']].map(([id, rotulo]) => (
          <button key={id} type="button" aria-pressed={visao === id} onClick={() => setVisao(id)}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${visao === id ? 'bg-gray-100 text-gray-900' : 'text-gray-400 hover:text-gray-200'}`}>
            {rotulo}
          </button>
        ))}
      </div>
    </div>
  )

  if (visao === 'agenda') return (
    <div className="space-y-4">
      {alternador}
      <AgendaReservas onRoteamento={setRoteando} onBaixa={setBaixando} onDevolucao={setDevolvendo}
        onVerAguardandoAceite={() => { setStatus('awaiting_acceptance'); setPage(1); setVisao('lista') }} />
      <PainelRoteamento booking={roteando} onClose={() => setRoteando(null)} />
      <BaixaManual booking={baixando} onClose={() => setBaixando(null)} />
      <Devolucao reserva={devolvendo} onClose={() => setDevolvendo(null)} />
    </div>
  )

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">
      {alternador}
      {/* Filtros */}
      <Card className="p-4">
        {/* Abas por status. Os três primeiros aparecem sempre — são a operação
            do dia: o que espera aceite, o que espera pagamento e o que já
            entrou. Os demais só quando existem, para a barra não encher de
            abas zeradas. */}
        <div className="flex gap-1 mb-3 bg-gray-900/60 p-1 rounded-xl overflow-x-auto scrollbar-hide">
          {ABAS_STATUS
            .filter(({ id, sempre }) => sempre || id === '' || (counts[id] || 0) > 0 || statusFilter === id)
            .map(({ id, label }) => {
              const n = id === '' ? counts.todos : counts[id]
              const ativa = statusFilter === id
              return (
                <button
                  key={id || 'todos'}
                  onClick={() => { setStatus(id); setPage(1) }}
                  className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                    ativa ? 'bg-gray-700 text-gray-100' : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  {label}
                  <span className={`text-[11px] tabular-nums px-1.5 py-px rounded ${
                    ativa ? 'bg-gray-900 text-gray-300' : 'bg-gray-800 text-gray-600'
                  }`}>
                    {n ?? '—'}
                  </span>
                </button>
              )
            })}
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
          {/* Busca + tipo na MESMA linha (no celular, antes, eram duas linhas
              e o seletor cortava o texto: "Todos os tipo"). */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 lg:flex lg:flex-1 lg:min-w-52 lg:gap-3">
            <div className="relative min-w-0 lg:flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                placeholder="Buscar código…"
                aria-label="Buscar por código"
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-100 placeholder-gray-600 focus:outline-none focus:border-brand"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => { setType(e.target.value); setPage(1) }}
              aria-label="Tipo de serviço"
              className="h-10 pl-3 pr-8 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 focus:outline-none focus:border-brand"
            >
              <option value="">Todos os tipos</option>
              <option value="tour">Passeios</option>
              <option value="transfer">Transfers</option>
              <option value="rental">Aluguel</option>
            </select>
          </div>

          {/* Celular: "Período" abre e fecha (mostra o intervalo escolhido).
              No PC as datas ficam sempre à vista, na mesma linha. */}
          <div className="flex items-center justify-between gap-3 lg:hidden">
            <button
              type="button"
              onClick={() => setVerPeriodo((v) => !v)}
              aria-expanded={verPeriodo || !!(dateFrom || dateTo)}
              aria-controls="periodo-reservas"
              className="inline-flex items-center gap-2 h-10 px-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300"
            >
              <CalendarDays size={15} className="text-gray-500" />
              {dateFrom || dateTo
                ? `${dateFrom ? format(parseISO(dateFrom), 'dd/MM') : '…'} – ${dateTo ? format(parseISO(dateTo), 'dd/MM') : '…'}`
                : 'Período: qualquer data'}
              <ChevronRight size={14} className={`text-gray-500 transition-transform ${verPeriodo || dateFrom || dateTo ? 'rotate-90' : ''}`} />
            </button>
            <span className="text-sm text-gray-500">{total} reservas</span>
          </div>

          {/* Período — no celular as duas datas EMPILHAM (uma por linha, com
              rótulo De/Até): o iOS Safari não encolhe <input type=date> lado a
              lado nem com min-w-0. No PC (lg) ficam em linha, com "até". */}
          <div id="periodo-reservas" className={`${verPeriodo || dateFrom || dateTo ? 'grid' : 'hidden'} w-full grid-cols-1 gap-2 lg:flex lg:w-auto lg:items-center lg:gap-2`}>
            <CalendarDays size={15} className="hidden lg:block text-gray-500 flex-shrink-0" />
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-400 w-7 shrink-0 lg:hidden">De</span>
              <input
                type="date" value={dateFrom}
                onChange={(e) => { setDateFrom(e.target.value); setPage(1) }}
                aria-label="Data inicial"
                className="flex-1 min-w-0 lg:w-40 lg:flex-none h-10 px-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 focus:outline-none focus:border-brand"
              />
            </div>
            <span className="hidden lg:inline text-gray-500 text-sm">até</span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-400 w-7 shrink-0 lg:hidden">Até</span>
              <input
                type="date" value={dateTo}
                onChange={(e) => { setDateTo(e.target.value); setPage(1) }}
                aria-label="Data final"
                className="flex-1 min-w-0 lg:w-40 lg:flex-none h-10 px-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 focus:outline-none focus:border-brand"
              />
            </div>
            {(dateFrom || dateTo) && (
              <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); setPage(1) }}
                className="justify-self-start text-xs text-gray-500 hover:text-gray-300 underline lg:ml-1">
                limpar datas
              </button>
            )}
          </div>

          <span className="hidden lg:inline text-sm text-gray-500 lg:ml-auto lg:self-center">{total} reservas</span>
        </div>
      </Card>

      {/* Lista — mesma organização do "Acompanhamento operacional": cards com
          ícone do tipo, serviço, contexto e, à direita, status/valor/ações.
          Mobile e desktop usam o MESMO card; combos ficam agrupados. */}
      <Card>
        <div className="divide-y divide-gray-700">
          {mobileUnits.map((u) => u.type === 'combo' ? (
            <div key={`g-${u.gid}`}>
              <div className="bg-amber-900/20 px-4 py-2 flex items-center gap-1.5 border-l-2 border-amber-500/50">
                <Package size={13} className="text-amber-400" />
                <span className="text-[11px] font-bold text-amber-400">
                  Combo #{comboShort(u.gid)} · {u.items[0]?.combo_total || u.items.length} serviços
                </span>
              </div>
              <div className="divide-y divide-gray-700/60 border-l-2 border-amber-500/30">
                {u.items.map((b) => <CardReserva key={b.id} b={b} dentroDeCombo />)}
              </div>
            </div>
          ) : (
            <CardReserva key={u.b.id} b={u.b} />
          ))}
          {bookings.length === 0 && (
            <p className="px-5 py-12 text-center text-gray-600 text-sm">Nenhuma reserva encontrada.</p>
          )}
        </div>

        {pages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-gray-700">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="flex items-center gap-1 text-sm text-gray-400 hover:text-gray-200 disabled:opacity-30"
            >
              <ChevronLeft size={15} /> Anterior
            </button>
            <span className="text-sm text-gray-500">Pág. {page} / {pages}</span>
            <button
              onClick={() => setPage((p) => Math.min(pages, p + 1))}
              disabled={page === pages}
              className="flex items-center gap-1 text-sm text-gray-400 hover:text-gray-200 disabled:opacity-30"
            >
              Próxima <ChevronRight size={15} />
            </button>
          </div>
        )}
      </Card>
      <PainelRoteamento booking={roteando} onClose={() => setRoteando(null)} />
      <BaixaManual booking={baixando} onClose={() => setBaixando(null)} />
      <Devolucao reserva={devolvendo} onClose={() => setDevolvendo(null)} />
    </div>
  )
}
