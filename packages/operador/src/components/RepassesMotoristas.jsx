import { useState } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Wallet, Phone, Car, Calendar, Check, Undo2 } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from './ui/Spinner'
import Card, { CardBody } from './ui/Card'
import Button from './ui/Button'

const fmt = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Data curta DD/MM/AAAA a partir de 'YYYY-MM-DD' ou ISO, sem o fuso trair o dia.
function fmtDia(d) {
  if (!d) return '—'
  const s = String(d).slice(0, 10)
  const [y, m, dia] = s.split('-')
  return (y && m && dia) ? `${dia}/${m}/${y}` : s
}

const FILTROS = [
  { id: 'pending',   label: 'A pagar'    },
  { id: 'paid',      label: 'Pagos'      },
  { id: 'cancelled', label: 'Cancelados' },
  { id: 'all',       label: 'Todos'      },
]

// Chip de status próprio (não depende das chaves do componente Badge).
function StatusChip({ status }) {
  const map = {
    pending:   ['Pendente',  'bg-amber-100 text-amber-700'],
    paid:      ['Pago',      'bg-green-100 text-green-700'],
    cancelled: ['Cancelado', 'bg-gray-100 text-gray-500'],
  }
  const [label, cls] = map[status] || map.pending
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${cls}`}>{label}</span>
}

// ── Repasses ao motorista ────────────────────────────────────────────────────
// O que ESTE operador paga aos executores (motoristas), por fora da plataforma.
// Espelha o controle que ficava no admin — agora sob o operador, que é quem faz
// o despacho e quem paga. O admin segue só como supervisão (leitura).
export default function RepassesMotoristas() {
  const [status, setStatus]     = useState('pending')
  const [from, setFrom]         = useState('')
  const [to, setTo]             = useState('')
  const [editando, setEditando] = useState(null)
  const [valor, setValor]       = useState('')
  const [obs, setObs]           = useState('')
  const qc = useQueryClient()

  const params = {
    ...(status === 'all' ? {} : { status }),
    ...(from ? { from } : {}),
    ...(to   ? { to }   : {}),
  }
  const { data, isLoading } = useQuery({
    queryKey: ['driver-payouts', status, from, to],
    queryFn:  () => api.getDriverPayouts(params),
    placeholderData: keepPreviousData, // trocar o filtro não apaga a tela
  })

  const salvar = useMutation({
    mutationFn: ({ id, body }) => api.updateDriverPayout(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['driver-payouts'] })
      setEditando(null); setValor(''); setObs('')
    },
    onError: (err) => alert(err?.message || 'Não foi possível salvar o repasse.'),
  })

  if (isLoading) return <PageSpinner />

  const rows   = data?.rows   || []
  const totals = data?.totals || { pending: 0, paid: 0, count: 0 }

  function abrirEdicao(r) {
    setEditando(r.id)
    setValor(r.driver_payout_amount != null ? String(r.driver_payout_amount) : '')
    setObs(r.driver_payout_notes || '')
  }

  return (
    <div className="space-y-5">
      {data?.migration_pending && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          Recurso ainda não liberado no banco. Avise o administrador.
        </p>
      )}

      {/* Resumo no cartão escuro (estilo app de banco): o que você ainda deve em destaque. */}
      <div className="rounded-3xl bg-[#121214] p-3 text-white lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-2">
        <div className="rounded-2xl bg-white/[0.07] p-4">
          <p className="flex items-center gap-1.5 text-[12px] text-white/60"><Wallet size={14} aria-hidden="true" />A pagar a motoristas e executores</p>
          <p className="mt-1 text-[28px] font-bold leading-tight tabular-nums text-amber-300">{fmt(totals.pending)}</p>
          <p className="mt-1 text-[12px] text-white/50">Pagamento feito por você, fora da plataforma. Marque aqui o que já pagou.</p>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 lg:mt-0">
          <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[11.5px] text-white/60">Já repassado</p><p className="text-[15px] font-bold tabular-nums text-emerald-400">{fmt(totals.paid)}</p></div>
          <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[11.5px] text-white/60">Serviços na lista</p><p className="text-[15px] font-bold tabular-nums">{rows.length}</p></div>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-2 overflow-x-auto scrollbar-hide">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              onClick={() => setStatus(f.id)}
              aria-pressed={status === f.id}
              className={`shrink-0 whitespace-nowrap px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                status === f.id ? 'bg-[#121214] text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-gray-400 uppercase tracking-wide">Serviço de</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-gray-400 uppercase tracking-wide">até</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-700" />
        </label>
        {(from || to) && (
          <button onClick={() => { setFrom(''); setTo('') }} className="text-xs text-gray-400 hover:text-gray-700 pb-2">
            limpar datas
          </button>
        )}
      </div>

      {/* Lista */}
      {rows.length === 0 ? (
        <Card><CardBody>
          <p className="text-center text-gray-400 py-8 text-sm">
            Nenhum serviço com motorista indicado neste filtro.
          </p>
        </CardBody></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => {
            const b = r.bookings || {}
            const emEdicao = editando === r.id
            const pago = r.driver_payout_status === 'paid'
            // Repasse só depois da reserva concluída (mesma regra do servidor).
            const concluida = b.status_operational === 'completed'
            return (
              <Card key={r.id}><CardBody>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  {/* Motorista + serviço */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-gray-900">{r.driver_name}</p>
                      <StatusChip status={r.driver_payout_status || 'pending'} />
                      {b.booking_code && (
                        <span className="text-[11px] text-gray-400 font-mono">{b.booking_code}</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[12.5px] text-gray-500">
                      {r.driver_phone && (
                        <span className="inline-flex items-center gap-1.5"><Phone size={12} />{r.driver_phone}</span>
                      )}
                      {r.real_vehicle_text && (
                        <span className="inline-flex items-center gap-1.5"><Car size={12} />{r.real_vehicle_text}</span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar size={12} />
                        {fmtDia(b.service_date)}{b.service_time ? ` · ${String(b.service_time).slice(0, 5)}` : ''}
                      </span>
                    </div>

                    {(b.origin_text || b.destination_text) && (
                      <p className="text-[12px] text-gray-400 mt-1 truncate">
                        {[b.origin_text, b.destination_text].filter(Boolean).join(' → ')}
                      </p>
                    )}

                    <p className="text-[12px] text-gray-400 mt-1">
                      Valor da reserva: <span className="text-gray-700 font-semibold">{fmt(b.total_amount)}</span>
                    </p>

                    {pago && r.driver_paid_at && (
                      <p className="text-[12px] text-green-600 mt-1">
                        Repassado em {fmtDia(r.driver_paid_at)}
                        {r.driver_payout_notes ? ` · ${r.driver_payout_notes}` : ''}
                      </p>
                    )}
                  </div>

                  {/* Valor + ações */}
                  <div className="shrink-0 border-t border-gray-100 pt-3 sm:border-0 sm:pt-0 sm:text-right">
                    {emEdicao ? (
                      <div className="flex flex-col items-end gap-2 sm:w-[220px]">
                        <input
                          type="number" min={0} step="0.01" autoFocus
                          value={valor} onChange={(e) => setValor(e.target.value)}
                          placeholder="Valor do repasse"
                          className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-right text-gray-900"
                        />
                        <input
                          value={obs} onChange={(e) => setObs(e.target.value)}
                          placeholder="PIX, dinheiro, observação…"
                          className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-700"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => { setEditando(null); setValor(''); setObs('') }}
                            className="text-xs text-gray-400 hover:text-gray-700 px-2"
                          >
                            Cancelar
                          </button>
                          <Button size="sm"
                            onClick={() => salvar.mutate({ id: r.id, body: { amount: valor, notes: obs } })}
                            disabled={salvar.isPending}
                          >
                            {salvar.isPending ? 'Salvando…' : 'Salvar'}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-baseline justify-between gap-3 sm:block">
                        <p className="text-[12px] text-gray-500">Repasse</p>
                        <p className={`text-xl font-extrabold ${r.driver_payout_amount != null ? 'text-gray-900' : 'text-gray-300'}`}>
                          {r.driver_payout_amount != null ? fmt(r.driver_payout_amount) : 'a definir'}
                        </p>
                        </div>
                        <div className="flex items-center justify-end gap-2 mt-2">
                          <button
                            onClick={() => abrirEdicao(r)}
                            className="text-xs text-gray-500 hover:text-gray-800 underline"
                          >
                            {r.driver_payout_amount != null ? 'editar' : 'definir valor'}
                          </button>
                          {pago ? (
                            <Button variant="secondary" size="sm"
                              onClick={() => salvar.mutate({ id: r.id, body: { status: 'pending' } })}
                              disabled={salvar.isPending}
                            >
                              <Undo2 size={14} /> Desfazer
                            </Button>
                          ) : (
                            <Button size="sm"
                              onClick={() => salvar.mutate({ id: r.id, body: { status: 'paid' } })}
                              disabled={salvar.isPending || r.driver_payout_amount == null || !concluida}
                              title={
                                !concluida ? 'A reserva ainda não foi concluída — o repasse libera após a conclusão'
                                : r.driver_payout_amount == null ? 'Defina o valor antes de dar baixa' : ''
                              }
                            >
                              <Check size={14} /> Marcar pago
                            </Button>
                          )}
                        </div>
                        {!pago && !concluida && (
                          <p className="text-[11px] text-amber-600 mt-1.5 sm:max-w-[220px]">
                            Aguardando a reserva ser concluída para liberar o repasse.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </CardBody></Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
