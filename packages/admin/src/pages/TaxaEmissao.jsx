import { useEffect, useState } from 'react'
import { CheckCircle2, FlaskConical, RefreshCw, Ticket } from 'lucide-react'
import { api } from '../lib/api'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'

// Fila de demonstração da Taxa de Turismo: nada aqui emite, cobra ou envia de verdade.
const ETAPA = {
  generate: ['Aguardando guia', 'bg-amber-900/40 text-amber-300'],
  payment: ['Aguardando baixa simulada', 'bg-sky-900/40 text-sky-300'],
  done: ['Voucher demonstrativo pronto', 'bg-green-900/40 text-green-300'],
}
const AVISO = { boleto: 'guia pronta', voucher: 'voucher pronto' }
const data = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x.split('-').reverse().join('/') : '—'

export default function TaxaEmissao() {
  const [orders, setOrders] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(''), [notice, setNotice] = useState('')
  const reload = () => api.taxaAdminPedidos().then((r) => { setOrders(r.orders || []); setError('') }).catch((e) => setError(e.message))
  useEffect(() => { reload() }, [])
  async function act(id, action) {
    setBusy(id); setError('')
    try { const r = await api.taxaAdminAcao(id, action); setNotice(r.notice?.message || 'Etapa simulada'); await reload() } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-100">Taxa de Turismo</h1>
          <p className="mt-1 text-sm text-gray-400">Solicitações dos turistas, da guia ao voucher.</p>
        </div>
        <Button variant="secondary" size="lg" onClick={reload}><RefreshCw size={16} aria-hidden="true" /> Atualizar fila</Button>
      </div>

      <p className="mt-4 flex items-start gap-2 rounded-xl border border-amber-700/50 bg-amber-900/20 p-3 text-sm leading-snug text-amber-200">
        <FlaskConical size={17} aria-hidden="true" className="mt-px shrink-0" />
        <span><b>Versão de teste.</b> Sem emissão oficial, sem cobrança e sem envio real pelo WhatsApp.</span>
      </p>

      {error && <p role="alert" className="mt-4 rounded-xl border border-red-800 bg-red-900/30 p-3 text-sm text-red-300">{error}</p>}
      {notice && (
        <Card className="mt-4 p-4" role="status">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-200"><CheckCircle2 size={16} aria-hidden="true" className="text-green-400" /> Mensagem que o turista receberia no WhatsApp</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-400">{notice}</p>
        </Card>
      )}

      {!orders ? !error && <p className="mt-6 text-sm text-gray-400">Carregando…</p>
        : !orders.length ? <div className="mt-10 text-center text-sm text-gray-400"><Ticket size={34} aria-hidden="true" className="mx-auto mb-2 text-gray-600" />Nenhum pedido de demonstração.</div>
          : (
            <div className="mt-4 grid gap-3 lg:grid-cols-2 lg:items-start">
              {orders.map((o) => {
                const todos = (etapa) => o.jobs.length > 0 && o.jobs.every((j) => j.stage === etapa)
                return (
                  <Card key={o.id} className="overflow-hidden">
                    <div className="flex items-baseline justify-between gap-3 border-b border-gray-700 px-4 py-3">
                      <h2 className="font-bold text-gray-100">{data(o.snapshot.arrival)} a {data(o.snapshot.departure)}</h2>
                      <span className="shrink-0 text-sm text-gray-400">{o.jobs.length === 1 ? '1 guia' : `${o.jobs.length} guias`}</span>
                    </div>
                    <ul className="divide-y divide-gray-700/70 px-4">
                      {o.jobs.map((j) => {
                        const [nome, cor] = ETAPA[j.stage] || ['Conferir', 'bg-red-900/40 text-red-300']
                        return <li key={j.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-3"><span className="min-w-0 text-sm font-semibold text-gray-200">{j.name}</span><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cor}`}>{nome}</span></li>
                      })}
                    </ul>
                    <div className="border-t border-gray-700 px-4 py-3">
                      <p className="text-xs text-gray-400">Avisos simulados: {o.notices?.map((n) => AVISO[n] || n).join(', ') || 'nenhum'}</p>
                      {todos('generate') && <Button size="lg" className="mt-3 w-full" disabled={!!busy} onClick={() => act(o.id, 'simular-boleto')}>{busy === o.id ? 'Simulando…' : 'Simular emissão da guia'}</Button>}
                      {todos('payment') && <Button size="lg" className="mt-3 w-full" disabled={!!busy} onClick={() => act(o.id, 'simular-baixa')}>{busy === o.id ? 'Simulando…' : 'Simular baixa municipal'}</Button>}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
    </div>
  )
}
