import { useQuery, useQueryClient } from '@tanstack/react-query'
import { diaBR, diaLocal, duracao, horaLocal } from '../../../api/src/lib/aluguel.js'
import { api } from './api'

export const CHAVE = ['aluguel-agencia']
// Sem o SQL do aluguel (ou com o servidor antigo) a tela não aparece no menu.
const buscar = () => api.aluguel().catch((e) => { if (e?.status === 404) return { disponivel: false }; throw e })
export const useAluguel = ({ ativo = true, vivo = false } = {}) => useQuery({ queryKey: CHAVE, queryFn: buscar, enabled: ativo, staleTime: 30_000, refetchInterval: vivo ? 30_000 : false, retry: 1 })
export const useAtualizarAluguel = () => { const qc = useQueryClient(); return () => { for (const queryKey of [CHAVE, ['minha-loja']]) qc.invalidateQueries({ queryKey }) } }

/** "31/12 · 09:00" (com o ano quando não é o atual). */
export function quando(iso) {
  const d = diaLocal(iso), este = diaLocal(Date.now()).slice(0, 4) === d.slice(0, 4)
  return `${este ? diaBR(d).slice(0, 5) : diaBR(d)} · ${horaLocal(iso)}`
}
export const periodo = (r) => duracao(r.unidade, r.quantidade)

/** Separa a agenda no que a agência precisa fazer, na ordem em que precisa fazer. */
export function separarAgenda(reservas, hoje = diaLocal(Date.now())) {
  const g = { atrasados: [], entregar: [], receber: [], com: [], proximos: [], pagando: [], fim: [] }
  for (const r of reservas || []) {
    if (r.situacao === 'atrasado' || r.situacao === 'nao_retirado') g.atrasados.push(r)
    else if (r.situacao === 'com_cliente') (diaLocal(r.fim) <= hoje ? g.receber : g.com).push(r)
    else if (r.situacao === 'reservado') (diaLocal(r.inicio) <= hoje ? g.entregar : g.proximos).push(r)
    else if (r.situacao === 'aguardando_pagamento') g.pagando.push(r)
    else if (r.situacao === 'devolvido') g.fim.push(r)
  }
  g.receber.sort((a, b) => a.fim.localeCompare(b.fim)); g.com.sort((a, b) => a.fim.localeCompare(b.fim)); g.fim.sort((a, b) => String(b.devolvido_em).localeCompare(String(a.devolvido_em)))
  return g
}
