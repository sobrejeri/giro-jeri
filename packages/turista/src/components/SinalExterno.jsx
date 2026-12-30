import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { resolverSinalExterno } from '../lib/sinalExterno'
export function useSinalExterno(id, enabled = true) {
  const q = useQuery({
    queryKey: ['sinal-externo-turista', id],
    queryFn: () => api.consultarSinalExterno(id),
    enabled: !!id && enabled,
    staleTime: 0,
    refetchInterval: query => query.state.data?.estado === 'pendente' ? 8000 : false,
    retry: 1,
  })
  return { estado: resolverSinalExterno(q), dados: q.data, repetir: q.refetch }
}
const pct = (parte, total) => `${(Math.round(parte / total * 1000) / 10).toLocaleString('pt-BR')}%`
const brl = cents => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)
export function SinalExterno({ consulta, compacto = false }) {
  const { estado, dados, repetir } = consulta
  if (estado === 'interno') return null
  if (estado === 'consultando') return compacto ? null : <p role="status">Conferindo a forma de pagamento…</p>
  if (estado === 'erro') return compacto ? null : <div role="status">
    Não foi possível conferir a forma de pagamento.
    <button type="button" className="ml-2 underline" onClick={() => repetir()}>Tentar novamente</button>
  </div>
  const titulo = estado === 'confirmado' ? 'Sinal confirmado' : 'Pagamento combinado pelo WhatsApp'
  if (compacto) return <span className="text-xs font-semibold text-gray-700">{titulo}</span>
  return <section aria-live="polite" className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-gray-900">
    <h2 className="font-bold">{titulo}</h2>
    <p>Total da reserva: {brl(dados.total)}</p>
    <p>Sinal de {pct(dados.sinal, dados.total)}: {brl(dados.sinal)}{estado === 'pendente' ? ' · aguardando confirmação' : ''}</p>
    {dados.saldo > 0 && <p>Saldo de {pct(dados.saldo, dados.total)}: {brl(dados.saldo)} · pague diretamente ao prestador.</p>}
  </section>
}
