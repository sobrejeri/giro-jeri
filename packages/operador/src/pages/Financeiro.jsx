import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Legend,
} from 'recharts'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { TrendingUp, DollarSign, CreditCard, AlertCircle, Wallet, Eye, EyeOff } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import MeusRecebimentos from '../components/MeusRecebimentos'
import RepassesMotoristas from '../components/RepassesMotoristas'
import RepassesCooperativa from '../components/repasses/RepassesCooperativa'
import { useAuth } from '../contexts/AuthContext'

const fmt = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// Eixo Y legível em qualquer magnitude: abaixo de mil mostra o valor real
// (R$122), senão "k"/"M". Antes `(v/1000).toFixed(0)` zerava tudo em "R$ 0k".
const fmtEixo = (v) => {
  const n = Number(v) || 0, a = Math.abs(n)
  if (a >= 1e6) return `R$ ${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (a >= 1e3) return `R$ ${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`
  return `R$ ${Math.round(n)}`
}

// Cores por gateway (pedido do negócio: Pagar.me VERDE, Mercado Pago AZUL).
// Tons mais escuros que no admin porque aqui o tema é claro (fundo branco).
// Chaves canônicas iguais às do backend (/financial-daily → gateways[].key).
const GW_META = {
  pagarme:      { label: 'Pagar.me',     color: '#16a34a' }, // verde
  mercado_pago: { label: 'Mercado Pago', color: '#2563eb' }, // azul
  manual:       { label: 'Manual',       color: '#7c3aed' }, // roxo
  outros:       { label: 'Outros',       color: '#d97706' }, // âmbar
}
const GW_FALLBACK = ['#db2777', '#0891b2', '#65a30d', '#ea580c'] // extras p/ gateways novos
const gwColor = (key, i = 0) => GW_META[key]?.color || GW_FALLBACK[i % GW_FALLBACK.length]
const gwLabel = (key, fallback) => GW_META[key]?.label || fallback || key

const PERIODS = [
  { value: 'day',   label: 'Hoje'      },
  { value: 'week',  label: 'Semana'    },
  { value: 'month', label: 'Mês'       },
  { value: 'year',  label: 'Este ano'  },
]

// Quantos dias para trás desde o começo do período escolhido (0 = só hoje). Antes
// eram 1, 7, 30 e 365 fixos: o gráfico de "Hoje" trazia ontem e o de "Mês" pegava
// o mês passado, sem bater com o valor do topo.
const diasDoPeriodo = (p, d = new Date()) => ({
  day: 0, week: d.getDay(), month: d.getDate() - 1,
  year: Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 1)) / 86400000),
}[p])

function KpiCard({ icon: Icon, label, value, color = 'text-gray-700' }) {
  return (
    <Card className="flex items-center gap-4 p-5">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center bg-gray-50 ${color}`}>
        <Icon size={20} />
      </div>
      <div>
        <p className="text-xs text-gray-400 font-medium">{label}</p>
        <p className={`text-xl font-bold ${color}`}>{value}</p>
      </div>
    </Card>
  )
}

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  // Esconde as séries zeradas do dia (gateway sem recebimento); com mais de uma
  // série, mostra o total do dia embaixo.
  const shown = payload.filter((p) => Number(p.value))
  const total = payload.reduce((s, p) => s + (Number(p.value) || 0), 0)
  return (
    <div className="bg-white border border-gray-100 rounded-xl shadow-lg px-4 py-3 text-sm">
      <p className="font-semibold text-gray-700 mb-1">{label}</p>
      {(shown.length ? shown : payload).map((p) => (
        <p key={p.name} style={{ color: p.color }} className="font-semibold">
          {p.name}: {fmt(p.value)}
        </p>
      ))}
      {payload.length > 1 && (
        <p className="text-gray-800 font-bold mt-1 pt-1 border-t border-gray-100">
          Total: {fmt(total)}
        </p>
      )}
    </div>
  )
}

