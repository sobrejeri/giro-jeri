import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Megaphone, Check, Copy, Percent } from 'lucide-react'
import { format } from 'date-fns'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Card, { CardBody } from '../components/ui/Card'
import Badge from '../components/ui/Badge'

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(new Date())
// Comissão só vale para serviço realizado: pagar antes do dia arrisca pagar por
// uma reserva que ainda pode ser cancelada.
const aindaVem = (c) => c.payout_status !== 'paid' && c.payout_status !== 'cancelled' && c.bookings?.status_operational !== 'completed'
  && String(c.bookings?.service_date || '') >= hoje()
const fmtDia = (iso) => {
  if (!iso) return '—'
  const dia = String(iso)
  return format(new Date(dia.length > 10 ? dia : `${dia}T12:00:00`), 'dd/MM/yyyy')
}

// Programa de afiliados: comissões geradas quando reservas indicadas são
// pagas (5% padrão). O repasse é MANUAL via PIX (em até 7 dias) — aqui
// o admin acompanha as pendências e marca como pago após transferir.
export default function Afiliados() {
  const [status, setStatus] = useState('pending')
  const [copied, setCopied] = useState(null)
  const qc = useQueryClient()

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin-commissions', status],
    queryFn:  () => api.getCommissions(status === 'all' ? {} : { status }),
  })

  // ── Taxa de comissão (ajuste manual do admin) ──────────
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.getSettings() })
  const currentPct = settings?.find((x) => x.setting_key === 'affiliate_commission_percent')?.setting_value
  const [pct, setPct] = useState('')
  const [pctSaved, setPctSaved] = useState(false)
  useEffect(() => { if (currentPct != null && pct === '') setPct(String(currentPct)) }, [currentPct]) // eslint-disable-line react-hooks/exhaustive-deps

  const savePct = useMutation({
    mutationFn: () => api.updateSetting('affiliate_commission_percent', {
      setting_value: String(Math.max(0, Math.min(100, Number(pct) || 0))),
      value_type:    'number',
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings'] })
      setPctSaved(true)
      setTimeout(() => setPctSaved(false), 2000)
    },
  })

  const payMut = useMutation({
    mutationFn: (id) => api.payCommission(id),
    onSettled:  () => qc.invalidateQueries({ queryKey: ['admin-commissions'] }),
  })

  function marcarPago(c) {
    const quem = c.affiliate?.full_name || 'o afiliado', chave = c.affiliate?.affiliate_pix_key
    if (window.confirm(`${aindaVem(c) ? `Atenção: o serviço é no dia ${fmtDia(c.bookings.service_date)} e ainda pode ser cancelado.\n\n` : ''}Confirmar que o PIX de ${fmtBRL(c.commission_amount)} para ${quem}${chave ? ` (chave: ${chave})` : ''} já foi feito?`)) payMut.mutate(c.id)
  }

  const rows = data || []
  // A pagar = nem paga, nem cancelada (cancelada = reserva cancelada, sem
  // serviço prestado → não gera repasse).
  const totalPending = rows
    .filter((c) => c.payout_status !== 'paid' && c.payout_status !== 'cancelled')
    .reduce((s, c) => s + Number(c.commission_amount || 0), 0)

  function copyText(id, text) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(id)
      setTimeout(() => setCopied(null), 1500)
    }).catch(() => {})
  }

  const PIX_LABEL = { cpf: 'CPF', phone: 'Celular', email: 'E-mail', random: 'Aleatória' }

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">
      {/* Taxa de comissão */}
      <Card>
        <CardBody className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-gray-300">
            <Percent size={16} className="text-orange-400" />
            <p className="font-semibold">Taxa de comissão dos afiliados</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number" min="0" max="100" step="0.5"
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="w-24 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-orange-500"
            />
            <span className="text-sm text-gray-400">%</span>
            <Button
              size="sm"
              disabled={savePct.isPending || pct === '' || String(currentPct) === String(pct)}
              onClick={() => savePct.mutate()}
            >
              {pctSaved ? 'Salvo ✓' : savePct.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </div>
          <p className="text-xs text-gray-500 basis-full">
            Vale para as PRÓXIMAS reservas pagas — comissões já geradas não mudam.
            O app do turista mostra a taxa vigente automaticamente.
          </p>
        </CardBody>
      </Card>

      {/* Filtro + resumo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {[['pending', 'Pendentes'], ['paid', 'Pagas'], ['cancelled', 'Canceladas'], ['all', 'Todas']].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setStatus(id)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                status === id ? 'bg-orange-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {status !== 'paid' && status !== 'cancelled' && rows.length > 0 && (
          <p className="text-sm text-gray-400">
            A repassar: <span className="font-bold text-orange-400">{fmtBRL(totalPending)}</span>
          </p>
        )}
      </div>

      {payMut.isError && <p role="alert" className="rounded-lg border border-red-800 bg-red-900/30 px-3 py-2 text-sm text-red-300">{payMut.error?.message || 'Não foi possível marcar como pago. Tente de novo.'}</p>}
      {isError ? (
        <Card><CardBody className="py-10 text-center text-sm text-gray-400">Não foi possível carregar as comissões. Confira a internet e abra de novo.</CardBody></Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardBody className="py-14 text-center">
            <Megaphone size={32} className="mx-auto text-gray-600 mb-3" />
            <p className="text-gray-400 font-medium">
              {status === 'pending' ? 'Nenhuma comissão pendente 🎉'
                : status === 'cancelled' ? 'Nenhuma comissão cancelada.'
                : 'Nenhuma comissão encontrada.'}
            </p>
            <p className="text-gray-500 text-sm mt-1">
              Comissões nascem quando uma reserva indicada por um afiliado é paga.
            </p>
          </CardBody>
        </Card>
      ) : (
        <Card>
          {/* Celular: cards (a tabela fica para o PC, logo abaixo). */}
          <div className="md:hidden p-3 space-y-2">
            {rows.map((c) => (
              <div key={c.id} className="p-3 rounded-xl bg-gray-900/40 border border-gray-700/60 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-gray-100 truncate min-w-0">{c.affiliate?.full_name || '—'}</p>
                  <Badge value={c.payout_status || 'pending'} />
                </div>
                {c.affiliate?.affiliate_pix_key ? (
                  <button onClick={() => copyText(c.id, c.affiliate.affiliate_pix_key)} className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-mono max-w-full">
                    {copied === c.id ? <Check size={11} /> : <Copy size={11} />}
                    <span className="truncate">{c.affiliate.affiliate_pix_key}</span>
                    <span className="text-[10px] text-gray-500 uppercase border border-gray-700 rounded px-1 shrink-0">{PIX_LABEL[c.affiliate.affiliate_pix_key_type] || 'PIX'}</span>
                  </button>
                ) : (
                  <button onClick={() => copyText(c.id, `${c.affiliate?.full_name || ''} · ${c.affiliate?.email || ''} · ${c.affiliate?.phone || ''}`.trim())} className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 text-left max-w-full">
                    {copied === c.id ? <Check size={11} /> : <Copy size={11} />}
                    <span className="truncate">⚠ sem chave PIX · {c.affiliate?.email || c.affiliate?.phone || 'sem contato'}</span>
                  </button>
                )}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="text-gray-300 truncate">{c.bookings?.booking_code || '—'} · {c.bookings?.service_type === 'transfer' ? 'Translado' : 'Passeio'}</p>
                    <p className="text-gray-500">{c.payout_status === 'paid' ? `Pago em ${fmtDia(c.payout_paid_at)}` : c.payout_status === 'cancelled' ? 'Reserva cancelada' : `Repasse até ${fmtDia(c.payout_due_date)}`}</p>
                    {c.bookings?.service_date && <p className={aindaVem(c) ? 'text-amber-400' : 'text-gray-500'}>{aindaVem(c) ? 'Serviço só em ' : 'Serviço em '}{fmtDia(c.bookings.service_date)}</p>}
                  </div>
                  <p className="font-bold text-orange-400 shrink-0">{fmtBRL(c.commission_amount)} <span className="text-gray-500 font-normal">({Number(c.commission_percent)}%)</span></p>
                </div>
                {c.payout_status !== 'paid' && c.payout_status !== 'cancelled' && (
                  <Button size="sm" className="w-full" disabled={payMut.isPending}
                    onClick={() => marcarPago(c)}>
                    Marcar pago
                  </Button>
                )}
              </div>
            ))}
          </div>
          {/* PC: tabela compacta. */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-400 border-b border-gray-800">
                  <th className="px-4 py-3 font-semibold">Afiliado</th>
                  <th className="px-4 py-3 font-semibold">Reserva</th>
                  <th className="px-4 py-3 font-semibold">Comissão</th>
                  <th className="px-4 py-3 font-semibold">{status === 'paid' ? 'Pago em' : 'Repasse até'}</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-800/40">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-gray-100">{c.affiliate?.full_name || '—'}</p>
                      {c.affiliate?.affiliate_pix_key ? (
                        <button
                          onClick={() => copyText(c.id, c.affiliate.affiliate_pix_key)}
                          title="Copiar chave PIX"
                          className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-mono"
                        >
                          {copied === c.id ? <Check size={11} /> : <Copy size={11} />}
                          {c.affiliate.affiliate_pix_key}
                          <span className="text-[10px] text-gray-500 uppercase border border-gray-700 rounded px-1 ml-0.5">
                            {PIX_LABEL[c.affiliate.affiliate_pix_key_type] || 'PIX'}
                          </span>
                        </button>
                      ) : (
                        <button
                          onClick={() => copyText(c.id, `${c.affiliate?.full_name || ''} · ${c.affiliate?.email || ''} · ${c.affiliate?.phone || ''}`.trim())}
                          title="Sem chave PIX cadastrada — copiar contato"
                          className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1"
                        >
                          {copied === c.id ? <Check size={11} /> : <Copy size={11} />}
                          ⚠ sem chave PIX · {c.affiliate?.email || c.affiliate?.phone || 'sem contato'}
                        </button>
                      )}
                      {c.affiliate?.affiliate_code && (
                        <p className="text-[11px] text-gray-500 tracking-wider">{c.affiliate.affiliate_code}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-gray-200">{c.bookings?.booking_code || '—'}</p>
                      <p className="text-xs text-gray-500">
                        {c.bookings?.service_type === 'transfer' ? 'Translado' : 'Passeio'} · {fmtBRL(c.bookings?.total_amount)}
                      </p>
                      {c.bookings?.service_date && <p className={'text-xs ' + (aindaVem(c) ? 'text-amber-400' : 'text-gray-500')}>{aindaVem(c) ? 'Serviço só em ' : 'Serviço em '}{fmtDia(c.bookings.service_date)}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-orange-400">{fmtBRL(c.commission_amount)}</p>
                      <p className="text-xs text-gray-500">{Number(c.commission_percent)}%</p>
                    </td>
                    <td className="px-4 py-3 text-gray-300">
                      {c.payout_status === 'paid' ? fmtDia(c.payout_paid_at) : c.payout_status === 'cancelled' ? '—' : fmtDia(c.payout_due_date)}
                      {status === 'all' && c.payout_status === 'paid' && <p className="text-xs text-gray-500">data do PIX</p>}
                    </td>
                    <td className="px-4 py-3">
                      {/* O Badge recebe `value` (não variant/children) — com
                          variant a coluna renderizava VAZIA. */}
                      <Badge value={c.payout_status || 'pending'} />
                      {c.payout_status === 'cancelled' && (
                        <p className="text-[11px] text-gray-500 mt-1">reserva cancelada</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {/* Cancelada = serviço não realizado: não há repasse a fazer. */}
                      {c.payout_status !== 'paid' && c.payout_status !== 'cancelled' && (
                        <Button
                          size="sm"
                          disabled={payMut.isPending}
                          onClick={() => marcarPago(c)}
                        >
                          Marcar pago
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
