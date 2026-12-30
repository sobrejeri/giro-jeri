import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from './api'
import { useRegion } from '../contexts/RegionContext'

/** Veículos para alugar na cidade escolhida (na loja, só os da agência). Servidor antigo ou sem resposta: lista vazia, e o aluguel não aparece. */
export function useAlugueis() {
  const { region } = useRegion()
  const q = useQuery({ queryKey: ['alugueis', region?.id || 'todas'], queryFn: () => api.alugueis(region?.id), retry: false, staleTime: 60_000 })
  return { ...q, veiculos: Array.isArray(q.data?.veiculos) ? q.data.veiculos : [] }
}

/** Só os que estão livres no dia, na hora e pelo tempo escolhidos. */
export function useAlugueisLivres(quando) {
  const { region } = useRegion(), { unidade, dia, hora, quantidade } = quando
  const q = useQuery({ queryKey: ['alugueis-livres', region?.id || 'todas', unidade, dia, hora, quantidade], queryFn: () => api.alugueis(region?.id, { unidade, dia, hora, quantidade }), retry: 1, staleTime: 20_000, refetchInterval: 60_000, placeholderData: keepPreviousData })
  return { ...q, veiculos: Array.isArray(q.data?.veiculos) ? q.data.veiculos : [] }
}
