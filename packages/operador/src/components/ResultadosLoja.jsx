import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useMensalidade } from './Mensalidade'

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const num = (v) => Number(v || 0).toLocaleString('pt-BR')

// Resultados do mês da loja, comparados com o mesmo trecho do mês passado.
export default function ResultadosLoja({ personalizada }) {
  const { data } = useQuery({ queryKey: ['loja-resultados'], queryFn: () => api.getResultadosLoja(), staleTime: 60_000, retry: 1 })
  const essencial = useMensalidade().data?.pacote === 'essencial'
  if (!data?.available) return null
  const { atual, anterior } = data
  const mes = new Date(data.inicio + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long' })
  const itens = [['Visitas na loja', 'visitas'], ['Toques no WhatsApp', 'contatos'], ...(personalizada && (!essencial || data.atual.pedidos > 0) ? [['Pedidos de cotação', 'pedidos']] : [])]
  return <section aria-labelledby="resultados-titulo" className="rounded-2xl bg-[#121214] p-5 text-white">
    <h2 id="resultados-titulo" className="font-bold">Resultados de {mes}</h2>
    <dl className="mt-3 divide-y divide-white/10">{itens.map(([rotulo, k]) => <div key={k} className="flex items-baseline gap-3 py-2.5">
      <dt className="flex-1 text-sm text-zinc-300">{rotulo}</dt>
      <dd className="text-right"><strong className="text-xl tabular-nums">{num(atual[k])}</strong>
        {anterior[k] > 0 && <span className="ml-2 text-xs text-zinc-400">antes {num(anterior[k])}</span>}</dd></div>)}
      {personalizada && <div className="flex items-baseline gap-3 py-2.5"><dt className="flex-1 text-sm text-zinc-300">Reservas pagas{atual.reservas > 0 ? ` (${num(atual.reservas)})` : ''}</dt><dd className="text-xl font-bold tabular-nums">{brl(atual.valor)}</dd></div>}</dl>
    <p className="mt-2 text-xs text-zinc-400">“Antes” são os mesmos dias do mês passado. Cada pessoa conta uma vez por dia.</p>
  </section>
}
