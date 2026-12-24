import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell,
} from 'recharts'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  CalendarCheck, Clock, XCircle, TrendingUp, DollarSign,
  Plus, User, Phone, Mail, Calendar, Users, Banknote, Check,
  Filter, Car, MapPin, Briefcase, Trophy, ArrowDown, Hourglass,
  Wallet, ChevronRight, KeyRound, CalendarDays, Search, SlidersHorizontal, CheckCircle2,
  BookOpen, UsersRound, LineChart, Inbox, CalendarClock, UserRoundSearch, QrCode, BadgeDollarSign,
  Truck, UserPlus, Sunrise, Sun, Moon, Percent, Ticket, CarFront, Route, Siren, ClipboardList, Eye, EyeOff, Building2,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import UserIdentity from '../components/UserIdentity'
import PedidosCancelamento, { usePedidosCancelamento } from '../components/PedidosCancelamento'
import Modal from '../components/ui/Modal'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'

const fmt = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const fmtDateShort = (iso) => {
  if (!iso) return '—'
  try { return format(parseISO(iso), 'd MMM', { locale: ptBR }) } catch { return iso }
}

// Andamento operacional (status_operational) — rótulos e cores
const OP_STATUS = {
  new:               { label: 'Nova',                   dot: 'bg-gray-400',   text: 'text-gray-300',   chip: 'bg-gray-700/60' },
  awaiting_dispatch: { label: 'Aguardando operador', dot: 'bg-amber-400',  text: 'text-amber-300',  chip: 'bg-amber-900/40' },
  confirmed:         { label: 'Confirmada',             dot: 'bg-blue-400',   text: 'text-blue-300',   chip: 'bg-blue-900/40' },
  assigned:          { label: 'Atribuída',              dot: 'bg-indigo-400', text: 'text-indigo-300', chip: 'bg-indigo-900/40' },
  // DERIVADO, não existe no enum do banco: o despacho não muda
  // `status_operational`, ele cria a OS (operational_assignments). O painel do
  // operador já decidia assim; o admin não, e por isso uma reserva despachada
  // continuava aparecendo como "Atribuída".
  dispatched:        { label: 'Despachada',             dot: 'bg-teal-400',   text: 'text-teal-300',   chip: 'bg-teal-900/40' },
  en_route:          { label: 'A caminho',              dot: 'bg-cyan-400',   text: 'text-cyan-300',   chip: 'bg-cyan-900/40' },
  in_progress:       { label: 'Em andamento',           dot: 'bg-purple-400', text: 'text-purple-300', chip: 'bg-purple-900/40' },
  completed:         { label: 'Concluída',              dot: 'bg-green-400',  text: 'text-green-300',  chip: 'bg-green-900/40' },
  occurrence:        { label: 'Ocorrência',             dot: 'bg-red-400',    text: 'text-red-300',    chip: 'bg-red-900/40' },
}
const OP_ORDER = ['new','awaiting_dispatch','confirmed','assigned','dispatched','en_route','in_progress','completed','occurrence']

// Andamento REAL de uma reserva, para o painel.
//
// O despacho é o único passo que não vira `status_operational`: ele grava a OS
// (motorista, veículo) e o status fica onde estava. Quem só lê a coluna vê uma
// reserva despachada como "Atribuída" — foi exatamente o que aconteceu.
//
// A ordem importa: os estados que vêm DEPOIS do despacho mandam. Uma corrida em
// andamento não pode voltar a "Despachada" só porque a OS existe.
const temOS = (b) => (b.operational_assignments || []).length > 0
export function andamentoDe(b) {
  const s = b?.status_operational || 'new'
  if (['en_route', 'in_progress', 'completed', 'occurrence', 'cancelled'].includes(s)) return s
  return temOS(b) ? 'dispatched' : s
}

const PAYMENT_METHODS = [
  { id: 'cash',     label: 'Dinheiro' },
  { id: 'pix',      label: 'Pix'      },
  { id: 'credit',   label: 'Cartão de crédito' },
  { id: 'debit',    label: 'Cartão de débito' },
  { id: 'transfer', label: 'Transferência' },
]

const BOOKING_EMPTY = {
  customer_name: '', customer_phone: '', customer_email: '',
  service_type: 'tour', service_id: '', service_name: '',
  booking_mode: 'private',
  service_date: '', service_time: '',
  people_count: '2', total_amount: '',
  payment_method: 'cash', payment_status: 'paid',
  notes: '',
}

