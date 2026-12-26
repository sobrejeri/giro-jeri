import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExternalLink, FileText, FlaskConical, MessageCircle, RefreshCw, Ticket } from 'lucide-react'
import { api } from '../lib/api'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import GuiaReal from '../components/GuiaReal'
import Regua from '../components/ReguaTaxa'

// Fila de demonstração da Taxa de Turismo: nada aqui emite, cobra ou envia de verdade.
const SITE = (import.meta.env.VITE_TURISTA_URL || 'https://turivabrasil.com').replace(/\/$/, '')
const ETAPA = {
  generate: { nome: 'Aguardando guia', cor: 'bg-amber-900/40 text-amber-300', n: 2, acao: 'simular-boleto', botao: 'Simular emissão da guia' },
  payment: { nome: 'Aguardando pagamento', cor: 'bg-sky-900/40 text-sky-300', n: 3, acao: 'simular-baixa', botao: 'Simular pagamento' },
  done: { nome: 'Voucher pronto', cor: 'bg-green-900/40 text-green-300', n: 5 },
}
const CONFERIR = { nome: 'Conferir', cor: 'bg-red-900/40 text-red-300' }
const AVISO = { boleto: 'Guia pronta', voucher: 'Voucher pronto' }
const data = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x.split('-').reverse().join('/') : '—'
const periodo = (s) => s.arrival === s.departure ? data(s.arrival) : `${data(s.arrival)} a ${data(s.departure)}`
const etapaDe = (o) => o.jobs.length && o.jobs.every((j) => j.stage === o.jobs[0].stage) ? o.jobs[0].stage : null

