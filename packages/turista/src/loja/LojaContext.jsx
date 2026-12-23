import { createContext, useContext, useEffect, useLayoutEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { setPartner } from '../lib/partner'
import { useAuth } from '../contexts/AuthContext'
import { useRegion, findRegionByCity, findRegionForCoords } from '../contexts/RegionContext'
import { aplicarTema } from './tema'

const LojaContext = createContext(null)
export const useLoja = () => useContext(LojaContext)

const COR = /^#[0-9a-f]{6}$/i
export const COR_PADRAO = '#e35400'
// Nome, foto e cor da última visita: a loja já abre com a cara da agência
// enquanto os dados carregam. Quem decide qual loja é continua sendo o endereço.
const chave = (slug) => 'loja_marca_' + slug.toLowerCase()
const lerMarca = (slug) => { try { return JSON.parse(localStorage.getItem(chave(slug))) || null } catch { return null } }

export function LojaProvider({ slug, children }) {
  // Só insiste quando a falha é de rede; "não existe" não muda tentando de novo.
  const retry = (n, e) => n < 2 && !(e?.status >= 400 && e?.status < 500)
  const parceiro = useQuery({ queryKey: ['partner', slug], queryFn: () => api.getPartner(slug), retry })
  const id = parceiro.data?.id
  const op = useQuery({ queryKey: ['operatorPublic', id], queryFn: () => api.getOperatorPublic(id), enabled: !!id, retry })
  const guardada = useMemo(() => lerMarca(slug), [slug])
  const dados = op.data
  const loja = dados?.store || {}
  const cor = COR.test(loja.color || '') ? loja.color : dados ? COR_PADRAO : COR.test(guardada?.cor || '') ? guardada.cor : null
  const nome = dados?.full_name || parceiro.data?.name || guardada?.nome || null
  const foto = dados ? dados.profile_photo_url || null : parceiro.data?.photo || guardada?.foto || null

  useLayoutEffect(() => { if (cor) aplicarTema(cor) }, [cor])
  // Se o cliente seguir para o app oficial, o que ele reservar fica com a agência.
  useEffect(() => { if (parceiro.data?.slug) setPartner(parceiro.data) }, [parceiro.data])
  useEffect(() => { if (nome) document.title = nome }, [nome])
  useEffect(() => {
    if (!dados) return
    try { localStorage.setItem(chave(slug), JSON.stringify({ nome, foto, cor })) } catch { /* opcional */ }
  }, [dados, nome, foto, cor, slug])

  // Na loja ninguém escolhe município: vale o da agência (ou o da vila).
  const { region, regions = [], selectRegion } = useRegion()
  useEffect(() => {
    if (region || !regions.length || !dados) return
    selectRegion(findRegionByCity(loja.city, regions) || findRegionForCoords(-2.7956, -40.5147, regions) || regions[0], { manual: false })
  }, [region, regions, dados, loja.city, selectRegion])

  // Movimento do mês no painel da agência: uma visita e um contato por pessoa,
  // por dia. A própria agência olhando a loja não conta.
  const { user } = useAuth()
  const conta = loja.active && loja.whatsapp && user?.id !== id
  useEffect(() => {
    if (!conta) return
    const contar = (tipo) => {
      const marca = `loja_${tipo}_${slug}_${new Date().toDateString()}`
      try { if (localStorage.getItem(marca)) return; localStorage.setItem(marca, '1') } catch { return }
      api.contarMovimento(slug, tipo)
    }
    contar('visita')
    const aoTocar = (e) => { if (e.target.closest?.(`a[href*="wa.me/${loja.whatsapp}"]`)) contar('contato') }
    document.addEventListener('click', aoTocar, true)
    return () => document.removeEventListener('click', aoTocar, true)
  }, [conta, loja.whatsapp, slug])

  const erro = parceiro.error || op.error
  const valor = {
    slug, id, dados, loja, nome, foto, cor: cor || COR_PADRAO,
    servicos: dados?.store_services || [],
    personalizada: loja.personalizada === true,
    pedidosNoApp: loja.pedidos_no_app === true,
    // WhatsApp da agência (com a loja fora do ar, o de quem já é cliente).
    zap: (texto) => { const n = loja.whatsapp || loja.atendimento; return n ? `https://wa.me/${n}` + (texto ? `?text=${encodeURIComponent(texto)}` : '') : null },
    situacao: erro && !dados ? (erro.status === 404 ? 'inexistente' : 'falha')
      : !dados ? 'carregando' : !loja.active || !loja.whatsapp ? 'desligada' : 'aberta',
    tentarDeNovo: () => { if (parceiro.isError) parceiro.refetch(); else op.refetch() },
  }
  return <LojaContext.Provider value={valor}>{children}</LojaContext.Provider>
}
