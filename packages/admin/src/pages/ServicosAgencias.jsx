import { duracaoCurta } from '../../../shared/duracao.mjs'
import { useState } from 'react'
import { useQueries, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, X, Store, Clock, MapPin, Pencil } from 'lucide-react'
import { linkDoMapa } from '../../../api/src/lib/embarque.js'
import { api } from '../lib/api'
import EditarServicoAgencia from '../components/catalogo/EditarServicoAgencia'
import StatusCatalogo from '../components/ui/StatusCatalogo'
import { agenciasCriadoras, filtrarPorAgencia } from '../lib/filtroServicosAgencias'

// Serviços de agências: fila de aprovação. Aprovado, o serviço aparece no app
// para todos e na lojinha da agência; os pedidos de cotação vão só para ela.
const ABAS = [['pending', 'Aguardando'], ['approved', 'Aprovados'], ['rejected', 'Recusados']]
const TIPO = { passeio: 'Passeio', rota: 'Translado', veiculo: 'Veículo ou opcional' }
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number(v) % 1 ? 2 : 0 })

export default function ServicosAgencias() {
  const qc = useQueryClient()
  const [aba, setAba] = useState('pending')
  const [agencia, setAgencia] = useState({ id: '', rotulo: '' })
  const [recusando, setRecusando] = useState(null)
  const [editando,setEditando]=useState(null)
  const [salvo,setSalvo]=useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState(null)
  // As opções de agência permanecem disponíveis nas três abas, mesmo quando
  // não há serviços dela na situação atual.
  const consultas = useQueries({ queries: ABAS.map(([status]) => ({
    queryKey: ['agency-services', status], queryFn: () => api.getAgencyServices(status), staleTime: 30_000,
  })) })
  const { data, isLoading, isError, refetch } = consultas[ABAS.findIndex(([status]) => status === aba)]
  const opcoes = agenciasCriadoras(consultas.flatMap(q => q.data?.services || []))
  if (agencia.id && !opcoes.some(a => a.id === agencia.id)) opcoes.push(agencia)
  const trocarAgencia = id => {
    setAgencia(opcoes.find(a => a.id === id) || { id: '', rotulo: '' })
    setRecusando(null); setMotivo(''); setErro(null)
  }
  const pronto = () => { setRecusando(null); setMotivo(''); setErro(null); qc.invalidateQueries({ queryKey: ['agency-services'] }) }
  const aprovar = useMutation({ mutationFn: id => api.approveAgencyService(id.id, id.tipo), onSuccess: pronto, onError: (e, x) => setErro({ id: x.id, texto: e.message }) })
  const recusar = useMutation({ mutationFn: ({ id, tipo, note }) => api.rejectAgencyService(id, note, tipo), onSuccess: pronto, onError: (e, x) => setErro({ id: x.id, texto: e.message }) })
  const alternar = useMutation({
    mutationFn: async ({ id, tipo, ativo }) => {
      const salvo = await api.setAgencyServiceActive(id, tipo, ativo)
      if (salvo?.is_active !== ativo) throw new Error('O servidor não confirmou o status do serviço.')
      return salvo
    },
    onSuccess: () => { setErro(null); return qc.invalidateQueries({ queryKey: ['agency-services'] }) },
    onError: (e, x) => setErro({ id: x.id, texto: e.message }),
  })
  const total = data?.services || []
  const lista = filtrarPorAgencia(total, agencia.id)

  return <div className="max-w-5xl mx-auto p-4 lg:p-6">
    <h1 className="text-xl font-bold text-gray-100">Serviços de agências</h1>
    <p className="text-sm text-gray-500">Passeios, translados e veículos criados pelas agências. Aprovados, aparecem na loja da agência e no site oficial, no meio dos outros. No site oficial, a agência que criou tem 15 minutos para aceitar antes das outras.</p>
    <nav className="mt-4 flex gap-2 border-b border-gray-800" aria-label="Situação">
      {ABAS.map(([k, rot]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => { setAba(k); setRecusando(null); setMotivo(''); setErro(null) }} className={'-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ' + (aba === k ? 'border-brand text-gray-100' : 'border-transparent text-gray-500')}>{rot}</button>)}
    </nav>
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <label className="min-w-0 w-full sm:max-w-xs text-sm font-semibold text-gray-300">
        Agência criadora
        <select value={agencia.id} onChange={e => trocarAgencia(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-base text-gray-100">
          <option value="">Todas as agências</option>
          {opcoes.map(a => <option key={a.id} value={a.id}>{a.rotulo}</option>)}
        </select>
      </label>
      {agencia.id && <button type="button" onClick={() => trocarAgencia('')} className="rounded-lg border border-gray-700 px-3 py-2.5 text-sm font-semibold text-gray-300">Limpar filtro</button>}
      {!isLoading && !isError && data?.available !== false && <p className="pb-2 text-xs text-gray-500" aria-live="polite">{lista.length} de {total.length} {total.length === 1 ? 'serviço' : 'serviços'}</p>}
    </div>
    {consultas.some(q => q.isError) && !isError && <p className="mt-2 text-xs text-amber-300">Algumas agências podem não aparecer no filtro. Na aba com erro, tente carregar novamente.</p>}
    {salvo&&<p role="status" className="mt-3 rounded-lg bg-emerald-900/30 p-3 text-sm text-emerald-200">Alterações salvas. O serviço continua pertencendo à agência.</p>}
    {data?.available === false && <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">A migração dos serviços de agência ainda não foi aplicada no banco.</p>}
    {isLoading ? <p className="mt-6 text-sm text-gray-500">Carregando…</p> : isError ? <div role="alert" className="mt-6 rounded-lg border border-gray-800 p-4 text-sm text-gray-300">Não foi possível carregar os serviços. <button type="button" className="font-semibold text-brand underline" onClick={() => refetch()}>Tentar novamente</button></div> : !lista.length ? <div className="mt-10 text-center text-gray-500"><Store className="mx-auto mb-2 text-gray-600" size={36}/>{agencia.id ? 'Nenhum serviço desta agência nesta situação.' : 'Nada por aqui.'}</div> :
      <ul className="mt-4 grid gap-3 lg:grid-cols-2">{lista.map(s => <li key={s.id} className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900">
        <div className="flex gap-3 p-4">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-gray-800">{s.cover_image_url ? <img src={s.cover_image_url} alt="" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-gray-300"><Store size={22}/></div>}</div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-gray-500">{TIPO[s.tipo] || TIPO.passeio} · {s.agency?.full_name || 'Agência'}</p>
            <h2 className="font-bold text-gray-100">{s.name}</h2>
            <p className="mt-0.5 text-sm text-gray-400">{s.short_description}</p>
            <p className="mt-1 text-xs text-gray-500">{s.tipo === 'veiculo' ? 'Só nos serviços da agência' : s.quote_only ? 'Sob cotação' : s.price_from ? 'a partir de ' + brl(s.price_from) : 'Sem preço'}{duracaoCurta(s.duration_hours) ? ' · ' + duracaoCurta(s.duration_hours) : ''} · <Clock size={11} className="inline" aria-hidden="true"/> {new Date(s.created_at).toLocaleDateString('pt-BR')}</p>
          </div>
        </div>
        {(s.precos?.length > 0 || s.preco_pessoa) && <ul className="space-y-0.5 border-t border-gray-800 px-4 py-2 text-sm text-gray-400">
          {s.preco_pessoa && <li className="flex justify-between gap-3"><span>Compartilhado, por pessoa</span><span className="shrink-0 font-semibold text-gray-200">{brl(s.preco_pessoa)}</span></li>}
          {s.precos.map((p, i) => <li key={i} className="flex justify-between gap-3"><span>{p.nome}{p.pendente && <span className="ml-1.5 text-xs font-semibold text-amber-400">veículo aguardando aprovação</span>}</span><span className="shrink-0 font-semibold text-gray-200">{brl(p.preco)}</span></li>)}</ul>}
        {[s.embarque, ...(s.outros_embarques || [])].filter(Boolean).map((e, i, lista) => <div key={e.nome} className="flex items-start gap-2 border-t border-gray-800 px-4 py-2 text-sm text-gray-300"><MapPin size={15} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/>
          <div className="min-w-0"><p className="break-words"><b>Embarque{lista.length > 1 && ` ${i + 1}`}:</b> {e.nome}</p>{e.orientacao && <p className="whitespace-pre-line text-xs text-gray-400">{e.orientacao}</p>}
            {linkDoMapa(e) && <a href={linkDoMapa(e)} target="_blank" rel="noreferrer" className="text-xs font-semibold text-brand underline">Conferir no mapa</a>}</div></div>)}
        {(s.full_description || s.includes_text || s.excludes_text) && <details className="border-t border-gray-800 px-4 py-2 text-sm text-gray-300"><summary className="cursor-pointer font-semibold text-gray-400">Detalhes</summary>
          {s.full_description && <p className="mt-2 whitespace-pre-line">{s.full_description}</p>}
          {s.includes_text && <p className="mt-2"><b>Inclui:</b> {s.includes_text}</p>}{s.excludes_text && <p className="mt-1"><b>Não inclui:</b> {s.excludes_text}</p>}</details>}
        {s.status === 'rejected' && s.approval_note && <p className="border-t border-gray-800 px-4 py-2 text-sm text-red-400">Motivo: {s.approval_note}</p>}
        {erro?.id === s.id && <p role="alert" className="border-t border-gray-800 px-4 py-2 text-sm font-semibold text-red-400">{erro.texto}</p>}
        {recusando === s.id ? <div className="border-t border-gray-800 p-4">
          <label className="block text-sm font-semibold text-gray-300">Motivo (a agência vai ver)
            <textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={2} maxLength={300} className="mt-1 block w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-gray-100"/></label>
          <div className="mt-2 flex gap-2"><button type="button" onClick={() => setRecusando(null)} className="flex-1 rounded-lg border border-gray-800 py-2 text-sm font-bold text-gray-300">Cancelar</button>
            <button type="button" disabled={recusar.isPending} onClick={() => recusar.mutate({ id: s.id, tipo: s.tipo, note: motivo })} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-bold text-white">Recusar</button></div>
        </div> : <div className="flex flex-wrap gap-2 border-t border-gray-800 p-3">
          <button type="button" onClick={()=>{setSalvo(false);setEditando(s)}} className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-700 py-2 text-sm font-bold text-gray-200"><Pencil size={15} aria-hidden="true"/>Editar</button>
          {s.status === 'approved' && <StatusCatalogo ativo={s.is_active === true} nome={s.name} disabled={alternar.isPending} onChange={ativo => alternar.mutate({ id: s.id, tipo: s.tipo, ativo })} />}
          {s.status !== 'rejected' && <button type="button" onClick={() => { setRecusando(s.id); setMotivo('') }} className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-800 py-2 text-sm font-bold text-gray-300"><X size={15} aria-hidden="true"/>{s.status === 'approved' ? 'Revogar aprovação' : 'Recusar'}</button>}
          {s.status !== 'approved' && <button type="button" disabled={aprovar.isPending} onClick={() => aprovar.mutate({ id: s.id, tipo: s.tipo })} className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-sm font-bold text-white"><Check size={15} aria-hidden="true"/>Aprovar</button>}
        </div>}
      </li>)}</ul>}
    {editando&&<EditarServicoAgencia key={editando.tipo+editando.id} servico={editando} onClose={()=>setEditando(null)} onSaved={()=>{setEditando(null);setSalvo(true);pronto();qc.invalidateQueries({queryKey:['agency-service-edit']})}}/>}
  </div>
}
