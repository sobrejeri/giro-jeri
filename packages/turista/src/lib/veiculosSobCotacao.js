// Veículo ou serviço adicional que faz o passeio (ou a rota) e não tem valor: em vez
// de reservar na hora, o cliente pede a cotação. O servidor diz quais são.
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { aceitaCotacao, lojaAberta } from './lojaAberta'

const VAZIA = []

/** `pronto`: a lista já foi lida (ou aqui não se pede cotação). */
export function useVeiculosSobCotacao(tipo, id, regionId, ativo = true) {
  const liga = ativo && !!id && aceitaCotacao()
  const { data, isFetched } = useQuery({
    queryKey: ['veiculos-sob-cotacao', tipo, id, regionId || null, lojaAberta()?.id || null],
    queryFn: () => (tipo === 'tour' ? api.getTourVehiclesCotacao(id, regionId) : api.getRouteVehiclesCotacao(id, regionId)),
    enabled: liga,
    staleTime: 5 * 60 * 1000,
  })
  return { lista: liga && Array.isArray(data) ? data : VAZIA, pronto: !liga || isFetched }
}
