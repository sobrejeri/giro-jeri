import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { servicosLigados } from './regraServicos'

// O que a agência deixou ligado na tela Serviços: aparece na loja e recebe pedidos.
// Serviços e Minha loja leem daqui: os números são sempre os mesmos.
export function useServicosLigados() {
  const passeios = useQuery({ queryKey: ['catalog-tours'], queryFn: () => api.getCatalogTours() })
  const rotas = useQuery({ queryKey: ['catalog-routes'], queryFn: () => api.getCatalogRoutes() })
  const veiculos = useQuery({ queryKey: ['vehicles'], queryFn: () => api.getVehicles({ is_active: 'true' }) })
  const prefs = useQuery({ queryKey: ['operator-prefs'], queryFn: () => api.getPreferences() })
  const catalogo = useQuery({ queryKey: ['meu-catalogo'], queryFn: () => api.getCatalogo(), staleTime: 60_000 })
  const soFixos = catalogo.data?.so_fixos === true
  const dados = useMemo(() => servicosLigados({ passeios: passeios.data, rotas: rotas.data, veiculos: veiculos.data, prefs: prefs.data, soFixos }),
    [passeios.data, rotas.data, veiculos.data, prefs.data, soFixos])
  return { ...dados, soFixos, carregando: [passeios, rotas, veiculos, prefs].some((q) => q.isLoading) }
}
