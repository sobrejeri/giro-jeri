import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Search, Store } from 'lucide-react'
import { api } from '../lib/api'

// Lojas das agências: quem tem loja no ar e quem recebeu a loja personalizada
// (layout completo do app com a marca da agência).
const SITE = (import.meta.env.VITE_TURISTA_URL || 'https://turivabrasil.com').replace(/\/$/, '')

export default function LojasAgencias() {
  const qc = useQueryClient()
  const [busca, setBusca] = useState('')
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['agency-stores'], queryFn: () => api.getAgencyStores() })
  const mudar = useMutation({
    mutationFn: ({ id, valor }) => api.setAgencyStore(id, valor),
    onSuccess: r => qc.setQueryData(['agency-stores'], d => ({ ...d, stores: d.stores.map(s => s.id === r.id ? r : s) })),
  })
  const q = busca.trim().toLowerCase()
  const lojas = (data?.stores || []).filter(s => !q || (s.name + ' ' + (s.slug || '')).toLowerCase().includes(q))

  return <div className="max-w-5xl mx-auto p-4 lg:p-6">
    <h1 className="text-xl font-bold text-gray-100">Lojas das agências</h1>
    <p className="text-sm text-gray-500">Libere a loja personalizada: o app completo com a marca da agência. Sem ela, a agência continua com a loja básica no mesmo link.</p>
    <label className="relative mt-4 block max-w-sm"><span className="sr-only">Buscar agência</span>
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true"/>
      <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar agência" className="h-10 w-full rounded-lg border border-gray-700 bg-gray-800 pl-9 pr-3 text-sm text-gray-100"/></label>
    {mudar.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-400">{mudar.error.message}</p>}
    {data?.available === false && <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">A lojinha ainda não foi liberada no banco.</p>}
    {isLoading ? <p className="mt-6 text-sm text-gray-500">Carregando…</p>
      : isError ? <div className="mt-6 text-sm text-gray-400">Não foi possível carregar as lojas. <button type="button" onClick={() => refetch()} className="font-bold text-brand">Tentar de novo</button></div>
      : !lojas.length ? <div className="mt-10 text-center text-gray-500"><Store className="mx-auto mb-2 text-gray-600" size={36}/>Nenhuma agência encontrada.</div>
      : <ul className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">{lojas.map(s => <li key={s.id} className="flex min-w-0 items-center gap-3 rounded-2xl border border-gray-800 bg-gray-900 p-4">
        {s.photo ? <img src={s.photo} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover"/> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gray-800 font-bold text-gray-300">{s.name?.[0]}</span>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold text-gray-100">{s.name}</h2>
          <p className="truncate text-xs text-gray-500">{s.slug ? <a href={SITE + '/loja/' + s.slug} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-gray-300">/loja/{s.slug}<ExternalLink size={11} aria-hidden="true"/></a> : 'Sem endereço'}</p>
          <p className={'mt-0.5 text-xs font-semibold ' + (s.active ? 'text-emerald-400' : 'text-gray-500')}>{s.active ? 'Loja no ar' : 'Loja desligada'}</p>
        </div>
        <button type="button" role="switch" aria-checked={s.personalizada} aria-label={'Loja personalizada de ' + s.name}
          disabled={mudar.isPending} onClick={() => mudar.mutate({ id: s.id, valor: !s.personalizada })} className="flex shrink-0 flex-col items-center gap-1 disabled:opacity-50">
          <span className={'relative h-6 w-11 rounded-full transition-colors ' + (s.personalizada ? 'bg-emerald-600' : 'bg-gray-700')}><span className={'absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ' + (s.personalizada ? 'translate-x-[22px]' : 'translate-x-0.5')}/></span>
          <span className="text-[10px] text-gray-500">Personalizada</span>
        </button>
      </li>)}</ul>}
  </div>
}
