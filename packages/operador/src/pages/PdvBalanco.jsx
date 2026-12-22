import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, TrendingUp, Banknote, Receipt, Wallet, Inbox, Loader2, FileText, CheckCircle2, Ban } from 'lucide-react'
import { api } from '../lib/api'
import { brl, hojeISO, ROTULO_FORMA, BotaoCaixa, MovimentoModal, ReciboModal } from '../components/pdv/comum'

// PDV › Balanço: transações do período (diário/semanal/mensal), resumo
// (balanço, vendas, gastos) e as abas Entradas · Saídas · A receber · A pagar.
// Segunda aba: os fechamentos de caixa.
const ABAS = [['entradas', 'Entradas'], ['saidas', 'Saídas'], ['receber', 'A receber'], ['pagar', 'A pagar']]
const filtroAba = { entradas: m => m.kind !== 'despesa' && m.status === 'paid', saidas: m => m.kind === 'despesa' && m.status === 'paid',
  receber: m => m.kind !== 'despesa' && m.status === 'pending', pagar: m => m.kind === 'despesa' && m.status === 'pending' }

export default function PdvBalanco() {
  const [vista, setVista] = useState('transacoes')
  const [periodoSel, setPeriodo] = useState('diario')
  const [data, setData] = useState(hojeISO())
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState('entradas')
  const [modal, setModal] = useState(null)
  const qc = useQueryClient()
  const { data: r, isLoading } = useQuery({ queryKey: ['pdv', 'movimentos', periodoSel, data, busca], queryFn: () => api.pdvMovimentos({ periodo: periodoSel, data, q: busca }), enabled: vista === 'transacoes' })
  const { data: caixas = [] } = useQuery({ queryKey: ['pdv', 'caixas'], queryFn: () => api.pdvCaixas(), enabled: vista === 'fechamentos' })
  const acao = useMutation({ mutationFn: ({ id, status }) => api.pdvAtualizarMovimento(id, { status }), onSuccess: () => qc.invalidateQueries({ queryKey: ['pdv'] }) })
  const res = r?.resumo || {}
  const lista = (r?.movimentos || []).filter(filtroAba[aba])
  const cards = [[TrendingUp, 'Balanço', res.balanco, 'bg-emerald-50 text-emerald-700', 'text-gray-900'], [Banknote, 'Vendas totais', res.vendas, 'bg-emerald-50 text-emerald-700', 'text-emerald-700'], [Receipt, 'Gastos totais', res.gastos, 'bg-red-50 text-red-600', 'text-red-600']]

  return <div className="min-h-[calc(100vh-64px)]">
    <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-4 py-3 lg:px-6">
      <h1 className="mr-auto text-xl font-bold text-gray-900">Balanço</h1>
      <BotaoCaixa/>
    </div>
    <div className="p-4 lg:p-6">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1">
        {[['transacoes', 'Transações'], ['fechamentos', 'Fechamentos de caixa']].map(([k, rot]) => <button key={k} type="button" aria-pressed={vista === k} onClick={() => setVista(k)}
          className={'rounded-lg py-2.5 text-sm font-semibold ' + (vista === k ? 'bg-gray-900 text-white' : 'text-gray-500')}>{rot}</button>)}
      </div>

      {vista === 'transacoes' ? <>
        <div className="mt-4 flex flex-wrap gap-2">
          <select value={periodoSel} onChange={e => setPeriodo(e.target.value)} aria-label="Período" className="h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold">
            <option value="diario">Diário</option><option value="semanal">Semanal</option><option value="mensal">Mensal</option></select>
          <input type="date" value={data} onChange={e => setData(e.target.value || hojeISO())} aria-label="Data" className="h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm"/>
          <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 lg:max-w-sm"><Search size={17} className="text-gray-400" aria-hidden="true"/>
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pesquisar cliente, serviço ou recibo" aria-label="Pesquisar movimentos" className="h-11 flex-1 bg-transparent text-sm outline-none"/></label>
        </div>
        {r?.available === false && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">O PDV ainda não foi liberado no banco. Avise o administrador.</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">{cards.map(([Ic, rot, v, bolinha, cor]) => <div key={rot} className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <span className={'grid h-12 w-12 place-items-center rounded-full ' + bolinha}><Ic size={22} aria-hidden="true"/></span>
          <div><p className="text-sm font-semibold text-gray-600">{rot}</p><p className={'text-xl font-bold ' + cor}>{brl(v)}</p></div></div>)}</div>
        {(res.a_receber > 0 || res.a_pagar > 0) && <p className="mt-2 text-sm text-gray-500">A receber: <strong className="text-gray-800">{brl(res.a_receber)}</strong> · A pagar: <strong className="text-gray-800">{brl(res.a_pagar)}</strong></p>}

        <nav className="mt-5 grid grid-cols-4 border-b border-gray-200" aria-label="Tipo de movimento">{ABAS.map(([k, rot]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)}
          className={'-mb-px border-b-[3px] py-3 text-sm font-semibold ' + (aba === k ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500')}>{rot}</button>)}</nav>

        {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div>
        : lista.length ? <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white">{lista.map(m => <li key={m.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-gray-900">{m.description || (m.items || []).map(i => i.name).join(', ')}</p>
              <p className="text-xs text-gray-500">{new Date(m.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {ROTULO_FORMA[m.payment_method]}{m.customer_name ? ' · ' + m.customer_name : ''} · {m.code}</p></div>
            <p className={'font-bold ' + (m.kind === 'despesa' ? 'text-red-600' : 'text-emerald-700')}>{m.kind === 'despesa' ? '−' : '+'}{brl(m.total)}</p>
            <div className="flex gap-1">
              {m.status === 'pending' && <button type="button" onClick={() => acao.mutate({ id: m.id, status: 'paid' })} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"><CheckCircle2 size={13} aria-hidden="true"/>{m.kind === 'despesa' ? 'Paguei' : 'Recebi'}</button>}
              {m.kind !== 'despesa' && <button type="button" onClick={() => setModal({ recibo: m.id })} aria-label="Ver recibo" className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-600"><FileText size={14}/></button>}
              <button type="button" onClick={() => { if (window.confirm('Cancelar este movimento?')) acao.mutate({ id: m.id, status: 'cancelled' }) }} aria-label="Cancelar movimento" className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-400 hover:text-red-600"><Ban size={14}/></button>
            </div>
          </li>)}</ul>
        : <div className="py-14 text-center"><Inbox size={44} className="mx-auto text-gray-300"/><p className="mt-3 text-gray-600">Você não tem registros nesta data.</p>
            <div className="mt-4 flex justify-center gap-2"><button type="button" onClick={() => setModal('venda_livre')} className="rounded-xl bg-gray-900 px-5 py-3 text-sm font-bold text-white">Criar um movimento</button>
              <button type="button" onClick={() => setModal('despesa')} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-bold text-gray-700">Nova despesa</button></div></div>}
      </> : <div className="mt-4">
        {caixas.length ? <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white">{caixas.map(c => { const dif = Math.round((Number(c.counted_amount) - Number(c.expected_amount)) * 100) / 100
          return <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
            <Wallet size={20} className="text-gray-400" aria-hidden="true"/>
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-gray-900">{new Date(c.opened_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} → {new Date(c.closed_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
              <p className="text-xs text-gray-500">Inicial {brl(c.opening_amount)} · Esperado {brl(c.expected_amount)} · Contado {brl(c.counted_amount)}{c.notes ? ' · ' + c.notes : ''}</p></div>
            <span className={'rounded-full px-2.5 py-1 text-xs font-bold ' + (dif === 0 ? 'bg-emerald-50 text-emerald-700' : dif > 0 ? 'bg-sky-50 text-sky-700' : 'bg-red-50 text-red-700')}>{dif === 0 ? 'Bateu' : dif > 0 ? 'Sobrou ' + brl(dif) : 'Faltou ' + brl(-dif)}</span>
          </li> })}</ul> : <div className="py-14 text-center"><Wallet size={44} className="mx-auto text-gray-300"/><p className="mt-3 text-gray-600">Nenhum caixa fechado ainda.</p></div>}
      </div>}
    </div>
    {(modal === 'venda_livre' || modal === 'despesa') && <MovimentoModal tipo={modal} onClose={() => setModal(null)}/>}
    {modal?.recibo && <ReciboModal movimentoId={modal.recibo} onClose={() => setModal(null)}/>}
  </div>
}
