import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { useRegion, findRegionByCity, findRegionForCoords } from '../contexts/RegionContext'
import { aplicarTema, corLegivel, aplicarFundo } from './tema'
import { emPrevia, ouvirPrevia } from './previa'
import { paraCartao } from './cotacao'
import { abrirLoja } from '../lib/lojaAberta'
import i18n from '../i18n/index.js'

const LojaContext = createContext(null)
export const useLoja = () => useContext(LojaContext)

const COR = /^#[0-9a-f]{6}$/i
export const COR_PADRAO = '#e35400'
// Nome, foto e cor da última visita: a loja já abre com a cara da agência
// enquanto os dados carregam. Quem decide qual loja é continua sendo o endereço.
const chave = (slug) => 'loja_marca_' + slug.toLowerCase()
const cnpjValido = (v) => typeof v === 'string' && /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(v) ? v : null
const lerMarca = (slug) => { try { return JSON.parse(localStorage.getItem(chave(slug))) || null } catch { return null } }

export function LojaProvider({ slug, children }) {
  // Só insiste quando a falha é de rede; "não existe" não muda tentando de novo.
  const retry = (n, e) => n < 2 && !(e?.status >= 400 && e?.status < 500)
  const parceiro = useQuery({ queryKey: ['partner', slug], queryFn: () => api.getPartner(slug), retry })
  const id = parceiro.data?.id
  const op = useQuery({ queryKey: ['operatorPublic', id], queryFn: () => api.getOperatorPublic(id), enabled: !!id, retry })
  const guardada = useMemo(() => lerMarca(slug), [slug])
  // Rascunho do painel (só na prévia): o que a agência edita, antes de salvar.
  const qc = useQueryClient()
  const [rascunho, setRascunho] = useState(null)
  useEffect(() => ouvirPrevia((m) => {
    if (m.recarregar) qc.invalidateQueries({ queryKey: ['operatorPublic'] })
    if (m.loja) setRascunho({ loja: m.loja, foto: m.foto || null })
  }), [qc])
  const loja = useMemo(() => ({ ...op.data?.store, ...rascunho?.loja }), [op.data, rascunho])
  // O nome da loja vale em todas as telas dela; vazio = o nome do cadastro.
  const dados = useMemo(() => op.data && { ...op.data, full_name: loja.nome || op.data.full_name, store: loja, ...(rascunho?.foto ? { profile_photo_url: rascunho.foto } : {}) }, [op.data, loja, rascunho])
  const cor = COR.test(loja.color || '') ? corLegivel(loja.color) : dados ? COR_PADRAO : COR.test(guardada?.cor || '') ? guardada.cor : null
  const nome = dados?.full_name || parceiro.data?.loja_nome || guardada?.nome || parceiro.data?.name || null
  // Só usa o documento empresarial devolvido pelo servidor. Resposta nova sem CNPJ apaga o cache antigo.
  const cnpj = cnpjValido(parceiro.data ? parceiro.data.cnpj : guardada?.cnpj)
  const foto = dados ? dados.profile_photo_url || null : parceiro.data?.photo || guardada?.foto || null

  useLayoutEffect(() => { if (cor) aplicarTema(cor) }, [cor])
  useLayoutEffect(() => { aplicarFundo(loja.cor_fundo); return () => aplicarFundo(null) }, [loja.cor_fundo])
  useEffect(() => { if (nome) document.title = nome }, [nome])
  useEffect(() => {
    if (!dados || emPrevia()) return
    try { localStorage.setItem(chave(slug), JSON.stringify({ nome, foto, cor, cnpj })) } catch { /* opcional */ }
  }, [dados, nome, foto, cor, cnpj, slug])

  // Na loja a cidade é a da agência (ou a da vila). Quem chega com outra cidade
  // escolhida no site oficial, que ela não atende, veria a loja vazia.
  const { region, todasRegioes = [], selectRegion, limitarRegioes } = useRegion()
  const atende = op.data?.store?.regioes
  useEffect(() => { limitarRegioes(atende?.length ? atende : null) }, [atende, limitarRegioes])
  useEffect(() => {
    if (!todasRegioes.length || !dados) return
    const dela = todasRegioes.filter((r) => atende?.includes(r.id)), lista = dela.length ? dela : todasRegioes
    if (region && lista.some((r) => r.id === region.id)) return
    if (region && !dela.length) return
    selectRegion(findRegionByCity(loja.city, lista) || findRegionForCoords(-2.7956, -40.5147, lista) || lista[0], { manual: false })
  }, [region, todasRegioes, atende, dados, loja.city, selectRegion])

  // Movimento do mês no painel da agência: uma visita e um contato por pessoa,
  // por dia. A própria agência olhando a loja não conta.
  const { user } = useAuth()
  const conta = !emPrevia() && loja.active && loja.whatsapp && user?.id !== id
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

  // As telas são as do site oficial; daqui sai o que muda nelas (lib/lojaAberta.js).
  // Definido antes de os filhos aparecerem: nenhuma tela busca dado sem o recorte.
  const servicos = dados?.store_services || []
  const daTuriva = servicos.filter((s) => !s.own).map((s) => s.id)
  abrirLoja({
    id, nome, foto, tag: loja.tag_marca || null, cor: cor || COR_PADRAO, capa: loja.cover_url || null, instagram: loja.instagram || null,
    sinal_pct: loja.sinal_pct, whatsapp: loja.whatsapp || loja.atendimento || null, pedidosNoApp: loja.pedidos_no_app === true, cotacao: loja.cotacao !== false, telas: loja.telas || null,
    parceiro: parceiro.data ? { ...parceiro.data, name: nome } : null,
    // Sem escolha em "Minha loja", valem todos os passeios.
    passeios: daTuriva.length || loja.vitrine_escolhida ? new Set(daTuriva) : null,
    proprios: servicos.filter((s) => s.own).map(paraCartao),
    veiculosFora: new Set(loja.veiculos_fora), rotasFora: new Set(loja.rotas_fora),
    rotasProprias: new Set(loja.rotas_proprias), diasFechados: new Set(loja.dias_fechados),
  })
  // Mudou a vitrine, o nome ou a capa (prévia do painel): as telas abertas refazem.
  const recorte = JSON.stringify([servicos.map((s) => s.id), loja.veiculos_fora, loja.rotas_fora, loja.rotas_proprias, loja.dias_fechados, loja.cover_url, loja.instagram, loja.cotacao !== false, loja.telas])
  const anterior = useRef(null)
  useEffect(() => {
    if (!dados) return
    if (anterior.current && anterior.current !== recorte) qc.invalidateQueries({ predicate: (q) => !['partner', 'operatorPublic'].includes(q.queryKey[0]) })
    anterior.current = recorte
  }, [dados, recorte, qc])
  useEffect(() => { if (nome) i18n.emit('languageChanged', i18n.language) }, [nome, foto, loja.tag_marca])

  const erro = parceiro.error || op.error
  const valor = {
    slug, id, dados, loja, nome, foto, cnpj, cor: cor || COR_PADRAO,
    servicos,
    personalizada: loja.personalizada === true,
    pedidosNoApp: loja.pedidos_no_app === true,
    // WhatsApp da agência (com a loja fora do ar, o de quem já é cliente).
    zap: (texto) => { const n = loja.whatsapp || loja.atendimento; return n ? `https://wa.me/${n}` + (texto ? `?text=${encodeURIComponent(texto)}` : '') : null },
    situacao: erro && !dados ? (erro.status === 404 ? 'inexistente' : 'falha')
      : !dados ? 'carregando' : emPrevia() ? 'aberta' : !loja.active || !loja.whatsapp ? 'desligada' : 'aberta',
    tentarDeNovo: () => { if (parceiro.isError) parceiro.refetch(); else op.refetch() },
  }
  return <LojaContext.Provider value={valor}>{children}</LojaContext.Provider>
}
