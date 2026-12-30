import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { TrendingUp, DollarSign, CreditCard, Store, Users } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import UserIdentity from '../components/UserIdentity'
import { BotaoPlanilha, CardDasAgencias, CardMensalidades, CardPorAgencia, SeletorMes } from '../components/financeiro/Fechamento'
import { contaDoGanho, mesAtual, nomeDoMes, planilhaDoPeriodo, pontosDoGrafico, porAgencia } from '../lib/financeiro'
import { entregarXlsx } from '../lib/xlsx'

const fmt = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Eixo Y legível em qualquer magnitude: abaixo de mil mostra o valor real
// (R$122), senão "k"/"M". Antes `(v/1000).toFixed(0)` zerava tudo em "0k".
const fmtEixo = (v) => {
  const n = Number(v) || 0, a = Math.abs(n)
  if (a >= 1e6) return `R$ ${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (a >= 1e3) return `R$ ${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`
  return `R$ ${Math.round(n)}`
}

// Cores por gateway (pedido do negócio: Pagar.me VERDE, Mercado Pago AZUL).
// Chaves canônicas iguais às do backend (/financial-daily → gateways[].key).
const GW_META = {
  pagarme:      { label: 'Pagar.me',     color: '#34d399' }, // verde
  mercado_pago: { label: 'Mercado Pago', color: '#38bdf8' }, // azul
  manual:       { label: 'Manual',       color: '#a78bfa' }, // roxo
  mensalidade:  { label: 'Mensalidades', color: '#f472b6' }, // rosa
  outros:       { label: 'Outros',       color: '#fbbf24' }, // âmbar
}
const GW_FALLBACK = ['#22d3ee', '#a3e635', '#fb923c'] // extras p/ gateways novos
const gwColor = (key, i = 0) => GW_META[key]?.color || GW_FALLBACK[i % GW_FALLBACK.length]
const gwLabel = (key, fallback) => GW_META[key]?.label || fallback || key

// Data curta (dd/MM) para a planilha de reservas. ISO vazio → "—".
const fmtData = (iso) => {
  if (!iso) return '—'
  try { return format(parseISO(iso), 'dd/MM', { locale: ptBR }) } catch { return '—' }
}

const PERIODS = [
  { value: 'day',   label: 'Hoje'      },
  { value: 'week',  label: 'Semana'    },
  { value: 'month', label: 'Mês'       },
  { value: 'year',  label: 'Ano'       },
]

const DAYS_BY_PERIOD = { day: 1, week: 7, month: 30, year: 365 }

function KpiCard({ icon: Icon, label, value, subValue, subLabel, color = 'text-gray-300' }) {
  return (
    <Card className="min-w-0 p-3 sm:p-5">
      <div className="mb-3 flex items-start gap-2 sm:gap-3">
        <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gray-900 flex items-center justify-center ${color} flex-shrink-0`}>
          <Icon size={16} />
        </div>
        <p className="min-w-0 text-[11px] tracking-normal sm:text-xs sm:tracking-wide text-gray-500 font-medium uppercase pt-1">{label}</p>
      </div>
      <p className={`text-lg font-bold tabular-nums sm:text-2xl ${color}`}>{value}</p>
      {subValue && (
        <p className="text-xs text-gray-600 mt-1">{subLabel}: {subValue}</p>
      )}
    </Card>
  )
}

const TooltipDark = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  // Esconde as séries zeradas do dia (gateway sem recebimento) para não poluir;
  // com mais de uma série, mostra o total do dia embaixo.
  const shown = payload.filter((p) => Number(p.value))
  const total = payload.reduce((s, p) => s + (Number(p.value) || 0), 0)
  return (
    <div className="bg-gray-900 border border-gray-700 rounded-xl shadow-xl px-4 py-3 text-sm">
      <p className="text-gray-400 mb-1">{label}</p>
      {(shown.length ? shown : payload).map((p) => (
        <p key={p.name} style={{ color: p.color }} className="font-semibold">
          {p.name}: {fmt(p.value)}
        </p>
      ))}
      {payload.length > 1 && (
        <p className="text-gray-100 font-bold mt-1 pt-1 border-t border-gray-700/70">
          Total: {fmt(total)}
        </p>
      )}
    </div>
  )
}