export default function Financeiro() {
  // A aba fica na URL: a ficha de cada pessoa da cooperativa abre direto nos repasses.
  const [params, setParams] = useSearchParams(), coop = useAuth().user?.cooperativa
  const tab = params.get('aba') === 'repasses' ? 'motoristas' : 'resumo', pessoa = tab === 'motoristas' && coop && params.get('pessoa')
  const setTab = (id) => setParams(id === 'motoristas' ? { aba: 'repasses' } : {}, { replace: true })
  const [period, setPeriod] = useState('month')
  const [oculto, setOculto] = useState(() => { try { return localStorage.getItem('pdv_ocultar') === '1' } catch { return false } })
  const alternarOculto = () => setOculto((o) => { try { localStorage.setItem('pdv_ocultar', o ? '0' : '1') } catch { /* sem armazenamento */ } return !o })
  const v = (n) => (oculto ? 'R$ ••••' : fmt(n))
  const recebe = (s) => (s?.bruto || 0) - (s?.comissoes_plataforma || 0) - (s?.taxa_pagamento || 0)

  const { data: summary, isLoading: loadSummary } = useQuery({
    queryKey: ['financial-summary', period],
    queryFn:  () => api.getFinancial({ period }),
    refetchInterval: 60_000, // reserva paga com a tela aberta entra sozinha
  })

  const { data: dailyResp, isLoading: loadDaily } = useQuery({
    queryKey: ['financial-daily', period],
    queryFn:  () => api.getFinancialDaily({ days: diasDoPeriodo(period) }),
    refetchInterval: 60_000,
  })
  // A API devolve { series, gateways }. As guardas mantêm a tela de pé na janela
  // entre o deploy do front e o da API (a resposta antiga era um array simples).
  const series   = Array.isArray(dailyResp?.series)   ? dailyResp.series   : []
  const gateways = Array.isArray(dailyResp?.gateways) ? dailyResp.gateways : []

  // Faturamento bruto por dia, UMA SÉRIE POR GATEWAY (Pagar.me verde, MP azul…),
  // para separar os recebimentos. Cada ponto: a data formatada + o valor de cada
  // gateway (0 onde não houve, para as linhas não terem buracos).
  const chartData = series.map((d) => {
    const o = {
      date: (() => {
        try { return format(parseISO(d.date), 'd MMM', { locale: ptBR }) } catch { return d.date }
      })(),
    }
    for (const g of gateways) o[g.key] = Number(d[g.key]) || 0
    return o
  })

  return (
    <div className="space-y-5">
      {/* Abas no estilo de app de banco: dois quadrados (o que entra × o que você paga). */}
      {!pessoa && <><div className="grid grid-cols-2 gap-2 sm:max-w-md" role="tablist" aria-label="Financeiro">
        {[['resumo', 'Recebimentos', 'o que entra', TrendingUp], ['motoristas', 'Repasses', coop ? 'o que cada pessoa fez' : 'motoristas e executores', Wallet]].map(([id, rot, sub, Ic]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition-colors ${tab === id ? 'bg-[#121214] text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`}>
            <Ic size={18} aria-hidden="true" className={tab === id ? 'text-brand' : 'text-gray-500'} />
            <span className="text-[14px] font-semibold">{rot}</span>
            <span className={`text-[12px] ${tab === id ? 'text-white/60' : 'text-gray-500'}`}>{sub}</span>
          </button>
        ))}
      </div>
      {/* Aqui entram só as reservas da plataforma; o balcão (PDV) tem relatório próprio. */}
      {!(coop && tab === 'motoristas') && <p className="rounded-xl bg-gray-50 px-3 py-2.5 text-[13px] text-gray-600">Aqui ficam as reservas feitas pela plataforma. As <strong>vendas do balcão</strong> estão em <Link to="/caixa?aba=extrato" replace className="font-semibold text-brand underline">Caixa › Extrato</Link>.</p>}</>}

      {tab === 'motoristas' ? (
        coop ? <RepassesCooperativa /> : <RepassesMotoristas />
      ) : (loadSummary || loadDaily) ? (
        <PageSpinner />
      ) : (
        <>
      {/* Period selector */}
      <div className="flex gap-2 overflow-x-auto scrollbar-hide">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            onClick={() => setPeriod(p.value)}
            aria-pressed={period === p.value}
            className={`shrink-0 whitespace-nowrap px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
              period === p.value ? 'bg-[#121214] text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* KPIs */}
      {/* Resumo no cartão escuro: o que você recebe em destaque (olho esconde os valores). */}
      <div className="rounded-3xl bg-[#121214] p-3 text-white lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-2">
        <div className="rounded-2xl bg-white/[0.07] p-4">
          <div className="flex items-start justify-between"><p className="text-[12px] text-white/60">Você recebe · {PERIODS.find((p) => p.value === period)?.label.toLowerCase()}</p>
            <button type="button" onClick={alternarOculto} aria-label={oculto ? 'Mostrar valores' : 'Esconder valores'} className="-m-1 p-1 text-white/70">{oculto ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
          <p className="mt-1 text-[28px] font-bold leading-tight tabular-nums">{v(recebe(summary))}</p>
          {summary?.sem_comissao > 0 && <p className="mt-1 text-[12px] font-semibold text-emerald-300">{v(summary.sem_comissao)} vendidos na sua loja, sem comissão</p>}
          <p className="mt-1 text-[12px] text-white/50">{summary?.saldo_embarque > 0
            ? 'O total das reservas menos a comissão da Turiva. O saldo você recebe direto do cliente no embarque.'
            : 'O que o cliente pagou menos a comissão da Turiva. É o que cai na sua conta.'}</p>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 lg:mt-0">
          {[[DollarSign, 'Pago pelos clientes', summary?.bruto, ''], [CreditCard, 'Comissão da Turiva', summary?.comissoes_plataforma, 'text-orange-300'], summary?.saldo_embarque > 0 && !(summary?.nao_creditado > 0)
            ? [AlertCircle, 'Saldo no embarque', summary.saldo_embarque, 'text-green-300']
            : [AlertCircle, 'Ainda vai cair', summary?.nao_creditado, 'text-amber-300']].map(([Ic, rot, val, cor]) => (
            <div key={rot} className="rounded-2xl bg-white/[0.07] p-3">
              <Ic size={16} className="text-white/60" aria-hidden="true" />
              <p className="mt-1.5 text-[11.5px] text-white/60">{rot}</p>
              <p className={`text-[13px] font-bold leading-tight tabular-nums ${cor}`}>{v(val)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* PC: os dois quadros de gráfico lado a lado */}
      <div className="space-y-5 lg:grid lg:grid-cols-2 lg:gap-5 lg:space-y-0 [&>*:only-child]:lg:col-span-2">
      {/* Receita por gateway (MP vs Pagar.me) */}
      {Array.isArray(summary?.by_gateway) && summary.by_gateway.length > 0 && (
        <Card>
          <CardHeader><h2 className="text-sm font-semibold text-gray-700">Recebimentos por meio de pagamento</h2></CardHeader>
          <CardBody>
            <div className={`grid grid-cols-1 gap-3 ${summary.by_gateway.length > 1 ? 'sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2' : ''}`}>
              {summary.by_gateway.map((g) => (
                <div key={g.gateway} className="rounded-xl border border-gray-100 p-4 bg-gray-50">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-gray-800">{g.label}</span>
                  </div>
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-gray-500">Pago pelos clientes</span><span className="text-gray-800 font-semibold">{fmt(g.bruto)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">Comissão da Turiva</span><span className="text-red-500">− {fmt(g.comissao)}</span></div>
                    {g.taxa_pagamento > 0 && <div className="flex justify-between"><span className="text-gray-500">Taxa do Mercado Pago</span><span className="text-red-500">− {fmt(g.taxa_pagamento)}</span></div>}
                    <div className="flex justify-between border-t border-gray-200 pt-2"><span className="text-gray-600 font-medium">Você recebe</span><span className="text-green-600 font-bold">{fmt(g.voce_recebe)}</span></div>
                  </dl>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-gray-400">Inclui passeios e o seu estacionamento. {summary.taxa_pagamento > 0 ? 'A taxa do Mercado Pago sai do seu valor nas vendas sem comissão da sua loja e nas que caem direto na sua conta. Nas outras, quem paga é a Turiva.' : 'A taxa do meio de pagamento é paga pela Turiva, não sai do seu valor.'}</p>
            {/* Gráfico por gateway: bruto × o que o operador RECEBE (após taxa de
                gateway E comissão da plataforma) de cada meio. */}
            <div className="mt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.by_gateway} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} tickFormatter={fmtEixo} width={64} />
                  <Tooltip formatter={(v, n) => [fmt(v), n]} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="bruto"       name="Pago pelos clientes"       fill="#FF6A00" radius={[4, 4, 0, 0]} maxBarSize={56} />
                  <Bar dataKey="voce_recebe" name="Você recebe" fill="#22c55e" radius={[4, 4, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Gráfico: faturamento LÍQUIDO (o que o operador recebe) por dia, UMA LINHA
          POR GATEWAY, para separar os recebimentos (Pagar.me verde, MP azul…). */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-700">O que você recebe por dia</h2>
            {summary?.bruto > 0 && (
              <span className="text-xs font-medium text-green-600 bg-green-50 px-2 py-1 rounded-full">
                Você fica com {Math.round((recebe(summary) / summary.bruto) * 100)}%
              </span>
            )}
          </div>
        </CardHeader>
        <CardBody>
          {chartData.length === 0 || gateways.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-gray-300 text-sm">
              Sem dados para este período
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false}
                  tickFormatter={fmtEixo} />
                <Tooltip content={<CustomTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {/* Uma Area por gateway. Dots visíveis porque com poucas reservas
                    cada série tem 1–2 pontos; sem dot um ponto isolado some. */}
                {gateways.map((g, i) => {
                  const c = gwColor(g.key, i)
                  return (
                    <Area key={g.key} type="monotone" dataKey={g.key} name={gwLabel(g.key, g.label)}
                      stroke={c} strokeWidth={2} fill={c} fillOpacity={0.1}
                      dot={{ r: 3, fill: c, strokeWidth: 0 }} activeDot={{ r: 5, fill: c }} />
                  )
                })}
              </AreaChart>
            </ResponsiveContainer>
          )}
          {gateways.length > 0 && (
            <p className="mt-3 text-[11px] text-gray-400">
              Uma linha para cada meio de pagamento, já sem a comissão da Turiva. Inclui passeios e o seu estacionamento.
            </p>
          )}
        </CardBody>
      </Card>

      </div>

      {/* O que o operador ganha — vem antes do razão da plataforma, porque é
          a pergunta dele. O "Detalhamento" abaixo é contexto. */}
      <MeusRecebimentos />

      {/* Breakdown */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-sm font-semibold text-gray-700">Movimentação das suas reservas</h2>
            <p className="text-[12px] text-gray-400 mt-0.5">
              Do que o cliente pagou até o que é seu.
            </p>
          </div>
        </CardHeader>
        <CardBody>
          {/* A conta do operador: pago − comissão = o que ele recebe. A taxa do meio
              de pagamento sai da parte da Turiva, por isso vem depois, só como
              informação (antes ela aparecia descontando do valor dele). */}
          <dl className="space-y-3">
            {[
              { label: 'Pago pelos clientes',        value: summary?.bruto,            cls: 'text-gray-900' },
              { label: 'Comissão da Turiva',         value: `− ${fmt(summary?.comissoes_plataforma)}`, cls: 'text-red-500' },
              ...(summary?.taxa_pagamento > 0 ? [{ label: 'Taxa do Mercado Pago (vendas da sua loja)', value: `− ${fmt(summary.taxa_pagamento)}`, cls: 'text-red-500' }] : []),
              { label: 'Você recebe',                value: recebe(summary),           cls: 'text-gray-900 font-bold' },
              { label: 'Taxa do meio de pagamento (paga pela Turiva)', value: summary?.taxas, cls: 'text-gray-500' },
            ].map((r) => (
              <div key={r.label} className="flex justify-between gap-3 text-sm">
                <span className="text-gray-500">{r.label}</span>
                <span className={'shrink-0 ' + r.cls}>{typeof r.value === 'number' ? fmt(r.value) : r.value}</span>
              </div>
            ))}
          </dl>
        </CardBody>
      </Card>
        </>
      )}
    </div>
  )
}