function Pedido({ o, ocupado, ultimo, onAcao, onDocumento }) {
  const etapa = ETAPA[etapaDe(o)], chip = (e) => <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${e.cor}`}>{e.nome}</span>
  // O servidor devolve o texto dos avisos; se for a versão anterior dele, vale o da última ação.
  const avisos = o.mensagens?.length ? o.mensagens : ultimo ? [ultimo] : []
  return (
    <Card className="overflow-hidden" role="group" aria-label={`Pedido ${o.id.slice(0, 8).toUpperCase()}`}>
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h2 className="font-bold text-gray-100">{periodo(o.snapshot)}</h2>
          {chip(etapa || CONFERIR)}
        </div>
        <p className="mt-0.5 text-sm text-gray-400">Pedido {o.id.slice(0, 8).toUpperCase()} · {o.jobs.length === 1 ? '1 guia' : `${o.jobs.length} guias`}</p>
        {etapa && <div className="mt-4"><Regua n={etapa.n} etapas={['Pedido', 'Guia', 'Pagamento', 'Voucher']} /></div>}
      </div>

      <ul className="divide-y divide-gray-700/70 border-t border-gray-700">
        {o.jobs.map((j) => (
          <li key={j.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
            <span className="min-w-0 break-words text-sm font-semibold text-gray-200">{j.name}</span>
            {!etapa && chip(ETAPA[j.stage] || CONFERIR)}
            {(j.hasBoleto || j.hasVoucher) && (
              <span className="flex gap-2">
                {[['boleto', 'Guia', j.hasBoleto], ['voucher', 'Voucher', j.hasVoucher]].map(([tipo, nome, tem]) => tem && (
                  <Button key={tipo} variant="secondary" size="lg" className="!px-3 !text-sm" aria-label={`${nome} de ${j.name}`} onClick={() => onDocumento(j.id, tipo)}><FileText size={16} aria-hidden="true" /> {nome}</Button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>

      {etapa?.acao && (
        <div className="border-t border-gray-700 p-4">
          <Button size="lg" className="w-full" disabled={!!ocupado} onClick={() => onAcao(o.id, etapa.acao)}>{ocupado === o.id ? 'Simulando…' : etapa.botao}</Button>
        </div>
      )}

      {avisos.length > 0 && (
        <details open className="group border-t border-gray-700 px-4 py-3">
          <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-gray-200 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2"><MessageCircle size={16} aria-hidden="true" className="shrink-0 text-green-400" /> Avisos no WhatsApp (simulados)</span>
            <span className="shrink-0 text-xs font-medium text-gray-400"><span className="group-open:hidden">Mostrar</span><span className="hidden group-open:inline">Esconder</span></span>
          </summary>
          <div className="mt-2 space-y-3">
            {avisos.map((m, i) => (
              <div key={i}>
                <p className="text-xs text-gray-400">{AVISO[m.tipo] || m.tipo}</p>
                <p className="mt-1 max-w-md whitespace-pre-wrap break-words rounded-xl rounded-tl-sm bg-emerald-950 px-3.5 py-2.5 text-sm leading-relaxed text-emerald-50">{m.texto}</p>
              </div>
            ))}
          </div>
        </details>
      )}
    </Card>
  )
}

function Simulacao() {
  const [orders, setOrders] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(''), [avisos, setAvisos] = useState({}), [lendo, setLendo] = useState(false)
  const reload = () => { setLendo(true); return api.taxaAdminPedidos().then((r) => { setOrders(r.orders || []); setError('') }).catch((e) => setError(e.message)).finally(() => setLendo(false)) }
  useEffect(() => { reload() }, [])
  async function act(id, action) {
    setBusy(id); setError('')
    try {
      const r = await api.taxaAdminAcao(id, action)
      if (r.notice?.message) setAvisos((a) => ({ ...a, [id]: { tipo: action === 'simular-boleto' ? 'boleto' : 'voucher', texto: r.notice.message } }))
      await reload()
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  async function documento(id, tipo) {
    setError('')
    try {
      const { file } = await api.taxaAdminDocumento(id, tipo)
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0))], { type: 'application/pdf' }))
      const a = document.createElement('a'); a.href = url; a.download = `taxa-${tipo === 'boleto' ? 'guia' : 'voucher'}-DEMONSTRACAO.pdf`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) { setError(e.message) }
  }
  const conta = (e) => (orders || []).filter((o) => etapaDe(o) === e).length
  return (
    <>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-gray-400">Pedidos das últimas 24 horas, da guia ao voucher.</p>
        <Button variant="secondary" size="lg" className="shrink-0 !px-3 !text-sm" disabled={lendo} onClick={reload}><RefreshCw size={16} aria-hidden="true" className={lendo ? 'animate-spin' : ''} /> Atualizar</Button>
      </div>

      <p className="mt-4 flex items-start gap-2 rounded-xl border border-amber-700/50 bg-amber-900/20 p-3 text-sm leading-snug text-amber-200">
        <FlaskConical size={17} aria-hidden="true" className="mt-px shrink-0" />
        <span><b>Versão de teste.</b> Sem emissão oficial, sem cobrança e sem aviso real pelo WhatsApp.</span>
      </p>

      {error && <p role="alert" className="mt-4 rounded-xl border border-red-800 bg-red-900/30 p-3 text-sm text-red-300">{error}</p>}

      {!orders ? !error && <p className="mt-6 text-sm text-gray-400">Carregando…</p>
        : !orders.length ? (
          <Card className="mt-4 px-4 py-10 text-center">
            <Ticket size={34} aria-hidden="true" className="mx-auto text-gray-500" />
            <p className="mt-2 font-semibold text-gray-200">Nenhum pedido de demonstração</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-gray-400">Entre no site com a sua conta Admin e faça uma solicitação com dados fictícios.</p>
            <a href={`${SITE}/taxa-turismo`} target="_blank" rel="noreferrer" className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand px-5 text-base font-medium text-white hover:bg-brand-600">Abrir no site <ExternalLink size={16} aria-hidden="true" /></a>
          </Card>
        ) : (
          <>
            <dl className="mt-4 grid grid-cols-3 gap-2 lg:gap-3">
              {Object.entries(ETAPA).map(([e, { nome }]) => (
                <Card key={e} className="flex flex-col justify-between gap-1 px-3 py-2.5 lg:px-4 lg:py-3"><dt className="text-xs leading-snug text-gray-400">{nome}</dt><dd className="text-xl font-bold text-gray-100">{conta(e)}</dd></Card>
              ))}
            </dl>
            <div className="mt-3 grid gap-3 lg:grid-cols-2 lg:items-start">
              {orders.map((o) => <Pedido key={o.id} o={o} ocupado={busy} ultimo={avisos[o.id]} onAcao={act} onDocumento={documento} />)}
            </div>
          </>
        )}
    </>
  )
}

export default function TaxaEmissao() {
  const [busca, setBusca] = useSearchParams(), real = busca.get('aba') === 'real'
  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-6">
      <h1 className="text-xl font-bold text-gray-100">Taxa de Turismo</h1>
      <div className="mt-4 grid max-w-md grid-cols-2 gap-1 rounded-xl border border-gray-700 bg-gray-800 p-1">
        {[['Simulação', false], ['Guia real', true]].map(([nome, r]) => (
          <button key={nome} type="button" aria-pressed={real === r} onClick={() => setBusca(r ? { aba: 'real' } : {}, { replace: true })}
            className={`h-10 rounded-lg text-sm font-semibold transition-colors ${real === r ? 'bg-brand text-white' : 'text-gray-300 hover:bg-gray-700'}`}>{nome}</button>
        ))}
      </div>
      {real ? <GuiaReal /> : <Simulacao />}
    </div>
  )
}