// Indicador do topo: ícone colorido, número grande e uma frase do que fazer.
// Com `to`, o cartão inteiro leva à lista correspondente.
const TONS = {
  brand:   { icone: 'bg-brand/15 text-brand',          valor: 'text-gray-50', borda: 'hover:border-brand/50' },
  violet:  { icone: 'bg-violet-500/15 text-violet-300', valor: 'text-gray-50', borda: 'hover:border-violet-400/50' },
  amber:   { icone: 'bg-amber-500/15 text-amber-300',   valor: 'text-gray-50', borda: 'hover:border-amber-400/50' },
  emerald: { icone: 'bg-emerald-500/15 text-emerald-300', valor: 'text-emerald-300', borda: 'hover:border-emerald-400/50' },
  red:     { icone: 'bg-red-500/15 text-red-300',       valor: 'text-red-300', borda: 'hover:border-red-400/50' },
}
function KpiCard({ icon: Icon, label, curto, value, sub, tone = 'brand', to, color }) {
  const T = TONS[tone] || TONS.brand
  const corpo = (
    <div className="flex items-center gap-3 min-w-0">
      <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${T.icone}`}><Icon size={17} /></div>
      <div className="min-w-0 flex-1">
        <p className={`text-[18px] sm:text-[22px] font-extrabold leading-tight tabular-nums ${color || T.valor} truncate`}>{value}</p>
        <p className="text-[11px] sm:text-[12px] font-semibold text-gray-400 leading-tight truncate"><span className="sm:hidden">{curto || label}</span><span className="hidden sm:inline">{label}</span></p>
        {sub && <p className="hidden sm:block text-[11px] text-gray-500 truncate">{sub}</p>}
      </div>
      {to && <ChevronRight size={15} className="hidden sm:block shrink-0 text-gray-600 group-hover:text-gray-300 transition-colors" />}
    </div>
  )
  const cls = `group block rounded-xl border border-gray-700/80 bg-gray-800/70 px-3 py-2.5 sm:px-4 sm:py-3 transition-colors ${to ? T.borda : ''}`
  return to ? <Link to={to} className={cls}>{corpo}</Link> : <div className={cls}>{corpo}</div>
}

// Semana da operação (hoje + 6 dias): uma consulta só, usada pelo resumo do
// topo, pela agenda da semana e pelo "O que precisa de você agora".
const isoDia = (d) => format(d, 'yyyy-MM-dd')
function useSemana() {
  const hoje = new Date()
  const dias = Array.from({ length: 7 }, (_, n) => { const d = new Date(hoje); d.setDate(d.getDate() + n); return d })
  const q = useQuery({
    queryKey: ['admin-proximos-7', isoDia(dias[0])],
    queryFn: () => api.getOperational({ date: 'all', from: isoDia(dias[0]), to: isoDia(dias[6]) }),
    refetchInterval: 60_000,
  })
  const ativas = Object.values(q.data?.columns || {}).flat()
    .filter((b) => b && b.status_commercial !== 'cancelled' && b.status_operational !== 'cancelled')
  return { dias, ativas, isLoading: q.isLoading }
}
const ehPaga = (b) => b.status_commercial === 'paid'
const naoIniciada = (b) => !['en_route', 'in_progress', 'completed'].includes(b.status_operational)
const hhmm = (b) => String(b.service_time || '').slice(0, 5)

const DIA_SEM = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
function AgendaSemana({ dias, ativas, isLoading }) {
  const porDia = dias.map((d) => {
    const l = ativas.filter((b) => b.service_date === isoDia(d))
    return { d, total: l.length, passeios: l.filter((b) => b.service_type !== 'transfer').length, transfers: l.filter((b) => b.service_type === 'transfer').length,
      valor: l.reduce((t, b) => t + Number(b.total_amount || 0), 0), semOs: l.filter((b) => !temOS(b) && ehPaga(b) && naoIniciada(b)).length }
  })
  const totalSemana = porDia.reduce((t, x) => t + x.total, 0)
  const valorSemana = porDia.reduce((t, x) => t + x.valor, 0)
  return (
    <section className="rounded-xl border border-gray-700/80 bg-gray-800/50 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-3 mb-2.5">
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold text-gray-100 flex items-center gap-2"><CalendarClock size={15} className="text-brand" /> Agenda da semana</h2>
          <p className="text-[11px] text-gray-500 truncate">{isLoading ? 'Carregando…' : `${totalSemana} ${totalSemana === 1 ? 'saída' : 'saídas'} · ${fmt(valorSemana).replace(',00', '')} em reservas`}</p>
        </div>
        <Link to="/reservas" className="shrink-0 text-[12px] font-semibold text-brand inline-flex items-center gap-1">Abrir calendário <ChevronRight size={14} /></Link>
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {porDia.map(({ d, total, passeios, transfers, valor, semOs }, n) => (
          <Link key={isoDia(d)} to="/reservas" title={`${passeios} passeio(s) · ${transfers} transfer(s)${semOs ? ` · ${semOs} paga(s) sem despacho` : ''}`}
            className={`relative flex flex-col items-center rounded-lg px-0.5 pt-1.5 pb-1.5 border transition-colors ${n === 0 ? 'border-brand/60 bg-brand/10' : 'border-gray-700/70 bg-gray-900/50 hover:border-gray-500'}`}>
            <span className={`text-[9px] sm:text-[10px] font-bold uppercase ${n === 0 ? 'text-brand' : 'text-gray-500'}`}>{n === 0 ? 'Hoje' : DIA_SEM[d.getDay()]}</span>
            <span className="text-[14px] sm:text-[15px] font-extrabold text-gray-100 leading-tight">{d.getDate()}</span>
            {total ? (
              <span className="mt-1 flex flex-col items-center gap-0.5 text-[11px] font-bold tabular-nums leading-none">
                {passeios > 0 && <span className="inline-flex items-center gap-0.5 text-orange-300"><MapPin size={10} />{passeios}</span>}
                {transfers > 0 && <span className="inline-flex items-center gap-0.5 text-teal-300"><CarFront size={10} />{transfers}</span>}
              </span>
            ) : <span className="mt-1 text-[10px] text-gray-600 leading-none">{isLoading ? '…' : 'livre'}</span>}
            <span className="hidden sm:block mt-1 text-[10px] text-gray-500 truncate max-w-full">{total ? fmt(valor).replace(',00', '') : ''}</span>
            {semOs > 0 && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-amber-400" />}
          </Link>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3 text-[10.5px] text-gray-500">
        <span className="inline-flex items-center gap-1"><MapPin size={10} className="text-orange-300" /> Passeios</span>
        <span className="inline-flex items-center gap-1"><CarFront size={10} className="text-teal-300" /> Transfers</span>
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Paga sem despacho</span>
      </div>
    </section>
  )
}

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-gray-900 border border-gray-700 rounded-xl shadow-xl px-4 py-3 text-sm">
      <p className="font-medium text-gray-300 mb-1">{label}</p>
      <p className="text-brand font-bold">{fmt(payload[0]?.value)}</p>
    </div>
  )
}

function NovaReservaModal({ open, onClose, onSuccess }) {
  const [form, setForm] = useState(BOOKING_EMPTY)
  const [step, setStep] = useState(1) // 1=cliente, 2=serviço, 3=pagamento
  const [success, setSuccess] = useState(null)

  const { data: tours = [] } = useQuery({
    queryKey: ['catalog-tours'],
    queryFn:  () => api.getTours(),
    enabled:  open,
  })

  const mut = useMutation({
    mutationFn: (body) => api.createManualBooking(body),
    onSuccess: (data) => { setSuccess(data); onSuccess?.() },
  })

  function handleClose() {
    setForm(BOOKING_EMPTY)
    setStep(1)
    setSuccess(null)
    onClose()
  }

  function setF(k, v) { setForm((f) => ({ ...f, [k]: v })) }

  function handleSubmit(e) {
    e.preventDefault()
    if (!form.service_date || !form.total_amount) return
    mut.mutate({ ...form, people_count: Number(form.people_count), total_amount: Number(form.total_amount) })
  }

  return (
    <Modal open={open} onClose={handleClose} title="Nova Reserva Manual" size="md">
      {success ? (
        <div className="flex flex-col items-center py-6 gap-4">
          <div className="w-16 h-16 rounded-full bg-green-900/40 flex items-center justify-center">
            <Check size={28} className="text-green-400" />
          </div>
          <div className="text-center">
            <p className="text-lg font-bold text-gray-100">Reserva criada!</p>
            <p className="text-sm text-gray-400 mt-1">Código: <span className="font-mono text-brand">{success.booking_code}</span></p>
          </div>
          <Button onClick={handleClose} className="w-full">Fechar</Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Abas de passo */}
          <div className="flex gap-1 bg-gray-900 rounded-xl p-1">
            {['Cliente', 'Serviço', 'Pagamento'].map((label, i) => (
              <button
                key={label} type="button"
                onClick={() => setStep(i + 1)}
                className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors ${step === i + 1 ? 'bg-gray-700 text-gray-100' : 'text-gray-500 hover:text-gray-300'}`}
              >
                {i + 1}. {label}
              </button>
            ))}
          </div>

          {/* Passo 1 — Cliente */}
          {step === 1 && (
            <div className="space-y-3">
              <Input
                label="Nome do cliente"
                value={form.customer_name}
                onChange={(e) => setF('customer_name', e.target.value)}
                placeholder="João Silva"
              />
              <Input
                label="Telefone / WhatsApp"
                value={form.customer_phone}
                onChange={(e) => setF('customer_phone', e.target.value)}
                placeholder="+55 88 99999-9999"
              />
              <Input
                label="E-mail (opcional)"
                type="email"
                value={form.customer_email}
                onChange={(e) => setF('customer_email', e.target.value)}
                placeholder="joao@email.com"
              />
              <Button type="button" className="w-full" onClick={() => setStep(2)}>
                Próximo →
              </Button>
            </div>
          )}

          {/* Passo 2 — Serviço */}
          {step === 2 && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">Tipo de serviço</label>
                <div className="grid grid-cols-2 gap-2">
                  {['tour', 'transfer'].map((t) => (
                    <button
                      key={t} type="button"
                      onClick={() => setF('service_type', t)}
                      className={`py-2.5 rounded-xl text-sm font-semibold transition-colors ${form.service_type === t ? 'bg-brand text-white' : 'bg-gray-700 text-gray-400 hover:text-gray-200'}`}
                    >
                      {t === 'tour' ? 'Passeio' : 'Transfer'}
                    </button>
                  ))}
                </div>
              </div>

              {form.service_type === 'tour' && tours.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1.5">Passeio</label>
                  <select
                    value={form.service_id}
                    onChange={(e) => {
                      const t = tours.find((x) => x.id === e.target.value)
                      setForm((f) => ({ ...f, service_id: e.target.value, service_name: t?.name || '' }))
                    }}
                    className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-brand/60"
                  >
                    <option value="">Selecione…</option>
                    {tours.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
              )}

              {form.service_type === 'transfer' && (
                <Input
                  label="Descrição do transfer"
                  value={form.service_name}
                  onChange={(e) => setF('service_name', e.target.value)}
                  placeholder="Ex: Aeroporto → Hotel"
                />
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1.5">Modalidade</label>
                  <select
                    value={form.booking_mode}
                    onChange={(e) => setF('booking_mode', e.target.value)}
                    className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-brand/60"
                  >
                    <option value="private">Privativo</option>
                    <option value="shared">Compartilhado</option>
                  </select>
                </div>
                <Input
                  label="Nº de pessoas"
                  type="number" min="1"
                  value={form.people_count}
                  onChange={(e) => setF('people_count', e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Data"
                  type="date"
                  value={form.service_date}
                  onChange={(e) => setF('service_date', e.target.value)}
                  required
                />
                <Input
                  label="Horário (opcional)"
                  type="time"
                  value={form.service_time}
                  onChange={(e) => setF('service_time', e.target.value)}
                />
              </div>

              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => setStep(1)} className="flex-1">← Voltar</Button>
                <Button type="button" className="flex-1" onClick={() => setStep(3)} disabled={!form.service_date}>Próximo →</Button>
              </div>
            </div>
          )}

          {/* Passo 3 — Pagamento */}
          {step === 3 && (
            <div className="space-y-3">
              <Input
                label="Valor total (R$)"
                type="number" min="0" step="0.01"
                value={form.total_amount}
                onChange={(e) => setF('total_amount', e.target.value)}
                placeholder="450.00"
                required
              />

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">Forma de pagamento</label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m.id} type="button"
                      onClick={() => setF('payment_method', m.id)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-colors text-left ${form.payment_method === m.id ? 'bg-brand text-white' : 'bg-gray-700 text-gray-400 hover:text-gray-200'}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">Status do pagamento</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setF('payment_status', 'paid')}
                    className={`py-2.5 rounded-xl text-sm font-semibold transition-colors ${form.payment_status === 'paid' ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-400'}`}
                  >
                    Pago ✓
                  </button>
                  <button
                    type="button"
                    onClick={() => setF('payment_status', 'pending')}
                    className={`py-2.5 rounded-xl text-sm font-semibold transition-colors ${form.payment_status === 'pending' ? 'bg-amber-600 text-white' : 'bg-gray-700 text-gray-400'}`}
                  >
                    A receber
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">Observações (opcional)</label>
                <textarea
                  value={form.notes}
                  onChange={(e) => setF('notes', e.target.value)}
                  rows={2}
                  placeholder="Informações adicionais…"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-brand/60 resize-none"
                />
              </div>

              {mut.isError && (
                <p className="text-sm text-red-400 text-center">{mut.error?.message || 'Erro ao criar reserva'}</p>
              )}
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => setStep(2)} className="flex-1">← Voltar</Button>
                <Button type="submit" className="flex-1" disabled={mut.isPending || !form.total_amount || !form.service_date}>
                  {mut.isPending ? 'Salvando…' : 'Criar reserva'}
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
    </Modal>
  )
}

// ── Acompanhamento operacional (filtro por operador / passeio / transfer) ──
// dd/mm — o painel é operacional, o ano polui e raramente muda o entendimento.
const dataBR = (iso) => {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}`
}

function AcompanhamentoOperacional() {
  const [search, setSearch] = useState('')
  const [operatorId,  setOperatorId]  = useState('')
  const [serviceType, setServiceType] = useState('')   // '' | 'tour' | 'transfer'
  const [tourId,      setTourId]      = useState('')
  const [status,      setStatus]      = useState('')    // '' = todos
  // Período em vez de um dia só: quem acompanha a operação pergunta "como foi a
  // semana" e "o que vem pela frente", não só "o que tem no dia 01".
  const [desde,       setDesde]       = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [ate,         setAte]         = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [periodo,     setPeriodo]     = useState('hoje')  // atalho ativo

  const { data: operatorsData } = useQuery({
    queryKey: ['admin-operators'],
    queryFn:  () => api.getUsers({ user_type: 'operator', limit: 200 }),
  })
  const operators = (operatorsData?.data || []).filter((u) => u.user_type === 'operator')

  const { data: tours = [] } = useQuery({
    queryKey: ['catalog-tours'],
    queryFn:  () => api.getTours(),
  })
  const tourList = Array.isArray(tours) ? tours : (tours?.data || [])
  const tourName = (id) => tourList.find((t) => t.id === id)?.name

  const params = { date: 'all' }
  if (desde)       params.from          = desde
  if (ate)         params.to            = ate
  if (operatorId)  params.operator_id   = operatorId
  if (serviceType) params.service_type  = serviceType

  const { data: op, isLoading, isFetching, isError } = useQuery({
    queryKey: ['admin-operational', params],
    queryFn:  () => api.getOperational(params),
    refetchInterval: 30_000,
  })

  // Base respeitando todos os filtros menos o status (para contar por status)
  let base = Object.values(op?.columns || {}).flat()
  if (tourId) base = base.filter((b) => b.service_id === tourId)

  const counts = OP_ORDER.reduce((acc, s) => {
    acc[s] = base.filter((b) => andamentoDe(b) === s).length
    return acc
  }, {})

  let list = status ? base.filter((b) => andamentoDe(b) === status) : base
  const query = search.trim().toLocaleLowerCase('pt-BR')
  if (query) list = list.filter(b => `${b.booking_code || ''} ${b.users?.full_name || ''}`.toLocaleLowerCase('pt-BR').includes(query))
  // Da solicitação mais NOVA para a mais antiga, de cima para baixo.
  //
  // Ordena por `created_at` — quando o pedido entrou —, não pela data do
  // serviço: um passeio marcado para daqui a um mês pode ter sido solicitado
  // agora, e é ele que o admin precisa ver primeiro. Sem `created_at` (dado
  // antigo), cai na data do serviço, também da mais recente para a mais velha,
  // para a linha não sumir no fim da lista.
  const quando = (b) => b.created_at || `${b.service_date || ''}T${b.service_time || '00:00'}`
  list = [...list].sort((a, b) => String(quando(b)).localeCompare(String(quando(a))))

  const serviceLabel = (b) => {
    if (b.service_type === 'transfer') {
      return [b.origin_text || b.pickup_place_name, b.destination_text || b.destination_place_name]
        .filter(Boolean).join(' → ') || 'Transfer'
    }
    return tourName(b.service_id) || 'Passeio'
  }

  // Atalhos com o dia de HOJE como âncora. Sem eles, ver a semana exige digitar
  // duas datas — trabalho demais para a pergunta mais frequente do painel.
  const iso = (d) => format(d, 'yyyy-MM-dd')
  const maisDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d) }
  const PERIODOS = [
    { id: 'all',      label: 'Tudo',        range: () => ['', ''] },
    { id: 'hoje',     label: 'Hoje',        range: () => [iso(new Date()), iso(new Date())] },
    { id: 'amanha',   label: 'Amanhã',      range: () => [maisDias(1), maisDias(1)] },
    { id: 'prox7',    label: 'Próx. 7 dias', range: () => [iso(new Date()), maisDias(7)] },
    { id: 'ult7',     label: 'Últimos 7',   range: () => [maisDias(-7), iso(new Date())] },
    { id: 'ult30',    label: 'Últimos 30',  range: () => [maisDias(-30), iso(new Date())] },
  ]
  function aplicarPeriodo(p) {
    const [d, a] = p.range()
    setDesde(d); setAte(a); setPeriodo(p.id)
  }

  const selectCls = 'bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 outline-none focus:border-brand/60'

  return (
    <Card>
      <CardHeader className="!px-3 !py-2.5 sm:!px-4 sm:!py-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-gray-100 flex items-center gap-2">
            <ClipboardList size={15} className="text-brand" /> Reservas por período
          </h2>
          {isFetching && <span className="text-[11px] text-gray-600">atualizando…</span>}
        </div>
      </CardHeader>
      <CardBody className="!px-3 !py-3 sm:!px-4">
        <div className="space-y-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input aria-label="Buscar reserva ou cliente" placeholder="Buscar reserva ou cliente" value={search} onChange={e => setSearch(e.target.value)} className={`${selectCls} w-full pl-9 h-10`} />
              </div>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-0.5" role="group" aria-label="Período">
              {PERIODOS.map((p) => (
                <button key={p.id} type="button" aria-pressed={periodo === p.id} onClick={() => aplicarPeriodo(p)}
                  className={`shrink-0 h-7 sm:h-8 px-3 rounded-full text-[12px] sm:text-[13px] font-semibold border transition-colors ${periodo === p.id ? 'border-brand bg-brand text-white' : 'border-gray-700 bg-gray-900 text-gray-400 hover:text-gray-200'}`}>
                  {p.label}
                </button>
              ))}
              {!periodo && <span className="shrink-0 h-8 px-3.5 rounded-full text-[13px] font-semibold border border-brand/60 text-brand inline-flex items-center">Personalizado</span>}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-0.5" role="group" aria-label="Status operacional">
              <button type="button" aria-pressed={!status} onClick={() => setStatus('')}
                className={`shrink-0 h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors ${!status ? 'bg-gray-100 text-gray-900' : 'bg-gray-900 text-gray-400 hover:text-gray-200'}`}>
                Todos <span className="tabular-nums opacity-70">{base.length}</span>
              </button>
              {OP_ORDER.filter((st) => counts[st] > 0 || status === st).map((st) => (
                <button key={st} type="button" aria-pressed={status === st} onClick={() => setStatus(status === st ? '' : st)}
                  className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors ${status === st ? `${OP_STATUS[st].chip} ${OP_STATUS[st].text} ring-1 ring-current` : 'bg-gray-900 text-gray-400 hover:text-gray-200'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${OP_STATUS[st].dot}`} />{OP_STATUS[st].label} <span className="tabular-nums opacity-70">{counts[st]}</span>
                </button>
              ))}
            </div>
          </div>
          <details className="rounded-xl border border-gray-700/80 bg-gray-900/40 px-3 py-2.5">
            <summary className="cursor-pointer text-[13px] font-semibold text-gray-300 inline-flex items-center gap-2"><SlidersHorizontal size={14} className="text-gray-500" /> Mais filtros{operatorId || serviceType || tourId ? <span className="text-brand"> · filtros ativos</span> : ''}</summary>
            <div className="mt-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <select value={operatorId} onChange={(e) => setOperatorId(e.target.value)} className={selectCls}>
              <option value="">Todos os operadores</option>
              {operators.map((o) => <option key={o.id} value={o.id}>{o.full_name}</option>)}
            </select>
            <select
              value={serviceType}
              onChange={(e) => { setServiceType(e.target.value); if (e.target.value === 'transfer') setTourId('') }}
              className={selectCls}
            >
              <option value="">Passeios e transfers</option>
              <option value="tour">Só passeios</option>
              <option value="transfer">Só transfers</option>
            </select>
            <select
              value={tourId}
              onChange={(e) => setTourId(e.target.value)}
              disabled={serviceType === 'transfer'}
              className={`${selectCls} col-span-2 lg:col-span-1 ${serviceType === 'transfer' ? 'opacity-40' : ''}`}
            >
              <option value="">Todos os passeios</option>
              {tourList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <div className="col-span-2 lg:col-span-1 flex items-center gap-1.5 min-w-0">
              <input
                type="date"
                value={desde}
                max={ate || undefined}
                onChange={(e) => { setDesde(e.target.value); setPeriodo('') }}
                className={`${selectCls} w-full min-w-0`}
                title="A partir de (vazio = sem limite)"
              />
              <span className="text-gray-600 text-xs shrink-0">até</span>
              <input
                type="date"
                value={ate}
                min={desde || undefined}
                onChange={(e) => { setAte(e.target.value); setPeriodo('') }}
                className={`${selectCls} w-full min-w-0`}
                title="Até (vazio = sem limite)"
              />
            </div>
          </div>

            </div>
          </details>

          {/* Lista */}
          {isError ? <p role="alert" className="py-6 text-sm text-red-300">Não foi possível carregar as reservas. Tente novamente em instantes.</p> : isLoading ? (
            <div className="py-10 text-center text-gray-600 text-sm">Carregando…</div>
          ) : list.length === 0 ? (
            <div className="py-6 sm:py-8 text-center">
              <span className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-2xl bg-gray-900 text-gray-600"><Inbox size={22} /></span>
              <p className="text-sm font-semibold text-gray-300">Nenhuma reserva {periodo === 'hoje' ? 'para hoje' : 'neste período'}</p>
              <p className="text-xs text-gray-500 mt-1">Veja o que vem pela frente ou amplie o período.</p>
              {periodo !== 'prox7' && <button type="button" onClick={() => aplicarPeriodo(PERIODOS.find((p) => p.id === 'prox7'))}
                className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-brand/15 text-brand text-[13px] font-semibold hover:bg-brand/25">Ver próximos 7 dias <ChevronRight size={14} /></button>}
            </div>
          ) : (
            <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-gray-400 border-b border-gray-700"><tr>
                  {['Reserva / Cliente', 'Serviço', 'Data / Hora', 'Responsável', 'Status'].map(label => <th key={label} className="px-2 py-3 font-medium">{label}</th>)}
                </tr></thead>
                <tbody>{list.slice(0, 20).map(b => {
                  const st = OP_STATUS[andamentoDe(b)] || OP_STATUS.new
                  return <tr key={b.id} className="border-b border-gray-700/60">
                    <td className="px-2 py-3"><p className="font-medium text-gray-200">{b.booking_code}</p><p className="text-xs text-gray-400">{b.users?.full_name || 'Cliente'}</p></td>
                    <td className="px-2 py-3 text-gray-300">{serviceLabel(b)}</td>
                    <td className="px-2 py-3 text-gray-400 whitespace-nowrap">{fmtDateShort(b.service_date)}<br />{String(b.service_time || '').slice(0, 5)}</td>
                    <td className="px-2 py-3 text-gray-400">{b.operator?.full_name || 'Não atribuído'}</td>
                    <td className="px-2 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-xs ${st.chip} ${st.text}`}>{st.label}</span></td>
                  </tr>
                })}</tbody>
              </table>
            </div>
            <div className="lg:hidden space-y-2">
              {list.slice(0, 20).map((b) => {
                const st = OP_STATUS[andamentoDe(b)] || OP_STATUS.new
                return (
                  <div key={b.id} className="flex flex-wrap items-center gap-3 bg-gray-900/60 border border-gray-800 rounded-xl px-3 py-2.5">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${b.service_type === 'transfer' ? 'bg-teal-900/40 text-teal-300' : 'bg-orange-900/40 text-brand'}`}>
                      {b.service_type === 'transfer' ? <Car size={16} /> : <MapPin size={16} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-gray-200 truncate">{serviceLabel(b)}</p>
                        <span className="text-[10px] font-mono text-gray-500 shrink-0">{b.booking_code}</span>
                      </div>
                      <p className="text-[11px] text-gray-500 truncate">
                        {b.users?.full_name || 'Cliente'} · {fmtDateShort(b.service_date)}{b.service_time ? ` ${String(b.service_time).slice(0, 5)}` : ''} · {b.people_count || 1}p
                      </p>
                      {b.operator?.full_name ? (
                        <div className="mt-0.5"><UserIdentity name={b.operator.full_name} userType={b.operator.user_type} photo={b.operator.profile_photo_url} size={16} nameClass="text-gray-400 text-[11px]" /></div>
                      ) : (
                        <p className="text-[11px] text-gray-600 italic flex items-center gap-1 mt-0.5"><Briefcase size={10} /> sem operador</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-bold ${st.chip} ${st.text}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} /> {st.label}
                      </span>
                      <p className="text-[11px] text-gray-400 mt-1">{fmt(b.total_amount)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
            {list.length > 20 && <p className="text-xs text-gray-400">Mostrando 20 de {list.length} reservas.</p>}
            </>
          )}
          <Link to="/reservas" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand">Ver todas as reservas <ChevronRight size={16} /></Link>
        </div>
      </CardBody>
    </Card>
  )
}

// ── Ranking comparativo de operadores ──────────────────────
function RankingOperadores() {
  const [period, setPeriod] = useState('month') // 'month' | '30d' | 'all'
  const [sortBy, setSortBy] = useState('revenue')

  const params = {}
  const now = new Date()
  if (period === 'month') params.date_from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  else if (period === '30d') params.date_from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['operator-performance', params],
    queryFn:  () => api.getOperatorPerformance(params),
    refetchInterval: 60_000,
  })

  const operators = data?.operators || []
  const totals    = data?.totals
  const sorted    = [...operators].sort((a, b) => (Number(b[sortBy]) || 0) - (Number(a[sortBy]) || 0))
  const maxVal    = Math.max(1, ...sorted.map((o) => Number(o[sortBy]) || 0))

  const COLS = [
    { key: 'revenue',    label: 'Receita',      money: true },
    { key: 'net',        label: 'Repasse',      money: true },
    { key: 'tours',      label: 'Passeios'      },
    { key: 'transfers',  label: 'Transfers'     },
    { key: 'total',      label: 'Total'         },
    { key: 'completed',  label: 'Concluídas'    },
    { key: 'ticket_avg', label: 'Ticket médio', money: true },
  ]
  const activeMoney = COLS.find((c) => c.key === sortBy)?.money
  const chartData   = sorted.slice(0, 6).map((o) => ({ name: o.name, value: Number(o[sortBy]) || 0 }))
  const BAR_COLORS  = ['#fbbf24', '#d1d5db', '#c2613a']
  const RANK = ['bg-amber-400 text-amber-950', 'bg-gray-300 text-gray-800', 'bg-orange-700 text-orange-100']
  const PERIODS = [
    { id: 'month', label: 'Este mês' },
    { id: '30d',   label: '30 dias'  },
    { id: 'all',   label: 'Tudo'     },
  ]

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
            <Trophy size={15} className="text-amber-400" /> Ranking de operadores
            {isFetching && <span className="text-[11px] text-gray-600 font-normal">atualizando…</span>}
          </h2>
          <div className="flex gap-1 bg-gray-900 rounded-lg p-0.5">
            {PERIODS.map((p) => (
              <button key={p.id} onClick={() => setPeriod(p.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${period === p.id ? 'bg-gray-700 text-gray-100' : 'text-gray-500 hover:text-gray-300'}`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardBody>
        {isLoading ? (
          <div className="py-10 text-center text-gray-600 text-sm">Carregando…</div>
        ) : sorted.length === 0 ? (
          <div className="py-10 text-center text-gray-600 text-sm">Nenhuma reserva atribuída a operadores neste período.</div>
        ) : (
          <div className="overflow-x-auto">
            {chartData.length > 0 && (
              <div className="mb-4">
                <ResponsiveContainer width="100%" height={Math.max(110, chartData.length * 32)}>
                  <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null
                        return <div className="bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-gray-200">{activeMoney ? fmt(payload[0].value) : payload[0].value}</div>
                      }}
                    />
                    <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={16}>
                      {chartData.map((_, i) => <Cell key={i} fill={BAR_COLORS[i] || '#FF6A00'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <p className="text-[11px] text-gray-600 mb-2">Toque numa coluna para ordenar. A barra compara <span className="text-gray-400 font-medium">{COLS.find((c) => c.key === sortBy)?.label}</span>.</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-500 text-[11px] uppercase tracking-wide border-b border-gray-800">
                  <th className="text-left font-medium py-2 pl-1 w-7">#</th>
                  <th className="text-left font-medium py-2">Operador</th>
                  {COLS.map((c) => (
                    <th key={c.key} onClick={() => setSortBy(c.key)}
                        className={`font-medium py-2 px-2 whitespace-nowrap cursor-pointer select-none hover:text-gray-300 ${c.money ? 'text-right' : 'text-center'} ${sortBy === c.key ? 'text-brand' : ''}`}>
                      <span className="inline-flex items-center gap-1">{c.label}{sortBy === c.key && <ArrowDown size={11} />}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {sorted.map((o, i) => (
                  <tr key={o.operator_id} className="hover:bg-gray-800/40">
                    <td className="py-2.5 pl-1">
                      <span className={`w-5 h-5 inline-flex items-center justify-center rounded-full text-[11px] font-bold ${RANK[i] || 'bg-gray-800 text-gray-500'}`}>{i + 1}</span>
                    </td>
                    <td className="py-2.5 pr-2 min-w-[180px]">
                      <UserIdentity name={o.name} userType={o.user_type} photo={o.photo} size={30} nameClass="text-gray-200" />
                      <div className="mt-1 h-1 rounded-full bg-gray-800 overflow-hidden w-28">
                        <div className="h-full bg-gradient-to-r from-brand to-amber-400" style={{ width: `${Math.max(3, ((Number(o[sortBy]) || 0) / maxVal) * 100)}%` }} />
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold text-brand whitespace-nowrap">{fmt(o.revenue)}</td>
                    {/* "—" e não R$ 0,00 quando não há repasse lançado: zero
                        afirmaria que o operador não tem nada a receber, e o
                        que temos é ausência do dado. */}
                    <td className="py-2.5 px-2 text-right text-green-400 whitespace-nowrap">
                      {o.net != null ? fmt(o.net) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="py-2.5 px-2 text-center text-gray-300">{o.tours}</td>
                    <td className="py-2.5 px-2 text-center text-gray-300">{o.transfers}</td>
                    <td className="py-2.5 px-2 text-center text-gray-300">{o.total}</td>
                    <td className="py-2.5 px-2 text-center text-gray-400">{o.completed}</td>
                    <td className="py-2.5 px-2 text-right text-gray-300 whitespace-nowrap">{fmt(o.ticket_avg)}</td>
                  </tr>
                ))}
              </tbody>
              {totals && (
                <tfoot>
                  <tr className="border-t border-gray-700 font-semibold text-gray-300">
                    <td></td>
                    <td className="py-2.5 text-[12px] text-gray-500">Total · {sorted.length} coop.</td>
                    <td className="py-2.5 px-2 text-right text-brand whitespace-nowrap">{fmt(totals.revenue)}</td>
                    <td className="py-2.5 px-2 text-right text-green-400 whitespace-nowrap">
                      {totals.net ? fmt(totals.net) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="py-2.5 px-2 text-center">{totals.tours}</td>
                    <td className="py-2.5 px-2 text-center">{totals.transfers}</td>
                    <td className="py-2.5 px-2 text-center">{totals.total}</td>
                    <td className="py-2.5 px-2 text-center">—</td>
                    <td className="py-2.5 px-2 text-right">—</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  )
}

// Solicitações de redefinição de senha pendentes. Cada pedido feito na tela de
// login (turista por @/e-mail, operador por CPF/CNPJ) gera um aviso interno
// para os admins; aqui ele vira um card acionável. "Resolver" marca como lido
// (some daqui e do sininho). Some quando não há nada pendente.
function SolicitacoesResetSenha() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data } = useQuery({
    queryKey: ['admin-reset-requests'],
    queryFn:  () => api.getResetRequests(),
    refetchInterval: 60_000,
  })
  const items = data?.items || []
  const resolver = useMutation({
    mutationFn: (id) => api.markNotificationRead(id),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['admin-reset-requests'] })
      qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
  if (!items.length) return null

  const quando = (iso) => {
    try { return format(parseISO(iso), "d MMM 'às' HH:mm", { locale: ptBR }) } catch { return '' }
  }

  return (
    <Card className="border-amber-500/30">
      <CardHeader>
        <div className="flex items-center gap-2">
          <KeyRound size={15} className="text-amber-400" />
          <h2 className="text-sm font-semibold text-gray-200">
            Redefinição de senha — {items.length} solicitaç{items.length > 1 ? 'ões' : 'ão'}
          </h2>
        </div>
      </CardHeader>
      <CardBody>
        <div className="space-y-2">
          {items.map((it) => (
            <div key={it.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-gray-200 leading-snug">{it.message_body}</p>
                <p className="text-[11px] text-gray-500 mt-0.5">{quando(it.created_at)}</p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <button
                  onClick={() => navigate('/usuarios')}
                  className="text-xs font-semibold text-brand hover:underline whitespace-nowrap"
                >
                  Enviar link
                </button>
                <button
                  onClick={() => resolver.mutate(it.id)}
                  disabled={resolver.isPending}
                  className="text-[11px] text-gray-500 hover:text-gray-300 whitespace-nowrap disabled:opacity-50"
                >
                  Resolver
                </button>
              </div>
            </div>
          ))}
        </div>
      </CardBody>
    </Card>
  )
}

export default function Dashboard() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [showModal, setShowModal] = useState(false)
  const [view, setView] = useState('operation')
  const { user } = useAuth() || {}
  const semana = useSemana()
  const [busca, setBusca] = useState('')
  // Olho do topo: esconde os valores (fica salvo neste aparelho).
  const [valoresOcultos, setValoresOcultos] = useState(() => { try { return localStorage.getItem('admin_valores_ocultos') === '1' } catch { return false } })
  const alternarValores = () => setValoresOcultos((v) => { try { localStorage.setItem('admin_valores_ocultos', v ? '0' : '1') } catch { /* sem armazenamento */ } return !v })

  // Agências que enviaram o cadastro pelo link e esperam a análise.
  const cadastros = useQuery({ queryKey: ['cadastros', 'pendente'], queryFn: () => api.getCadastros('pendente'), refetchInterval: 60_000 }).data
  const agenciasNovas = cadastros?.total?.pendente || 0

  // Clientes com sinal pago que pediram para cancelar e esperam a decisão.
  const cancelamentos = usePedidosCancelamento()

  const { data: stats, isLoading: l1, isError: statsError } = useQuery({
    queryKey: ['admin-stats'],
    queryFn:  () => api.getStats(),
    refetchInterval: 60_000,
  })

  const { data: dailyResp, isLoading: l2 } = useQuery({
    queryKey: ['financial-daily-30'],
    queryFn:  () => api.getFinancialDaily({ days: 30 }),
    enabled: view === 'reports',
  })

  if (l1) return <PageSpinner />
  if (statsError) return <p role="alert" className="text-sm text-red-300">Não foi possível carregar o resumo da operação. Atualize a página para tentar novamente.</p>

  // Dia de hoje, com dados reais da operação.
  const agoraH = new Date().getHours()
  const saudacao = agoraH < 12 ? ['Bom dia', Sunrise] : agoraH < 18 ? ['Boa tarde', Sun] : ['Boa noite', Moon]
  const primeiroNome = String(user?.full_name || '').trim().split(/\s+/)[0] || ''
  const hojeIso = isoDia(new Date())
  const amanhaIso = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return isoDia(d) })()
  const deHoje = semana.ativas.filter((b) => b.service_date === hojeIso).sort((a, b) => hhmm(a).localeCompare(hhmm(b)))
  const horarios = deHoje.map(hhmm).filter(Boolean)
  const paraDespachar = semana.ativas.filter((b) => [hojeIso, amanhaIso].includes(b.service_date) && ehPaga(b) && !temOS(b) && naoIniciada(b))
  const aReceber = semana.ativas.filter((b) => ['awaiting_payment', 'payment_failed'].includes(b.status_commercial)).reduce((t, b) => t + Number(b.total_amount || 0), 0)
  const resumoHoje = semana.isLoading ? 'Carregando o dia…'
    : deHoje.length === 0 ? 'Nenhuma saída marcada para hoje.'
    : `Hoje: ${deHoje.length} ${deHoje.length === 1 ? 'saída' : 'saídas'}${paraDespachar.filter((b) => b.service_date === hojeIso).length ? `, ${paraDespachar.filter((b) => b.service_date === hojeIso).length} sem despacho` : ', todas despachadas'}.`
  const acoes = [
    paraDespachar.length > 0 && { to: '/reservas', Icone: Truck, cor: 'border-amber-500/30 bg-amber-900/15 text-amber-200', icone: 'text-amber-300',
      titulo: `Despachar ${paraDespachar.length} ${paraDespachar.length === 1 ? 'reserva paga' : 'reservas pagas'}`,
      detalhe: paraDespachar.slice(0, 2).map((b) => `${b.service_date === hojeIso ? 'hoje' : 'amanhã'} ${hhmm(b)} · ${b.users?.full_name?.split(' ')[0] || b.booking_code}`).join(' · ') },
    (stats?.aguardando_aceite ?? 0) > 0 && { to: '/reservas', Icone: UserPlus, cor: 'border-violet-500/30 bg-violet-900/15 text-violet-200', icone: 'text-violet-300',
      titulo: `Escolher operador para ${stats.aguardando_aceite} ${stats.aguardando_aceite === 1 ? 'pedido' : 'pedidos'}`, detalhe: 'Ninguém aceitou ainda' },
    (stats?.pendencias ?? 0) > 0 && { to: '/reservas?status=awaiting_payment', Icone: QrCode, cor: 'border-sky-500/30 bg-sky-900/15 text-sky-200', icone: 'text-sky-300',
      titulo: `Cobrar ${stats.pendencias} ${stats.pendencias === 1 ? 'cliente' : 'clientes'}`, detalhe: aReceber > 0 ? `${fmt(aReceber)} a receber nesta semana` : 'Pagamento ainda não feito' },
    agenciasNovas > 0 && { to: '/cadastros', Icone: Building2, cor: 'border-orange-500/30 bg-orange-900/15 text-orange-200', icone: 'text-orange-300',
      titulo: `Analisar ${agenciasNovas} ${agenciasNovas === 1 ? 'agência nova' : 'agências novas'}`, detalhe: cadastros.itens.slice(0, 3).map((c) => c.agencia).join(' · ') },
    cancelamentos.pedidos.length > 0 && { to: '/dashboard#pedidos-cancelamento', Icone: XCircle, cor: 'border-amber-500/30 bg-amber-900/15 text-amber-200', icone: 'text-amber-300',
      titulo: `Decidir ${cancelamentos.pedidos.length} ${cancelamentos.pedidos.length === 1 ? 'cancelamento' : 'cancelamentos'}` },
  ].filter(Boolean)

  // /financial-daily passou a devolver { series, gateways } (ganho do Turiva por
  // gateway). Somamos os gateways por dia para o total do dia. As guardas evitam
  // o crash "o.map is not a function" na janela entre o deploy do front e o da
  // API (quando a resposta ainda é o array antigo) e com a resposta nova.
  const dailySeries   = Array.isArray(dailyResp?.series)   ? dailyResp.series
                      : Array.isArray(dailyResp)           ? dailyResp : []
  const dailyGateways = Array.isArray(dailyResp?.gateways) ? dailyResp.gateways : []
  const chartData = dailySeries.map((d) => ({
    date: (() => {
      try { return format(parseISO(d.date), 'd MMM', { locale: ptBR }) } catch { return d.date }
    })(),
    total: dailyGateways.length
      ? dailyGateways.reduce((s, g) => s + (Number(d[g.key]) || 0), 0)
      : (Number(d.total) || Number(d.ganho) || 0),
  }))

  // "O que precisa de você agora": no PC fica na lateral; no celular, logo
  // abaixo dos indicadores (antes ficava no fim da página).
  const blocoAcoes = (
          <div className="rounded-xl border border-gray-700/80 bg-gray-800/50 p-3 space-y-2">
            <h2 className="text-[14px] font-bold text-gray-100 flex items-center gap-2"><Siren size={15} className="text-brand" /> O que precisa de você agora</h2>
            {acoes.map(({ to, Icone, cor, icone, titulo, detalhe }) => (
              <Link key={titulo} to={to} className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 ${cor}`}>
                <Icone size={17} className={`shrink-0 ${icone}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-tight">{titulo}</span>
                  {detalhe && <span className="block text-[11px] text-gray-400 truncate">{detalhe}</span>}
                </span>
                <ChevronRight size={15} className="shrink-0 opacity-60" />
              </Link>
            ))}
            {/* Solicitações de redefinição de senha (some quando não há) */}
            <SolicitacoesResetSenha />
            {acoes.length === 0 && (
              <div className="flex items-center gap-2.5 rounded-lg bg-emerald-900/15 border border-emerald-500/25 px-3 py-2">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <div>
                  <p className="text-[13px] font-semibold text-emerald-300">Operação em dia</p>
                  <p className="text-[11px] text-gray-400">Tudo pago, despachado e com operador.</p>
                </div>
              </div>
            )}
          </div>
  )

  // Estilo Nubank: valor grande no centro, ações redondas, cartões e listas.
  const esconder = valoresOcultos
  const din = (v) => esconder ? 'R$ ••••' : fmt(v)
  const proximos = semana.dias.slice(1).map((d) => {
    const l = semana.ativas.filter((b) => b.service_date === isoDia(d))
    return { d, l, valor: l.reduce((t, b) => t + Number(b.total_amount || 0), 0) }
  }).filter((x) => x.l.length).slice(0, 3)
  const previstoSemana = semana.ativas.reduce((t, b) => t + Number(b.total_amount || 0), 0)
  const termo = busca.trim().toLocaleLowerCase('pt-BR')
  const historico = semana.ativas
    .filter((b) => !termo || `${b.booking_code} ${b.users?.full_name || ''} ${b.service_name || ''}`.toLocaleLowerCase('pt-BR').includes(termo))
    .sort((x, y) => `${x.service_date} ${hhmm(x)}`.localeCompare(`${y.service_date} ${hhmm(y)}`))
  const grupos = []
  for (const b of historico) {
    const g = grupos[grupos.length - 1]
    if (g && g.dia === b.service_date) g.itens.push(b); else grupos.push({ dia: b.service_date, itens: [b] })
  }
  const rotuloDia = (iso) => iso === hojeIso ? 'Hoje' : iso === amanhaIso ? 'Amanhã'
    : (() => { const t = format(parseISO(iso), "d MMM", { locale: ptBR }); return t.replace(/^(\d+) (\w)/, (m, n, l) => `${n} ${l.toUpperCase()}`) })()
  const situacao = (b) => !ehPaga(b) ? ['Aguardando pagamento', 'text-amber-300'] : !temOS(b) && naoIniciada(b) ? ['Paga · sem despacho', 'text-amber-300']
    : b.status_operational === 'completed' ? ['Concluída', 'text-gray-400'] : ['in_progress', 'en_route'].includes(b.status_operational) ? ['Em andamento', 'text-purple-300'] : ['Despachada', 'text-emerald-300']

  // Estilo C6 Bank: cartões escuros arredondados, blocos quadrados de ação.
  const cartao = 'rounded-[22px] bg-[#17191f] border border-white/[.06]'
  const bloco = (Icone, rotulo, props, extra = null) => {
    const Tag = props.to ? Link : 'button'
    return (
      <Tag {...props} className={`relative flex flex-col items-center justify-center gap-2 h-[84px] sm:h-[92px] ${cartao} hover:bg-[#1d2027] active:scale-[.97] transition`}>
        <Icone size={20} className="text-gray-200" />
        <span className="text-[12px] sm:text-[13px] font-medium text-gray-200 text-center leading-tight px-1">{rotulo}</span>
        {extra}
      </Tag>
    )
  }
  const contagem = (n) => n > 0 && <span className="absolute top-2 right-2 min-w-[20px] h-5 px-1.5 rounded-full bg-brand text-white text-[11px] font-bold grid place-items-center">{n}</span>
  const iniciais = String(user?.full_name || 'A').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

  return (
    <div className="mx-auto w-full max-w-[760px] lg:max-w-[1600px] space-y-5 pb-8">
      {/* Topo: usuário à esquerda, olho à direita */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="grid place-items-center h-9 w-9 rounded-full bg-[#17191f] border border-white/10 text-[12px] font-bold text-gray-200 shrink-0">{iniciais}</span>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-gray-100 truncate">{saudacao[0]}{primeiroNome ? `, ${primeiroNome}` : ''}</p>
            <p className="text-[12px] text-gray-500 truncate">{(() => { const t = format(new Date(), "EEEE, d 'de' MMMM", { locale: ptBR }); return t.charAt(0).toUpperCase() + t.slice(1) })()}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <div role="group" aria-label="Visualização do painel" className="hidden sm:flex rounded-full bg-[#17191f] border border-white/[.06] p-0.5">
            {[['operation', 'Operação'], ['reports', 'Relatórios']].map(([id, label]) => (
              <button key={id} onClick={() => setView(id)} aria-pressed={view === id}
                className={`h-8 px-3 rounded-full text-[12px] font-semibold transition-colors ${view === id ? 'bg-gray-100 text-gray-900' : 'text-gray-400 hover:text-gray-200'}`}>{label}</button>
            ))}
          </div>
          <button type="button" onClick={alternarValores} aria-pressed={esconder} aria-label={esconder ? 'Mostrar valores' : 'Esconder valores'}
            className="grid place-items-center h-9 w-9 rounded-full text-gray-300 hover:bg-white/5">
            {esconder ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
      </div>

      <div role="group" aria-label="Visualização do painel (celular)" className="sm:hidden grid grid-cols-2 rounded-full bg-[#17191f] border border-white/[.06] p-0.5">
        {[['operation', 'Operação'], ['reports', 'Relatórios']].map(([id, label]) => (
          <button key={id} onClick={() => setView(id)} aria-pressed={view === id}
            className={`h-9 rounded-full text-[13px] font-semibold transition-colors ${view === id ? 'bg-gray-100 text-gray-900' : 'text-gray-400'}`}>{label}</button>
        ))}
      </div>

      {view === 'operation' && <>
        {/* Busca (como o "Posso te ajudar?") */}
        <div className="relative">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-brand" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar reserva, cliente ou código…" aria-label="Buscar reserva"
            onKeyDown={(e) => { if (e.key === 'Enter') document.getElementById('historico-semana')?.scrollIntoView({ behavior: 'smooth' }) }}
            className="w-full h-12 rounded-full bg-[#17191f] border border-white/[.06] pl-11 pr-4 text-[14px] text-gray-100 placeholder-gray-500 outline-none focus:border-brand/50" />
        </div>

        {/* Saldos */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[13px] font-medium text-gray-400">Resumo</h3>
            <Link to="/financeiro" className="text-[13px] font-semibold text-brand">Meu financeiro</Link>
          </div>
          <div className="flex gap-3 overflow-x-auto scrollbar-hide snap-x pb-1 lg:grid lg:grid-cols-[1.3fr_1fr_1fr] lg:overflow-visible lg:pb-0">
            {[
              { titulo: 'Faturado hoje', ponto: 'bg-emerald-400', valor: stats?.valor_bruto_hoje != null ? din(stats.valor_bruto_hoje) : '—', link: ['/financeiro', 'Ver financeiro'], destaque: true,
                extra: deHoje.length ? `${deHoje.length} ${deHoje.length === 1 ? 'saída' : 'saídas'} hoje${horarios.length ? ` · 1ª às ${horarios[0]}` : ''}` : 'Dia livre' },
              { titulo: 'A receber', ponto: 'bg-amber-400', valor: din(aReceber), link: ['/reservas?status=awaiting_payment', 'Cobrar'], extra: `${stats?.pendencias ?? 0} ${(stats?.pendencias ?? 0) === 1 ? 'cliente' : 'clientes'} sem pagar` },
              { titulo: 'Previsto na semana', ponto: 'bg-sky-400', valor: din(previstoSemana), link: ['/reservas', 'Agenda'], extra: `${semana.ativas.length} saídas até ${format(semana.dias[6], "d 'de' MMM", { locale: ptBR })}` },
            ].map(({ titulo, ponto, valor, link, extra, destaque }) => (
              <div key={titulo} className={`snap-start shrink-0 ${destaque ? 'w-[78%] sm:w-[46%]' : 'w-[62%] sm:w-[34%]'} lg:w-auto ${cartao} p-4 lg:p-5 flex flex-col justify-between min-h-[128px]`}>
                <div>
                  <p className="flex items-center gap-1.5 text-[13px] text-gray-400"><span className={`h-2 w-2 rounded-full ${ponto}`} />{titulo}</p>
                  <p className={`mt-1.5 font-bold text-gray-50 tabular-nums ${destaque ? 'text-[26px] lg:text-[32px]' : 'text-[20px] lg:text-[24px]'}`}>{valor}</p>
                  <p className="text-[12px] text-gray-500 truncate">{extra}</p>
                </div>
                <Link to={link[0]} className="mt-2 text-[13px] font-semibold text-brand">{link[1]}</Link>
              </div>
            ))}
          </div>
        </section>

        {/* PC: duas colunas (ações e operação à esquerda, reservas à direita). */}
        <div className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(380px,460px)] lg:gap-6 lg:items-start">
        <div className="space-y-5 min-w-0">
        {/* Blocos quadrados de ação */}
        <div className="grid grid-cols-4 gap-2.5">
          {bloco(Plus, 'Nova reserva', { type: 'button', onClick: () => setShowModal(true) })}
          {bloco(CalendarDays, 'Agenda', { to: '/reservas' })}
          {bloco(QrCode, 'Cobrar', { to: '/reservas?status=awaiting_payment' }, contagem(stats?.pendencias ?? 0))}
          {bloco(Truck, 'Despachar', { to: '/reservas' }, contagem(paraDespachar.length))}
        </div>

        {/* Pedidos de cancelamento (some quando não há nenhum) */}
        <PedidosCancelamento {...cancelamentos} esconder={esconder} />

        {/* Operação de hoje (como o cartão do Pix) */}
        <section>
          <h3 className="text-[13px] font-medium text-gray-400 mb-2">Operação de hoje</h3>
          <div className={`${cartao} p-3 space-y-3`}>
            <Link to="/reservas" className="flex items-center gap-3 rounded-2xl bg-[#0f1115] border border-white/[.05] pl-4 pr-1.5 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] text-gray-200 truncate">{resumoHoje}</span>
                <span className="block text-[12px] text-gray-500 truncate">{acoes.length ? `${acoes.length} ${acoes.length === 1 ? 'pendência' : 'pendências'} para resolver` : 'Tudo pago, despachado e com operador'}</span>
              </span>
              <span className="grid place-items-center h-11 w-11 rounded-xl bg-brand text-white shrink-0"><ChevronRight size={20} /></span>
            </Link>
            <div className="grid grid-cols-3 divide-x divide-gray-700/70">
              {[
                { to: '/reservas', Icone: Truck, rotulo: 'Despachar', n: paraDespachar.length },
                { to: '/reservas', Icone: UserPlus, rotulo: 'Escolher operador', n: stats?.aguardando_aceite ?? 0 },
                { to: '/reservas?status=awaiting_payment', Icone: QrCode, rotulo: 'Cobrar cliente', n: stats?.pendencias ?? 0 },
              ].map(({ to, Icone, rotulo, n }) => (
                <Link key={rotulo} to={to} className="flex flex-col items-center gap-1.5 py-2 px-1 text-center">
                  <span className="relative"><Icone size={19} className={n ? 'text-gray-100' : 'text-gray-500'} />{n > 0 && <span className="absolute -top-1.5 -right-3 min-w-[16px] h-4 px-1 rounded-full bg-brand text-white text-[10px] font-bold grid place-items-center">{n}</span>}</span>
                  <span className={`text-[12px] leading-tight ${n ? 'text-gray-200' : 'text-gray-500'}`}>{rotulo}</span>
                </Link>
              ))}
            </div>
            {acoes.length > 0 && acoes[0].detalhe && acoes[0].to !== '/cadastros' && (
              <p className="px-1 text-[12px] text-gray-500 truncate"><span className="text-gray-300 font-medium">{acoes[0].titulo}:</span> {esconder ? acoes[0].detalhe.replace(/R\$\s?[\d.,]+/g, 'R$ ••••') : acoes[0].detalhe}</p>
            )}
            {agenciasNovas > 0 && (
              <Link to="/cadastros" className="flex min-h-12 items-center gap-2.5 rounded-xl border border-orange-500/30 bg-orange-900/15 px-3 py-2 text-orange-200">
                <Building2 size={18} className="shrink-0 text-orange-300" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{agenciasNovas === 1 ? `${cadastros.itens[0]?.agencia || 'Uma agência'} quer entrar` : `${agenciasNovas} agências querem entrar`}</span>
                <ChevronRight size={16} className="shrink-0 opacity-60" aria-hidden="true" />
              </Link>
            )}
            <SolicitacoesResetSenha />
          </div>
        </section>

        {/* Pendências */}
        <section>
          <h3 className="text-[13px] font-medium text-gray-400 mb-2">Próximos dias</h3>
          <div className={`${cartao} px-4`}>
            {proximos.length === 0 && <p className="py-4 text-[13px] text-gray-500">Nenhuma saída nos próximos dias.</p>}
            {proximos.map(({ d, l, valor }) => (
              <Link key={isoDia(d)} to="/reservas" className="flex items-center justify-between gap-3 py-3 border-b border-gray-700/70 last:border-0">
                <span className="flex items-center gap-3 min-w-0">
                  <span className="grid place-items-center h-10 w-10 rounded-xl bg-[#0f1115] text-center leading-none shrink-0">
                    <span><span className="block text-[9px] font-bold uppercase text-gray-500">{format(d, 'EEE', { locale: ptBR }).replace('.', '')}</span><span className="block text-[15px] font-bold text-gray-100">{d.getDate()}</span></span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-gray-100">{rotuloDia(isoDia(d))}</span>
                    <span className="block text-[12px] text-gray-500 truncate">
                      {[l.filter((b) => b.service_type !== 'transfer').length && `${l.filter((b) => b.service_type !== 'transfer').length} passeio(s)`, l.filter((b) => b.service_type === 'transfer').length && `${l.filter((b) => b.service_type === 'transfer').length} transfer(s)`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[14px] font-semibold text-gray-100 tabular-nums">{din(valor)}</span>
                  <ChevronRight size={17} className="text-gray-500" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Gestão em blocos */}
        <section>
          <h3 className="text-[13px] font-medium text-gray-400 mb-2">Gestão da plataforma</h3>
          <div className="grid grid-cols-4 gap-2.5">
            {bloco(Percent, 'Temporadas', { to: '/temporada' })}
            {bloco(Banknote, 'Repasses', { to: '/repasses' })}
            {bloco(Ticket, 'Cupons', { to: '/cupons' })}
            {bloco(Route, 'Passeios e rotas', { to: '/catalogo' })}
          </div>
        </section>

        </div>
        {/* Histórico */}
        <section id="historico-semana" className="lg:sticky lg:top-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[13px] font-medium text-gray-400">Reservas da semana{termo ? ` · “${busca.trim()}”` : ''}</h3>
            <Link to="/reservas" className="text-[13px] font-semibold text-brand">Ver todas</Link>
          </div>
          <div className={`${cartao} px-4 pb-2 lg:max-h-[calc(100vh-170px)] lg:overflow-y-auto scrollbar-thin`}>
            {semana.isLoading && <p className="py-6 text-center text-sm text-gray-500">Carregando…</p>}
            {!semana.isLoading && grupos.length === 0 && <p className="py-6 text-center text-sm text-gray-500">{termo ? 'Nada encontrado.' : 'Nenhuma reserva nesta semana.'}</p>}
            {grupos.map((g) => (
              <div key={g.dia}>
                <p className="pt-3 pb-1 text-[12px] font-medium text-gray-500">{rotuloDia(g.dia)}</p>
                {g.itens.map((b) => {
                  const [txt, cor] = situacao(b)
                  return (
                    <Link key={b.id} to="/reservas" className="flex items-center gap-3 py-2.5 border-b border-gray-700/60 last:border-0">
                      <span className={`grid place-items-center h-10 w-10 rounded-xl shrink-0 ${b.service_type === 'transfer' ? 'bg-teal-500/15 text-teal-300' : 'bg-orange-500/15 text-orange-300'}`}>
                        {b.service_type === 'transfer' ? <CarFront size={18} /> : <MapPin size={18} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-gray-100 truncate">{b.users?.full_name || 'Cliente'}</span>
                        <span className="block text-[12px] text-gray-500 truncate">{hhmm(b) || '—'} · {b.service_name || (b.service_type === 'transfer' ? 'Transfer' : 'Passeio')}</span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="block text-[14px] font-bold text-gray-100 tabular-nums">{din(b.total_amount)}</span>
                        <span className={`block text-[11px] ${cor}`}>{txt}</span>
                      </span>
                    </Link>
                  )
                })}
              </div>
            ))}
          </div>
        </section>
        </div>
      </>}
      {view === 'reports' && <div className="space-y-4">
      <KpiCard icon={XCircle} label="Cancelamentos hoje" value={stats?.cancelamentos ?? '—'} color="text-red-400" />
      {/* Ranking comparativo de operadores */}
      <RankingOperadores />

      {/* Gráfico de faturamento — 30 dias */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-300">Ganho do Turiva — últimos 30 dias</h2>
            <span className="text-xs text-gray-600">O que fica para a plataforma</span>
          </div>
        </CardHeader>
        <CardBody>
          {l2 ? <p className="py-10 text-center text-gray-400">Carregando relatório…</p> : chartData.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-gray-600 text-sm">Sem dados</div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradBrand" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#FF6A00" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#FF6A00" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false} tickFormatter={(v) => { const n = Number(v) || 0; return Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(n)}` }} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="total" stroke="#FF6A00" strokeWidth={2} fill="url(#gradBrand)" dot={false} activeDot={{ r: 4, fill: '#FF6A00' }} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardBody>
      </Card>

      {/* Resumo financeiro */}
      <div className="grid grid-cols-2 gap-4">
        <Card className="p-5">
          <p className="text-xs text-gray-500 mb-1">Receita bruta (mês)</p>
          <p className="text-xl font-bold text-gray-100">{fmt(stats?.valor_bruto_mes)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-gray-500 mb-1">Receita líquida (mês)</p>
          {/* Do razão, não estimado. Sem lançamento líquido, mostra "—". */}
          <p className="text-xl font-bold text-green-400">
            {stats?.valor_liquido_mes != null ? fmt(stats.valor_liquido_mes) : '—'}
          </p>
        </Card>
      </div>

      </div>}

      <NovaReservaModal
        open={showModal}
        onClose={() => setShowModal(false)}
        onSuccess={() => qc.invalidateQueries({ queryKey: ['admin-stats'] })}
      />
    </div>
  )
}
