import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { tabelaDePrecos } from './gradePrecos'
import { servicosLigados } from './regraServicos'

// O que a agência deixou ligado na tela Serviços: aparece na loja e recebe pedidos.
// Serviços e Minha loja leem daqui: os números são sempre os mesmos.
export function useServicosLigados({ porEstado=false, somenteFrota=false }={}) {
  const estadual=useQuery({queryKey:['catalog-estado'],queryFn:()=>api.getStateServices(),enabled:porEstado&&!somenteFrota})
  const passeios = useQuery({ queryKey: ['catalog-tours'], queryFn: () => api.getCatalogTours(), enabled:!porEstado&&!somenteFrota })
  const rotas = useQuery({ queryKey: ['catalog-routes'], queryFn: () => api.getCatalogRoutes(), enabled:!porEstado&&!somenteFrota })
  const veiculos = useQuery({ queryKey: ['vehicles'], queryFn: () => api.getVehicles({ is_active: 'true' }), enabled:!porEstado||somenteFrota })
  const modais = useQuery({queryKey:['fleet-config'],queryFn:()=>api.getFleetConfig()})
  const prefs = useQuery({ queryKey: ['operator-prefs'], queryFn: () => api.getPreferences() })
  const catalogo = useQuery({ queryKey: ['meu-catalogo'], queryFn: () => api.getCatalogo(), staleTime: 60_000 })
  // Preço de cada serviço (o dela ou o da Turiva). Sem a leitura, a tela segue sem ele.
  const tabela = useQuery({ queryKey: ['precos-agencia'], queryFn: () => api.getPrecos(), enabled: !somenteFrota, retry: 1 })
  const precos = useMemo(() => tabelaDePrecos(tabela.data), [tabela.data])
  const soFixos = catalogo.data?.so_fixos === true
  const proprios = useMemo(() => (catalogo.data?.veiculos || []).filter((v) => v.status === 'approved' && v.is_active), [catalogo.data])
  const dados = useMemo(() => servicosLigados({ passeios: somenteFrota?[]:porEstado?estadual.data?.passeios:passeios.data, rotas: somenteFrota?[]:porEstado?estadual.data?.rotas:rotas.data, veiculos: porEstado&&!somenteFrota?estadual.data?.veiculos:veiculos.data, prefs: prefs.data, soFixos, modais: modais.data?.modais, proprios, comPreco: (id) => !!precos?.preco(id) }),
    [porEstado,somenteFrota,estadual.data,passeios.data,rotas.data,veiculos.data,prefs.data,soFixos,modais.data,proprios,precos])
  const fontes = somenteFrota ? [veiculos,prefs,catalogo,modais] : porEstado ? [estadual,prefs,catalogo,modais] : [passeios,rotas,veiculos,prefs,modais]
  return {...dados,soFixos,precos,estados:estadual.data?.estados||[],erroEstado:fontes.some(q=>q.isError),carregando:fontes.some(q=>q.isLoading),
    atualizandoEstado:somenteFrota?veiculos.isFetching:porEstado&&estadual.isFetching,recarregarEstado:()=>Promise.all(fontes.map(q=>q.refetch()))}
}
