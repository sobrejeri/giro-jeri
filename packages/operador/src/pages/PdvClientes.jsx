import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search, Users, Banknote, UserPlus, MessageCircle, Loader2, ChevronRight } from 'lucide-react'
import { api } from '../lib/api'
import { brl, zapDe } from '../components/pdv/comum'
import ClienteForm from '../components/pdv/ClienteForm'
import { plural, telefoneBR } from '../lib/textos'

// PDV › Clientes: quem comprou no balcão, quanto comprou e o que falta receber.
// Tocar no cliente abre a ficha (histórico e edição).
const resumoCompras = c => c.compras ? plural(c.compras, 'compra', 'compras') + (c.comprado > 0 ? ' · ' + brl(c.comprado) : '') : 'Nenhuma compra ainda'

export default function PdvClientes() {
  // A busca fica no endereço: ao voltar da ficha, a lista continua filtrada.
  const [params, setParams] = useSearchParams()
  const busca = params.get('q') || ''
  const setBusca = v => setParams(v ? { q: v } : {}, { replace: true })
  const navigate = useNavigate()
  const [criar, setCriar] = useState(false)
  const { data, isLoading } = useQuery({ queryKey: ['pdv', 'clientes', busca], queryFn: () => api.pdvClientes(busca), placeholderData: keepPreviousData })
  const lista = data?.clientes || []

  return <div className="min-h-[calc(100vh-64px)]">
    {/* No PC o título já está no topo do painel: aqui ficam a busca e o botão na mesma linha. */}
    <div className="lg:flex lg:flex-row-reverse lg:items-center lg:justify-between lg:gap-3">
    <div className="flex items-center gap-2">
      <h1 className="mr-auto text-xl font-bold text-gray-900 lg:sr-only">Clientes</h1>
      <button type="button" onClick={() => setCriar(true)} className="inline-flex h-10 lg:h-[46px] items-center gap-2 rounded-xl bg-gray-900 px-4 text-sm font-bold text-white"><UserPlus size={16} aria-hidden="true"/>Criar cliente</button>
    </div>
      <label className="mt-4 flex max-w-md items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 lg:mt-0 lg:flex-1"><Search size={17} className="text-gray-400" aria-hidden="true"/>
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Busque um cliente" aria-label="Busque um cliente" className="h-11 flex-1 bg-transparent text-sm outline-none"/></label>
    </div>
    <div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4"><Users size={24} className="hidden text-gray-700 sm:block" aria-hidden="true"/><div><p className="text-lg font-bold">{lista.length}</p><p className="text-sm text-gray-500">Total de clientes</p></div></div>
        <div className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4"><Banknote size={24} className="hidden text-gray-700 sm:block" aria-hidden="true"/><div><p className="text-lg font-bold">{brl(data?.total_a_receber)}</p><p className="text-sm text-gray-500">Total a receber</p></div></div>
      </div>
      {data?.available === false && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">O PDV ainda não foi liberado no banco. Avise o administrador.</p>}
      {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div>
      : lista.length ? <>
        {/* Celular: lista em cartões (a tabela não cabia) */}
        <ul className="mt-4 divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white sm:hidden">{lista.map(c => <li key={c.id} className="flex items-center gap-2 pr-3">
          <Link to={'/clientes/' + c.id} className="flex min-w-0 flex-1 items-center gap-3 p-3 active:bg-gray-50">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gray-100 font-bold text-gray-600">{c.name?.[0]?.toUpperCase()}</span>
          <div className="min-w-0 flex-1"><p className="truncate font-semibold text-gray-900">{c.name}</p>
            <p className="text-xs text-gray-500">{resumoCompras(c)}</p>
            {c.notes && <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{c.notes}</p>}
            {c.a_receber > 0 && <p className="text-xs font-semibold text-amber-700">A receber {brl(c.a_receber)}</p>}</div>
          <ChevronRight size={18} className="shrink-0 text-gray-300" aria-hidden="true"/></Link>
          {zapDe(c.phone) && <a href={zapDe(c.phone)} target="_blank" rel="noopener noreferrer" aria-label={'WhatsApp de ' + c.name} className="grid h-10 w-10 place-items-center rounded-full bg-[#1fa855]/10 text-[#1fa855]"><MessageCircle size={18}/></a>}
        </li>)}</ul>
        <div className="mt-4 hidden overflow-hidden rounded-2xl border border-gray-100 bg-white sm:block">
          <table className="w-full text-left text-sm"><thead className="bg-gray-50 text-gray-500"><tr><th className="px-4 py-3 font-semibold">Nome</th><th className="hidden px-4 py-3 font-semibold sm:table-cell">WhatsApp</th><th className="px-4 py-3 font-semibold">Comprou</th><th className="px-4 py-3 font-semibold">A receber</th><th className="px-4 py-3"><span className="sr-only">Ações</span></th></tr></thead>
            <tbody className="divide-y divide-gray-100">{lista.map(c => <tr key={c.id} onClick={() => navigate('/clientes/' + c.id)} className="cursor-pointer hover:bg-gray-50">
              <td className="px-4 py-3"><Link to={'/clientes/' + c.id} onClick={e => e.stopPropagation()} className="font-semibold text-gray-900 hover:underline">{c.name}</Link><p className="text-xs text-gray-500">{c.compras ? plural(c.compras, 'compra', 'compras') : 'Nenhuma compra ainda'}</p>{c.notes && <p className="mt-0.5 max-w-md text-xs text-gray-600">{c.notes}</p>}</td>
              <td className="hidden px-4 py-3 text-gray-600 sm:table-cell">{telefoneBR(c.phone) || '—'}</td>
              <td className="px-4 py-3 font-semibold">{brl(c.comprado)}</td>
              <td className={'px-4 py-3 font-semibold ' + (c.a_receber > 0 ? 'text-amber-700' : 'text-gray-400')}>{brl(c.a_receber)}</td>
              <td className="px-4 py-3 text-right" onClick={e => e.stopPropagation()}>{zapDe(c.phone) && <a href={zapDe(c.phone)} target="_blank" rel="noopener noreferrer" aria-label={'WhatsApp de ' + c.name} className="inline-grid h-8 w-8 place-items-center rounded-lg text-[#1fa855] hover:bg-gray-50"><MessageCircle size={16}/></a>}</td>
            </tr>)}</tbody></table></div></>
      : <div className="py-14 text-center"><Users size={44} className="mx-auto text-gray-300"/><p className="mt-3 font-semibold text-gray-800">Nenhum cliente encontrado</p><p className="text-sm text-gray-500">Tente outra busca ou adicione um novo cliente.</p>
          <button type="button" onClick={() => setCriar(true)} className="mt-4 rounded-xl bg-gray-900 px-5 py-3 text-sm font-bold text-white">Criar cliente</button></div>}
    </div>
    {criar && <ClienteForm onClose={() => setCriar(false)}/>}
  </div>
}
