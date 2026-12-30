import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Search, Settings2, Store } from 'lucide-react'
import VerifiedBadge from '../../../turista/src/components/VerifiedBadge.jsx'
import { api } from '../lib/api'
import { AjustesMensalidade, GerirMensalidade, brl, nomeDoPlano, textoMensalidade } from '../components/Mensalidade'
import { ServicosDaAgencia } from '../components/ServicosLiberados'
import { EditarTaxaAgencia, EditarTaxaPadrao, RecebimentoNaHora, ResumoTaxas, TaxaDaAgencia, useTaxas } from '../components/Taxas'

// Tudo o que é combinado com cada agência: mensalidade (em dia ou vencida), taxa da
// Turiva nas vendas, loja no ar e loja personalizada (o app com a marca dela).
const SITE = (import.meta.env.VITE_TURISTA_URL || 'https://turivabrasil.com').replace(/\/$/, '')

const FILTROS = [
  ['todas', 'Todas', () => true],
  ['avisou', 'Disseram que pagaram', m => !!m?.avisou_pagamento_em],
  ['vencidas', 'Vencidas', m => !!m?.bloqueada],
  ['semana', 'Vencem em 7 dias', m => m?.controlada && m.dias !== null && m.dias >= 0 && m.dias <= 7],
  ['sem', 'Sem cobrança', m => !m?.controlada],
  ['essencial', 'Essencial', m => m?.pacote === 'essencial'],
  ['completo', 'Completo', m => m?.pacote === 'completo'],
]
const comBloqueio = s => s.servicos_bloqueados?.length > 0
// Quem avisou que pagou vem primeiro; depois, do vencimento mais antigo ao mais distante.
const urgencia = m => m?.avisou_pagamento_em ? -1e6 : !m?.controlada ? 1e6 : m.dias === null ? 1e5 : m.dias

