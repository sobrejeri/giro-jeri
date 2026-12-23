import { createContext, useContext, useEffect, useLayoutEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { setPartner } from '../lib/partner'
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

  const erro = parceiro.error || op.error
  const valor = {
    slug, id, dados, loja, nome, foto, cor: cor || COR_PADRAO,
    servicos: dados?.store_services || [],
    personalizada: loja.personalizada === true,
    situacao: erro && !dados ? (erro.status === 404 ? 'inexistente' : 'falha')
      : !dados ? 'carregando' : !loja.active || !loja.whatsapp ? 'desligada' : 'aberta',
    tentarDeNovo: () => { if (parceiro.isError) parceiro.refetch(); else op.refetch() },
  }
  return <LojaContext.Provider value={valor}>{children}</LojaContext.Provider>
}
