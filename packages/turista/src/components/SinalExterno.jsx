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
    <p>Sinal de 15%: {brl(dados.sinal)}{estado === 'pendente' ? ' · aguardando confirmação' : ''}</p>
    <p>Saldo de 85%: {brl(dados.saldo)} · pague diretamente ao prestador.</p>
  </section>
}


export function SaldoWhatsappCotacao({ saldo }) {
  if (!saldo) return null
  return <section aria-label="Pagamento da cotação pelo WhatsApp" className="min-w-0 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2.5 text-sm">
    <p><strong>{saldo.saldo_centavos > 0 ? 'Sinal confirmado' : 'Pagamento confirmado'}:</strong> {brl(saldo.sinal_centavos)}</p>
    <p><strong>{saldo.saldo_recebido ? 'Saldo recebido pelo prestador' : 'Saldo direto ao prestador'}:</strong> {brl(saldo.saldo_centavos)}</p>
  </section>
}