export default function LojasAgencias() {
  const qc = useQueryClient()
  const [busca, setBusca] = useState('')
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['agency-stores'], queryFn: () => api.getAgencyStores() })
  const mens = useQuery({ queryKey: ['mensalidades'], queryFn: () => api.getMensalidades(), refetchInterval: 60_000 })
  const [filtro, setFiltro] = useState('todas')
  const [gerir, setGerir] = useState(null)
  const [ajustes, setAjustes] = useState(false)
  const taxas = useTaxas(), [taxa, setTaxa] = useState(null) // null | 'padrao' | agência
  const de = id => mens.data?.agencias?.[id]
  const planos = !!mens.data?.planos_prontos
  const mudar = useMutation({
    mutationFn: ({ id, valor }) => api.setAgencyStore(id, valor),
    onSuccess: r => qc.setQueryData(['agency-stores'], d => ({ ...d, stores: d.stores.map(s => s.id === r.id ? r : s) })),
  })
  const comTaxaPropria = s => taxas.data?.agencias?.[s.id] != null || taxas.data?.sinais?.[s.id] != null
  const proprias = (data?.stores || []).filter(comTaxaPropria).length
  const chip = (k, texto) => <button key={k} type="button" aria-pressed={filtro === k} onClick={() => setFiltro(k)}
    className={'h-9 shrink-0 rounded-full px-3 text-sm font-semibold ' + (filtro === k ? 'bg-gray-100 text-gray-900' : 'bg-gray-800 text-gray-300')}>{texto}</button>
  const q = busca.trim().toLowerCase()
  const lojas = (data?.stores || []).filter(s => !q || (s.name + ' ' + (s.slug || '')).toLowerCase().includes(q))
    .filter(s => filtro === 'taxa' ? comTaxaPropria(s) : filtro === 'servicos' ? comBloqueio(s) : FILTROS.find(f => f[0] === filtro)[2](de(s.id)))
    .sort((a, b) => urgencia(de(a.id)) - urgencia(de(b.id)))

  return <div className="max-w-5xl mx-auto p-4 lg:p-6">
    <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:items-start"><div className="min-w-0 sm:flex-1"><h1 className="text-xl font-bold text-gray-100">Mensalidade, taxas e lojas</h1>
      <p className="text-sm text-gray-500">Quando a mensalidade vence, a agência só conclui o que já está em aberto e a loja sai do ar. Registre o pagamento para liberar.</p></div>
      {mens.data?.available && <button type="button" onClick={() => setAjustes(true)} className="flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-lg border border-gray-700 px-3 text-sm font-semibold text-gray-200 sm:w-auto"><Settings2 size={16}/>Pix e valor</button>}</div>
    {mens.data?.available === false && <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">A mensalidade ainda não foi liberada no banco. Falta rodar o comando no Supabase.</p>}
    {mens.isError && <p role="alert" className="mt-4 text-sm font-semibold text-red-400">Não foi possível carregar as mensalidades. <button type="button" onClick={() => mens.refetch()} className="underline">Tentar de novo</button></p>}
    {mens.data?.available && !mens.data.ajustes.pix_chave && mens.data.ajustes.pix_automatico !== 'true' && <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">Cadastre a chave Pix em “Pix e valor”: é ela que a agência vê na hora de pagar.</p>}
    {mens.data?.available && <p className="mt-4 text-sm text-gray-400">Recebido neste mês: <strong className="text-gray-100">{brl(mens.data.recebido_mes)}</strong></p>}
    <ResumoTaxas consulta={taxas} onEditar={() => setTaxa('padrao')}/>
    <RecebimentoNaHora consulta={taxas}/>
    <div className="scrollbar-hide -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filtrar">{FILTROS.filter(([k]) => planos || !['essencial', 'completo'].includes(k)).map(([k, r, f]) => chip(k, r + (k !== 'todas' && mens.data ? ' ' + (data?.stores || []).filter(s => f(de(s.id))).length : '')))}
      {taxas.data && chip('taxa', `Taxa própria ${proprias}`)}{(filtro === 'servicos' || data?.stores?.some(comBloqueio)) && chip('servicos', `Serviço bloqueado ${data.stores.filter(comBloqueio).length}`)}</div>
    <label className="relative mt-4 block max-w-sm"><span className="sr-only">Buscar agência</span>
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true"/>
      <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar agência" className="h-10 w-full rounded-lg border border-gray-700 bg-gray-800 pl-9 pr-3 text-sm text-gray-100"/></label>
    {mudar.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-400">{mudar.error.message}</p>}
    {data?.available === false && <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">A lojinha ainda não foi liberada no banco.</p>}
    {isLoading ? <p className="mt-6 text-sm text-gray-500">Carregando…</p>
      : isError ? <div className="mt-6 text-sm text-gray-400">Não foi possível carregar as lojas. <button type="button" onClick={() => refetch()} className="font-bold text-brand">Tentar de novo</button></div>
      : !lojas.length ? <div className="mt-10 text-center text-gray-500"><Store className="mx-auto mb-2 text-gray-600" size={36}/>Nenhuma agência encontrada.</div>
      : <ul className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">{lojas.map(s => <li key={s.id} className="min-w-0 rounded-2xl border border-gray-800 bg-gray-900 p-4"><div className="flex min-w-0 items-center gap-3">
        {s.photo ? <img src={s.photo} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover"/> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gray-800 font-bold text-gray-300">{s.name?.[0]}</span>}
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1 font-bold text-gray-100"><span className="truncate">{s.name}</span><VerifiedBadge tipo="agencia" size={16} /></h2>
          <p className="truncate text-xs text-gray-500">{s.slug ? <a href={SITE + '/loja/' + s.slug} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-gray-300">/loja/{s.slug}<ExternalLink size={11} aria-hidden="true"/></a> : 'Sem endereço'}</p>
          <p className={'mt-0.5 text-xs font-semibold ' + (s.active && !de(s.id)?.bloqueada ? 'text-emerald-400' : 'text-gray-500')}>{de(s.id)?.bloqueada ? 'Loja bloqueada' : s.active ? 'Loja no ar' : 'Loja desligada'}</p>
        </div>
        <button type="button" role="switch" aria-checked={s.personalizada} aria-label={'Loja personalizada de ' + s.name}
          disabled={mudar.isPending} onClick={() => mudar.mutate({ id: s.id, valor: !s.personalizada })} className="flex shrink-0 flex-col items-center gap-1 disabled:opacity-50">
          <span className={'relative h-6 w-11 rounded-full transition-colors ' + (s.personalizada ? 'bg-emerald-600' : 'bg-gray-700')}><span className={'absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ' + (s.personalizada ? 'translate-x-[22px]' : 'translate-x-0.5')}/></span>
          <span className="text-[10px] text-gray-500">Personalizada</span>
        </button></div>
        {mens.data?.available && <div className="mt-3 flex items-center gap-3 border-t border-gray-800 pt-3">
          <p className={'min-w-0 flex-1 text-sm font-semibold ' + textoMensalidade(de(s.id)).cor}>{nomeDoPlano(de(s.id)) && <span className="mb-0.5 block text-gray-100">Plano {nomeDoPlano(de(s.id))}</span>}{textoMensalidade(de(s.id)).texto}
            {de(s.id)?.avisou_pagamento_em && <span className="mt-0.5 block text-xs text-sky-300">Avisou que pagou{de(s.id).pacote_pedido ? ` o ${nomeDoPlano({ pacote: de(s.id).pacote_pedido })}` : ''}{de(s.id).periodo_pedido === 'anual' ? ' por 1 ano' : ''}. Confira e registre.</span>}</p>
          <button type="button" onClick={() => setGerir(s)} className={'h-10 shrink-0 rounded-lg px-3 text-sm font-bold ' + (de(s.id)?.bloqueada || de(s.id)?.avisou_pagamento_em ? 'bg-emerald-600 text-white' : 'border border-gray-700 text-gray-200')}>{de(s.id)?.controlada ? 'Mensalidade' : 'Iniciar'}</button>
        </div>}
        {taxas.data && <TaxaDaAgencia t={taxas.data} agencia={s} completo={de(s.id)?.pacote === 'completo'} onEditar={() => setTaxa(s)}/>}
        {Array.isArray(s.servicos_bloqueados) && <div className="mt-3 border-t border-gray-800 pt-3"><p className="mb-2 text-xs font-semibold text-gray-400">Serviços que a agência pode fazer</p><ServicosDaAgencia agencia={s}/></div>}
      </li>)}</ul>}
    {taxa === 'padrao' && <EditarTaxaPadrao t={taxas.data} quantas={(data?.stores?.length || 0) - proprias} proprias={proprias} onClose={() => setTaxa(null)}/>}
    {taxa && taxa !== 'padrao' && <EditarTaxaAgencia t={taxas.data} agencia={taxa} completo={de(taxa.id)?.pacote === 'completo'} onClose={() => setTaxa(null)}/>}
    {gerir && <GerirMensalidade agencia={gerir} m={de(gerir.id)} ajustes={mens.data?.ajustes} planos={planos} onClose={() => setGerir(null)}/>}
    {ajustes && <AjustesMensalidade atual={mens.data.ajustes} pixDisponivel={mens.data.pix_disponivel} planos={planos} anual={!!mens.data.anual} onClose={() => setAjustes(false)}/>}
  </div>
}
