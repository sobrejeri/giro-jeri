import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { lojaAberta } from './lojaAberta'
import { lojaAtual } from './lojaAtual'
import { faixaDe, pctSinal } from './sinal'

const corpoDe = (i) => ({
  service_type: i.service_type, service_id: i.service_id, ...(i.region_id ? { region_id: i.region_id } : {}),
  veiculos: [...new Set((i.vehicles || []).map((v) => v.vehicle_id).filter(Boolean))],
})

/**
 * Quanto se paga para confirmar, antes de pedir: { min, max } em %. No site oficial depende de
 * quem aceitar; na loja, é o que a agência pede. Sem resposta do servidor, vale o de sempre.
 */
export function useSinal(itens) {
  const corpo = itens.map(corpoDe)
  const { data, isLoading } = useQuery({
    queryKey: ['sinal', lojaAtual(), corpo], queryFn: () => api.getSinal(corpo),
    enabled: corpo.length > 0, staleTime: 30_000, retry: false,
  })
  const sempre = pctSinal(lojaAberta())
  const deSempre = { min: sempre, max: sempre }
  return { ...(faixaDe(corpo.map((_, i) => data?.itens?.[i] || deSempre)) || deSempre), carregando: isLoading }
}