export default function Financeiro() {
  const [period, setPeriod] = useState('month')
  const [mes, setMes] = useState(mesAtual)
  const doMes = period === 'month' ? { mes } : {}
  const passado = period === 'month' && mes < mesAtual()

  // Conciliação da taxa REAL da Pagar.me (via payables). Dry-run primeiro.
  const [recon, setRecon]         = useState(null)
  const [reconBusy, setReconBusy] = useState(false)
  const [reconErr, setReconErr]   = useState('')
  async function rodarReconciliacao(apply) {
    setReconBusy(true); setReconErr('')
    try {
      const r = await api.reconcilePagarmeFees({ days: DAYS_BY_PERIOD[period], apply })
      setRecon(r)
    } catch (e) {
      setReconErr(e?.message || 'Falha na conciliação.')
    } finally {
      setReconBusy(false)
    }
  }

  // Flag de conciliação automática diária (aplicar). Desligada por padrão.
  const qc = useQueryClient()
  const { data: settings = [] } = useQuery({ queryKey: ['admin-settings'], queryFn: () => api.getSettings() })
  const autoOn = (settings || []).find((s) => s.setting_key === 'payment_pagarme_fee_autoreconcile')?.setting_value === 'true'
  const [autoBusy, setAutoBusy] = useState(false)
  async function toggleAuto(checked) {
    setAutoBusy(true)
    try {
      await api.updateSetting('payment_pagarme_fee_autoreconcile', { setting_value: checked ? 'true' : 'false', value_type: 'boolean' })
      qc.invalidateQueries({ queryKey: ['admin-settings'] })
    } finally { setAutoBusy(false) }
  }

  const { data: summary, isLoading: l1, isError: e1, isPlaceholderData: p1, refetch: r1 } = useQuery({
    queryKey: ['financial-summary', period, doMes.mes],
    queryFn:  () => api.getFinancial({ period, ...doMes }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000, // reserva paga com a tela aberta entra sozinha
  })

  const { data: dailyResp, isLoading: l2, isError: e2, isPlaceholderData: p2, refetch: r2 } = useQuery({
    queryKey: ['financial-daily', period, doMes.mes],
    queryFn:  () => api.getFinancialDaily({ days: DAYS_BY_PERIOD[period], period, ...doMes }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  // A API devolve { series, gateways }. As guardas mantêm a tela de pé na janela
  // entre o deploy do front e o da API (a resposta antiga era um array simples).
  const lidos    = Array.isArray(dailyResp?.series)   ? dailyResp.series   : []
  const porMes   = Boolean(summary?.periodo) && period === 'year'
  const series   = summary?.periodo && lidos.length ? pontosDoGrafico(summary.periodo, period, lidos) : lidos
  const gateways = Array.isArray(dailyResp?.gateways) ? dailyResp.gateways : []

  // Planilha por reserva (bruto / comissão / o que fica para o Turiva).
  const { data: reservas, isLoading: l3, isError: e3, isPlaceholderData: p3, refetch: r3 } = useQuery({
    queryKey: ['financial-bookings', period, doMes.mes],
    queryFn:  () => api.getFinancialBookings({ period, ...doMes }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const bookings = reservas || []
  const totBruto    = bookings.reduce((s, b) => s + Number(b.bruto    || 0), 0)
  const totComissao = bookings.reduce((s, b) => s + Number(b.comissao || 0), 0)
  const totTuriva   = bookings.reduce((s, b) => s + Number(b.turiva   || 0), 0)

  // GANHO DO TURIVA por dia, UMA SÉRIE POR GATEWAY (Pagar.me verde, MP azul…),
  // para separar os recebimentos por gateway. Cada ponto: a data formatada + o
  // valor de cada gateway (0 onde não houve, para as linhas não terem buracos).
  const chartData = series.map((d) => {
    const o = {
      date: (() => {
        try { return format(parseISO(d.date), porMes ? 'MMM' : 'd MMM', { locale: ptBR }) } catch { return d.date }
      })(),
    }
    for (const g of gateways) o[g.key] = Number(d[g.key]) || 0
    return o
  })

  if (l1 || l2 || l3) return <PageSpinner />

  // Sem resposta não é R$ 0,00: num fechamento, zero seria lido como resultado.
  if ((e1 && !summary) || (e2 && !dailyResp) || (e3 && !reservas)) return (
    <Card className="p-6 text-center">
      <p role="alert" className="text-sm text-gray-300">Não foi possível carregar o financeiro.</p>
      <button type="button" onClick={() => { r1(); r2(); r3(); if (passado) setMes(mesAtual()) }} className="mt-3 h-10 rounded-lg bg-brand px-4 text-sm font-semibold text-white">Tentar de novo</button>
    </Card>
  )

  // O servidor diz qual período respondeu. Enquanto ele não for atualizado, a tela
  // fica como antes: sem escolher o mês e sem as partes novas.
  const novo = !!summary?.periodo
  const trocando = p1 || p2 || p3
  const mens = novo ? summary.mensalidades : null
  const ganho = summary?.ganho_total ?? summary?.resultado_plataforma
  const agencias = novo ? porAgencia(bookings, mens?.pagamentos, summary) : null
  const titulo = period === 'month' ? nomeDoMes(mes) : PERIODS.find((p) => p.value === period).label
  const taxas = Number(summary?.taxas || 0) + Number(mens?.taxas || 0)
  const baixar = () => entregarXlsx(`turiva-financeiro-${period === 'month' ? mes : `${period}-${new Date().toLocaleDateString('en-CA')}`}`,
    planilhaDoPeriodo({ titulo: passado || period !== 'month' ? titulo : `${titulo} (até ${new Date().toLocaleDateString('pt-BR')})`, resumo: summary, reservas: bookings }))

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      {/* Period selector */}
      <div className="flex gap-1 bg-gray-800 p-1 rounded-xl w-fit">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            onClick={() => setPeriod(p.value)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              period === p.value ? 'bg-gray-700 text-gray-100 shadow-sm' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {novo && period === 'month' && <SeletorMes mes={mes} onChange={setMes} />}
      </div>
      {novo && <BotaoPlanilha onClick={baixar} disabled={trocando || summary.leitura_incompleta} />}
      </div>
      {summary?.leitura_incompleta && <p role="alert" className="rounded-xl bg-amber-900/30 p-3 text-sm text-amber-200">Uma parte dos valores não carregou, então o total pode estar menor. <button type="button" onClick={() => { r1(); r2(); r3() }} className="font-semibold underline">Atualizar</button></p>}

      <div className={`space-y-5 transition-opacity ${trocando ? 'opacity-40' : ''}`} aria-busy={trocando}>
      {/* HERÓI: o GANHO DO TURIVA — a fatia que fica para a plataforma, já sem a
          taxa de gateway e os afiliados. É a única métrica em destaque; o resto
          da tela só explica como se chega nela. Bruto e repasse ao operador
          saíram de vez: não são dinheiro do Turiva e só confundiam a leitura. */}
      <Card className="p-5 border border-green-500/20 bg-green-500/5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-500/15 flex items-center justify-center text-green-400 shrink-0">
              <TrendingUp size={20} />
            </div>
            <div>
              <p className="text-xs text-gray-400 font-medium uppercase tracking-wide">Ganho do Turiva{period === 'month' && novo ? ` · ${nomeDoMes(mes)}` : ''}</p>
              <p className="text-[32px] leading-none font-extrabold text-green-400 mt-1.5">
                {summary?.dados_incompletos ? '—' : fmt(ganho)}
              </p>
              <p className="text-[12px] text-gray-500 mt-1.5">
                {summary?.dados_incompletos
                  ? 'Período anterior ao registro de comissões — ganho indisponível.'
                  : mens ? `Serviços ${fmt(summary.resultado_plataforma)} + mensalidades ${fmt(mens.recebido - mens.taxas)}, já sem as taxas e os afiliados.`
                  : 'Sua fatia: a comissão já descontadas a taxa de gateway e a comissão de afiliados.'}
              </p>
            </div>
          </div>
          {summary?.margem_percent != null && (
            <span className="text-sm font-bold text-green-400 bg-green-500/10 px-3 py-1.5 rounded-full">
              Margem {mens ? 'dos serviços ' : ''}{summary.margem_percent}%
            </span>
          )}
        </div>
      </Card>

      {/* Reservas por sinal: o que entrou aqui e o que o cliente paga lá na hora. */}
      {!novo && (summary?.sinais_recebidos > 0 || summary?.saldo_embarque > 0) && (
        <div className="grid grid-cols-2 gap-4">
          <KpiCard icon={CreditCard} label="Sinais recebidos"  value={fmt(summary.sinais_recebidos)} color="text-green-400" />
          <KpiCard icon={Users}      label="Saldo no embarque" value={fmt(summary.saldo_embarque)}   color="text-gray-300"  />
        </div>
      )}

      {/* Como se chega no ganho: a comissão (entra) menos as duas deduções que
          saem. São exatamente as linhas do "Detalhamento" abaixo, em destaque. */}
      <div className={`grid gap-3 sm:gap-4 ${mens ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'}`}>
        <KpiCard icon={DollarSign} label={mens ? 'Comissões' : 'Comissão (sua fatia)'} value={fmt(summary?.comissoes_plataforma)} color="text-brand"      />
        {mens && <KpiCard icon={Store} label="Mensalidades" value={fmt(mens.recebido)} color="text-pink-400" />}
        <KpiCard icon={CreditCard} label={mens ? '(-) Taxas' : '(-) Taxa de gateway'}  value={fmt(taxas)}  color="text-orange-400" />
        <KpiCard icon={Users}      label="(-) Afiliados"        value={fmt(summary?.comissoes_afiliados)}  color="text-sky-400"    />
      </div>

      {novo && <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <CardMensalidades dados={mens} hoje={passado ? null : summary.mensalidades_hoje} doMes={period === 'month'} />
        <CardDasAgencias resumo={summary} />
      </div>}
      {agencias && <CardPorAgencia dados={agencias} />}

      {/* Gráfico: o ganho do Turiva dia a dia, UMA LINHA POR GATEWAY (Pagar.me
          verde, Mercado Pago azul…), para separar os recebimentos por gateway. */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-300">{novo ? `Ganho do Turiva por ${porMes ? 'mês' : 'dia'}` : 'Ganho do Turiva por dia · por gateway'}</h2>
            {!mens && summary?.margem_percent != null && (
              <span className="text-xs font-medium text-green-400 bg-green-900/30 px-2 py-1 rounded-full">
                Margem {summary.margem_percent}%
              </span>
            )}
          </div>
        </CardHeader>
        <CardBody>
          {chartData.length === 0 || gateways.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-gray-600 text-sm">Sem dados</div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false}
                  tickFormatter={fmtEixo} />
                <Tooltip content={<TooltipDark />} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {/* Uma Area por gateway. Dots visíveis porque com poucas reservas
                    cada série tem 1–2 pontos; sem dot um ponto isolado some. */}
                {gateways.map((g, i) => {
                  const c = gwColor(g.key, i)
                  return (
                    <Area key={g.key} type="monotone" dataKey={g.key} name={gwLabel(g.key, g.label)}
                      stroke={c} strokeWidth={2} fill={c} fillOpacity={0.12}
                      dot={chartData.length > 15 ? false : { r: 3, fill: c, strokeWidth: 0 }} activeDot={{ r: 5, fill: c }} />
                  )
                })}
              </AreaChart>
            </ResponsiveContainer>
          )}
          {gateways.length > 0 && (
            <p className="mt-3 text-[11px] text-gray-600">
              Cada linha é o ganho do Turiva por onde o dinheiro entrou, já sem as taxas e os afiliados.{gateways.some((g) => g.key === 'mensalidade') ? ' As mensalidades das agências têm linha própria.' : ''}
            </p>
          )}
        </CardBody>
      </Card>

      {/* Receita por gateway — do bruto ao que fica para a plataforma, por meio
          de pagamento. Diferente do operador: aqui a dedução é o REPASSE AO
          OPERADOR e o resultado é a "Comissão Turiva". Sem gráfico de coluna. */}
      {Array.isArray(summary?.by_gateway) && summary.by_gateway.length > 0 && (
        <Card>
          <CardHeader><h2 className="text-sm font-semibold text-gray-300">Receita por gateway</h2></CardHeader>
          <CardBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {summary.by_gateway.map((g) => (
                <div key={g.gateway} className="rounded-xl border border-gray-700/50 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-gray-200">{g.label}</span>
                    <span className="text-[11px] text-gray-500 uppercase tracking-wide">{g.gateway}</span>
                  </div>
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-gray-500">Bruto</span><span className="text-gray-100 font-semibold">{fmt(g.bruto)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">(-) Taxa gateway</span><span className="text-red-400">- {fmt(g.taxas)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">(-) Valor operador</span><span className="text-red-400">- {fmt(g.operador)}</span></div>
                    <div className="flex justify-between border-t border-gray-700/50 pt-2"><span className="text-gray-400 font-medium">Comissão Turiva</span><span className="text-green-400 font-bold">{fmt(g.comissao - g.taxas)}</span></div>
                  </dl>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-gray-500">Inclui passeios e estacionamento. "Comissão Turiva" é o que fica para a plataforma após a taxa de gateway e o repasse ao operador.</p>
          </CardBody>
        </Card>
      )}

      {/* Planilha por RESERVA — o detalhe que o usuário pediu, no modelo do
          ranking do dashboard: cada reserva com bruto, comissão e o que fica
          para o Turiva, fácil de acompanhar linha a linha. */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-sm font-semibold text-gray-300">Reservas — detalhamento</h2>
            <p className="text-[12px] text-gray-500 mt-0.5">Cada reserva do período: do bruto pago pelo cliente ao que fica para o Turiva.</p>
          </div>
        </CardHeader>
        <CardBody>
          {bookings.length === 0 ? (
            <div className="h-24 flex items-center justify-center text-gray-600 text-sm">Nenhuma reserva no período</div>
          ) : (
            <>
              {/* Mobile (PWA): cards — a planilha com colunas fica para o desktop. */}
              <div className="md:hidden space-y-2">
                {bookings.map((b) => (
                  <div key={b.booking_id} className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-gray-400">{b.booking_code}</span>
                      <span className="text-[11px] text-gray-500">{fmtData(b.data)} · {b.forma_pagamento}</span>
                    </div>
                    <div className="mt-1.5"><UserIdentity name={b.operador} userType={b.operador_user_type} photo={b.operador_photo} size={24} nameClass="text-gray-200" /></div>
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
                      <div><dt className="text-[10px] uppercase tracking-wide text-gray-600">Bruto</dt><dd className="text-sm text-gray-300 tabular-nums">{fmt(b.bruto)}</dd></div>
                      <div><dt className="text-[10px] uppercase tracking-wide text-gray-600">Comissão</dt><dd className="text-sm text-brand tabular-nums">{fmt(b.comissao)}</dd></div>
                      <div><dt className="text-[10px] uppercase tracking-wide text-gray-600">Turiva</dt><dd className="text-sm text-green-400 font-semibold tabular-nums">{fmt(b.turiva)}</dd></div>
                    </dl>
                    {b.saldo > 0 && <p className="mt-2 text-[11px] text-gray-500">Sinal {fmt(b.sinal)} · saldo {b.service_type === 'rental' ? 'na entrega' : 'no embarque'} {fmt(b.saldo)}</p>}
                    {b.sem_comissao && <p className="mt-1 text-[11px] font-semibold text-emerald-400">Vendida na loja da agência, sem comissão</p>}
                  </div>
                ))}
                <div className="rounded-xl border-2 border-gray-700 bg-gray-900/60 p-3">
                  <p className="text-xs font-bold text-gray-400 mb-1.5">Total · {bookings.length} reserva{bookings.length !== 1 ? 's' : ''}</p>
                  <dl className="grid grid-cols-3 gap-2 text-center">
                    <div><dt className="text-[10px] uppercase tracking-wide text-gray-600">Bruto</dt><dd className="text-sm font-bold text-gray-200 tabular-nums">{fmt(totBruto)}</dd></div>
                    <div><dt className="text-[10px] uppercase tracking-wide text-gray-600">Comissão</dt><dd className="text-sm font-bold text-brand tabular-nums">{fmt(totComissao)}</dd></div>
                    <div><dt className="text-[10px] uppercase tracking-wide text-gray-600">Turiva</dt><dd className="text-sm font-bold text-green-400 tabular-nums">{fmt(totTuriva)}</dd></div>
                  </dl>
                </div>
              </div>

              {/* Desktop: planilha com colunas alinhadas + linha de total. */}
              <div className="hidden md:block overflow-x-auto -mx-1">
                <table className="w-full text-sm min-w-[680px]">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-gray-500 border-b border-gray-700/50">
                      <th className="text-left font-medium py-2 pr-3">Reserva</th>
                      <th className="text-left font-medium py-2 px-3">Data</th>
                      <th className="text-left font-medium py-2 px-3">Pagamento</th>
                      <th className="text-left font-medium py-2 px-3">Operador</th>
                      <th className="text-right font-medium py-2 px-3">Bruto</th>
                      <th className="text-right font-medium py-2 px-3">Comissão</th>
                      <th className="text-right font-medium py-2 pl-3">Turiva</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b.booking_id} className="border-b border-gray-800 last:border-0">
                        <td className="py-2.5 pr-3 font-mono text-xs text-gray-400 whitespace-nowrap">{b.booking_code}</td>
                        <td className="py-2.5 px-3 text-gray-300 whitespace-nowrap tabular-nums">{fmtData(b.data)}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-gray-800 text-gray-300 text-xs">{b.forma_pagamento}</span>
                        </td>
                        <td className="py-2.5 px-3"><UserIdentity name={b.operador} userType={b.operador_user_type} photo={b.operador_photo} size={26} nameClass="text-gray-200" /></td>
                        <td className="py-2.5 px-3 text-right text-gray-300 tabular-nums">{fmt(b.bruto)}
                          {b.saldo > 0 && <span className="block text-[11px] text-gray-500 whitespace-nowrap">sinal {fmt(b.sinal)} · {b.service_type === 'rental' ? 'entrega' : 'embarque'} {fmt(b.saldo)}</span>}</td>
                        <td className="py-2.5 px-3 text-right text-brand tabular-nums">{fmt(b.comissao)}{b.sem_comissao && <span className="block text-[11px] text-emerald-400 whitespace-nowrap">loja própria, plano Completo</span>}</td>
                        <td className="py-2.5 pl-3 text-right text-green-400 font-semibold tabular-nums">{fmt(b.turiva)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-700 font-bold">
                      <td className="py-2.5 pr-3 text-gray-400" colSpan={4}>
                        Total · {bookings.length} reserva{bookings.length !== 1 ? 's' : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-200 tabular-nums">{fmt(totBruto)}</td>
                      <td className="py-2.5 px-3 text-right text-brand tabular-nums">{fmt(totComissao)}</td>
                      <td className="py-2.5 pl-3 text-right text-green-400 tabular-nums">{fmt(totTuriva)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
          <p className="mt-3 text-[11px] text-gray-600">
            "Turiva" = comissão da reserva menos a taxa de gateway e os afiliados dela. O estacionamento entra no ganho total do topo, mas não aparece aqui por não ser uma reserva com operador.
          </p>
        </CardBody>
      </Card>

      {/* Detalhamento = o P&L do Turiva: comissão − gateway − afiliados = ganho.
          Só dinheiro do Turiva; o repasse ao operador NÃO entra nesta conta. */}
      <Card>
        <CardHeader><h2 className="text-sm font-semibold text-gray-300">Como se chega no ganho do Turiva</h2></CardHeader>
        <CardBody>
          <dl className="space-y-3">
            {[
              ...contaDoGanho(summary || {}).map(([label, v]) => label.startsWith('(-)')
                ? { label, value: `- ${fmt(Math.abs(v))}`, cls: 'text-red-400' } : { label, value: Number(v) || 0, cls: 'text-gray-100 font-bold' }),
              { label: '= Ganho do Turiva',
                value: summary?.dados_incompletos ? '—' : ganho,
                cls: 'text-green-400 font-bold text-base' },
            ].map((r) => (
              <div key={r.label} className="flex justify-between text-sm border-b border-gray-700/50 pb-3 last:border-0 last:pb-0">
                <span className="text-gray-500">{r.label}</span>
                <span className={r.cls}>{typeof r.value === 'number' ? fmt(r.value) : r.value}</span>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[11px] text-gray-600">
            O faturamento bruto e o repasse aos operadores ficam fora: não são receita do Turiva. A reserva entra na data em que o cliente pagou; cancelada depois, sai do mês.
            {summary?.vendas_sem_comissao > 0 && ` No período, ${fmt(summary.vendas_sem_comissao)} foram vendidos nas lojas de agências do plano Completo, sem comissão${summary.taxas_agencias > 0 ? `; a taxa do Mercado Pago dessas vendas (${fmt(summary.taxas_agencias)}) sai da parte delas` : ''}.`}
          </p>
        </CardBody>
      </Card>

      {/* Ferramenta de manutenção: concilia a taxa real da Pagar.me (payables)
          contra o razão — mexe na "Taxa de gateway" e, logo, no ganho. Fica no
          rodapé porque é operação pontual, não um número de leitura diária. */}
      <Card>
        <CardHeader><h2 className="text-sm font-semibold text-gray-300">Conciliar taxa real — Pagar.me</h2></CardHeader>
        <CardBody>
          <p className="text-xs text-gray-500 mb-3">
            Puxa a taxa real (MDR + antecipação) dos recebíveis da Pagar.me e compara com o razão. Experimental:
            rode a <b>prévia</b> e confira contra o painel da Pagar.me antes de <b>aplicar</b>. Período: {DAYS_BY_PERIOD[period]} dias.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => rodarReconciliacao(false)} disabled={reconBusy}
              className="text-sm font-semibold px-4 py-2 rounded-lg bg-gray-800 text-gray-100 border border-gray-700 disabled:opacity-50">
              {reconBusy ? 'Processando…' : 'Prévia (dry-run)'}
            </button>
            <button onClick={() => rodarReconciliacao(true)} disabled={reconBusy || !recon || !recon.divergencias}
              className="text-sm font-semibold px-4 py-2 rounded-lg bg-brand text-white disabled:opacity-40">
              Aplicar ajustes
            </button>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-gray-400 select-none">
            <input type="checkbox" checked={autoOn} disabled={autoBusy}
              onChange={(e) => toggleAuto(e.target.checked)} className="accent-brand" />
            Aplicar automaticamente todo dia (conciliação diária às ~5h). Ligue só depois de validar a prévia.
          </label>
          {reconErr && <p className="mt-3 text-sm text-red-400">{reconErr}</p>}
          {recon && (
            <div className="mt-4 text-sm text-gray-300 space-y-1">
              <p>{recon.dry_run ? 'Prévia' : 'Aplicado'} · {recon.pagamentos_analisados} pagamentos analisados · <b>{recon.divergencias}</b> divergência(s){recon.grupos_ignorados?.length ? ` · ${recon.grupos_ignorados.length} de grupo (manual)` : ''}</p>
              {!recon.dry_run && <p className="text-green-400">Atualizados: {recon.atualizados} · ajuste total de taxa: {fmt(recon.ajuste_total_taxa)}</p>}
              {recon.itens?.length > 0 && (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-gray-500"><tr>
                      <th className="text-left py-1 pr-3">Reserva</th>
                      <th className="text-right py-1 px-3">Taxa atual</th>
                      <th className="text-right py-1 px-3">Taxa real</th>
                      <th className="text-right py-1 pl-3">Diferença</th>
                    </tr></thead>
                    <tbody>
                      {recon.itens.map((it) => (
                        <tr key={it.payment_id} className="border-t border-gray-800">
                          <td className="py-1 pr-3 text-gray-400">{it.booking_id?.slice(0, 8)}</td>
                          <td className="py-1 px-3 text-right">{fmt(it.taxa_atual)}</td>
                          <td className="py-1 px-3 text-right text-gray-100">{fmt(it.taxa_real)}</td>
                          <td className={`py-1 pl-3 text-right ${it.diferenca >= 0 ? 'text-red-400' : 'text-green-400'}`}>{it.diferenca >= 0 ? '+' : ''}{fmt(it.diferenca)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {recon.aviso && <p className="text-[11px] text-gray-500 mt-2">{recon.aviso}</p>}
            </div>
          )}
        </CardBody>
      </Card>
      </div>
    </div>
  )
}
