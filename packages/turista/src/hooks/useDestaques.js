import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { agenciasDoFeed, destaqueDaTuriva } from '../lib/destaques'

export const chaveDestaques = (owner) => ['stories', owner || 'all']

/** Destaques de uma agência (`owner`), só os da Turiva (`soTuriva`) ou todos. */
export function useDestaques({ owner = null, soTuriva = false } = {}) {
  const { data: todos } = useQuery({ queryKey: chaveDestaques(owner), queryFn: () => api.getStories(owner), staleTime: 60_000 })
  const { data: feed }  = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000, enabled: soTuriva })
  return useMemo(() => {
    const lista = Array.isArray(todos) ? todos : []
    if (!soTuriva) return lista
    const agencias = agenciasDoFeed(Array.isArray(feed) ? feed : feed?.data)
    return lista.filter((h) => destaqueDaTuriva(h, agencias))
  }, [todos, feed, soTuriva])
}
