import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, TrendingUp, Banknote, Receipt, Wallet, Inbox, Loader2, FileText, CheckCircle2, Ban } from 'lucide-react'
import { api } from '../lib/api'
import { brl, diaTurnoISO, ROTULO_FORMA, BotaoCaixa, MovimentoModal, ReciboModal, BaixaModal, Modal, campo } from '../components/pdv/comum'
import Turno, { dh } from '../components/pdv/Turno'
import { useAuth } from '../contexts/AuthContext'
import { useEquipe } from '../components/vendedores/AtendidaPor'
import { ehVendedor } from '../lib/vendedores'
import { casa } from '../lib/cooperativa'

// PDV › Balanço: transações do período (diário/semanal/mensal), resumo
// (balanço, vendas, gastos) e as abas Entradas · Saídas · A receber · A pagar.
// Segunda aba: os fechamentos de caixa.
const ABAS = [['entradas', 'Entradas'], ['saidas', 'Saídas'], ['receber', 'A receber'], ['pagar', 'A pagar']]
const filtroAba = { entradas: m => m.kind !== 'despesa' && m.status === 'paid', saidas: m => m.kind === 'despesa' && m.status === 'paid',
  receber: m => m.kind !== 'despesa' && m.status === 'pending', pagar: m => m.kind === 'despesa' && m.status === 'pending' }

export default function PdvBalanco({ abas, onVender }) {
  const [vista, setVista] = useState('transacoes')
  const [periodoSel, setPeriodo] = useState('diario')
  const [data, setData] = useState(diaTurnoISO())
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState('entradas')
  const [modal, setModal] = useState(null)
  const qc = useQueryClient()
  // Agência com equipe: o extrato filtra por pessoa ('' = todos, 'agencia' = só ela).
  const { user } = useAuth(), equipe = useEquipe(), [quem, setQuem] = useState('')
  const pedeCancelar = ehVendedor(user) && !user.vendedor?.pode_cancelar
  const { data: r, isLoading } = useQuery({ queryKey: ['pdv', 'movimentos', periodoSel, data, busca, quem], queryFn: () => api.pdvMovimentos({ periodo: periodoSel, data, q: busca, vendedor: quem }), enabled: vista === 'transacoes' })
  const { data: caixas = [] } = useQuery({ queryKey: ['pdv', 'caixas', quem], queryFn: () => api.pdvCaixas({ vendedor: quem }), enabled: vista === 'turnos' })
  const { data: cx } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa(), enabled: vista === 'turnos' })
  const acao = useMutation({ mutationFn: ({ id, status }) => api.pdvAtualizarMovimento(id, { status }), onSuccess: () => qc.invalidateQueries({ queryKey: ['pdv'] }), onError: (e) => window.alert(e.message || 'Não foi possível atualizar.') })
  const res = r?.resumo || {}
  const lista = (r?.movimentos || []).filter(filtroAba[aba])
  const cards = [[TrendingUp, 'Balanço', res.balanco, 'bg-emerald-50 text-emerald-700', 'text-gray-900'], [Banknote, 'Vendas totais', res.vendas, 'bg-emerald-50 text-emerald-700', 'text-emerald-700'], [Receipt, 'Gastos totais', res.gastos, 'bg-red-50 text-red-600', 'text-red-600']]

  return <div className="-mx-4 min-h-[calc(100vh-64px)] lg:mx-0">
    <h1 className="sr-only">Extrato</h1>
    <div className="lg:flex lg:flex-wrap lg:items-center lg:gap-2">
      {abas}
      <div className="flex justify-end px-4 pt-3 lg:ml-auto lg:p-0"><BotaoCaixa compacto/></div>
    </div>
    <div className="p-4 lg:px-0 lg:pb-0">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1 lg:w-80">
        {[['transacoes', 'Transações'], ['turnos', 'Turnos']].map(([k, rot]) => <button key={k} type="button" aria-pressed={vista === k} onClick={() => setVista(k)}
          className={'rounded-lg py-2.5 text-sm font-semibold ' + (vista === k ? 'bg-gray-900 text-white' : 'text-gray-500')}>{rot}</button>)}
      </div>

      {equipe.length > 0 && <select value={quem} onChange={e => setQuem(e.target.value)} aria-label="De quem" className="mt-3 h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold lg:w-80">
        <option value="">{user?.cooperativa ? 'Cooperativa e equipe' : 'Agência e vendedores'}</option><option value="agencia">Só a {casa(user)}</option>{equipe.map(v => <option key={v.id} value={v.id}>{v.nome}</option>)}</select>}

      {vista === 'transacoes' ? <>
        <div className="mt-4 grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
          <select value={periodoSel} onChange={e => setPeriodo(e.target.value)} aria-label="Período" className="h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold">
            <option value="diario">Diário</option><option value="semanal">Semanal</option><option value="mensal">Mensal</option></select>
          <input type="date" value={data} onChange={e => setData(e.target.value || diaTurnoISO())} aria-label="Data" className="h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm"/>
          <p className="col-span-2 -mt-1 text-[11px] text-gray-500 lg:order-last lg:w-full">O dia do caixa vai de 01:00 às 00:59 (fim do turno).</p>
          <label className="col-span-2 flex flex-1 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 lg:max-w-sm"><Search size={17} className="text-gray-400" aria-hidden="true"/>
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pesquisar cliente, serviço ou recibo" aria-label="Pesquisar movimentos" className="h-11 flex-1 bg-transparent text-sm outline-none"/></label>
        </div>
        {r?.available === false && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">O PDV ainda não foi liberado no banco. Avise o administrador.</p>}
        {/* Celular: resumo num cartão escuro, como nos apps de banco */}
        <div className="mt-4 rounded-3xl bg-[#121214] p-4 text-white lg:hidden">
          <p className="text-[12px] uppercase tracking-wide text-white/50">Balanço {({ diario: 'do dia', semanal: 'da semana', mensal: 'do mês' })[periodoSel]}</p>
          <p className="text-[26px] font-bold leading-tight">{brl(res.balanco)}</p>
          {(res.repasses > 0 || res.repasses_pendentes > 0) && <p className="text-[12px] text-white/60">Líquido após repasses aos executores: <strong className="text-emerald-400">{brl(res.liquido)}</strong></p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[12px] text-white/60">Vendas</p><p className="font-bold text-emerald-400">{brl(res.vendas)}</p></div>
            <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[12px] text-white/60">Gastos</p><p className="font-bold text-red-400">{brl(res.gastos)}</p></div>
            <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[12px] text-white/60">A receber</p><p className="font-bold text-amber-300">{brl(res.a_receber)}</p></div>
            <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[12px] text-white/60">A pagar</p><p className="font-bold text-white/90">{brl(res.a_pagar)}</p></div>
          </div>
        </div>
        <div className="mt-4 hidden gap-3 sm:grid-cols-3 lg:grid">{cards.map(([Ic, rot, v, bolinha, cor]) => <div key={rot} className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <span className={'grid h-12 w-12 place-items-center rounded-full ' + bolinha}><Ic size={22} aria-hidden="true"/></span>
          <div><p className="text-sm font-semibold text-gray-600">{rot}</p><p className={'text-xl font-bold ' + cor}>{brl(v)}</p></div></div>)}</div>
        {(res.repasses > 0 || res.repasses_pendentes > 0) && <p className="mt-2 hidden text-sm text-gray-500 lg:block">Repasses aos executores: <strong className="text-gray-800">{brl(res.repasses + res.repasses_pendentes)}</strong> · Líquido: <strong className="text-emerald-700">{brl(res.liquido)}</strong></p>}
        {(res.a_receber > 0 || res.a_pagar > 0) && <p className="mt-2 hidden text-sm text-gray-500 lg:block">A receber: <strong className="text-gray-800">{brl(res.a_receber)}</strong> · A pagar: <strong className="text-gray-800">{brl(res.a_pagar)}</strong></p>}

        <nav className="mt-5 grid grid-cols-4 border-b border-gray-200" aria-label="Tipo de movimento">{ABAS.map(([k, rot]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)}
          className={'-mb-px border-b-[3px] py-3 text-sm font-semibold ' + (aba === k ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500')}>{rot}</button>)}</nav>

        {aba === 'pagar' && (r?.repasses_pendentes || []).length > 0 && <section className="mt-4 rounded-2xl border border-amber-200 bg-white">
          <p className="flex justify-between gap-3 border-b border-gray-100 p-3 text-sm font-bold text-gray-900"><span>Repasses a motoristas</span><span className="tabular-nums text-amber-700">{brl(r.repasses_pendentes.reduce((t, x) => t + x.valor, 0))}</span></p>
          <ul className="divide-y divide-gray-100">{r.repasses_pendentes.map(x => <li key={x.movimento_id + x.indice} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-gray-900">{x.executor || 'Executor'}</p>
              <p className="truncate text-xs text-gray-500">{x.servico} · {dh(x.criado_em)}</p>{!x.cliente_pagou && <p className="text-xs font-semibold text-amber-700">O cliente ainda não pagou</p>}</div>
            <strong className="text-sm tabular-nums">{brl(x.valor)}</strong>
            <button type="button" onClick={() => setModal({ baixa: { tipo: 'repasse', ...x } })} className="h-8 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white">Pagar</button></li>)}</ul>
        </section>}

        {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div>
        : lista.length ? <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white">{lista.map(m => <li key={m.id} className="flex items-start gap-3 p-3 lg:items-center">
            <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-semibold text-gray-900 lg:truncate">{m.description || (m.items || []).map(i => i.name).join(', ')}</p>
              <p className="text-xs text-gray-500">{new Date(m.paid_at || m.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{[ROTULO_FORMA[m.payment_method], m.customer_name, m.code, m.vendedor?.nome].filter(Boolean).map(t => ' · ' + t).join('')}</p>{m.detalhes?.cancelamento_pedido && m.status !== 'cancelled' && <p className="mt-1 w-fit rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Cancelamento pedido</p>}</div>
            <div className="flex shrink-0 flex-col items-end gap-1.5 lg:flex-row lg:items-center lg:gap-3">
            <p className={'font-bold ' + (m.kind === 'despesa' ? 'text-red-600' : 'text-emerald-700')}>{m.kind === 'despesa' ? '−' : '+'}{brl(m.total)}</p>
            <div className="flex gap-1">
              {m.status === 'pending' && <button type="button" onClick={() => setModal({ baixa: { mov: m } })} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"><CheckCircle2 size={13} aria-hidden="true"/>{m.kind === 'despesa' ? 'Paguei' : 'Recebi'}</button>}
              {m.kind !== 'despesa' && <button type="button" onClick={() => setModal({ recibo: m.id })} aria-label="Ver recibo" className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-600"><FileText size={14}/></button>}
              {m.status !== 'cancelled' && !(pedeCancelar && m.detalhes?.cancelamento_pedido) && !user?.vendedor?.pausado && <button type="button" onClick={() => { if (pedeCancelar) setModal({ pedir: m }); else if (window.confirm('Cancelar este movimento?')) acao.mutate({ id: m.id, status: 'cancelled' }) }} aria-label="Cancelar movimento" className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-400 hover:text-red-600"><Ban size={14}/></button>}
            </div></div>
          </li>)}</ul>
        : aba === 'pagar' && (r?.repasses_pendentes || []).length > 0 ? null
        : <div className="py-14 text-center"><Inbox size={44} className="mx-auto text-gray-300"/><p className="mt-3 text-gray-600">Você não tem registros nesta data.</p>
            {/* Lançar é na aba Vender: o extrato só consulta. */}
            {onVender && <button type="button" onClick={onVender} className="mt-4 rounded-xl bg-gray-900 px-5 py-3 text-sm font-bold text-white">Ir para Vender</button>}</div>}
      </> : <div className="mt-4">
        {(cx?.caixa || caixas.length > 0) && <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-100 bg-white">
          {!!cx?.caixa && (!quem || quem === 'agencia') && <Turno c={{ ...cx.caixa, closed_at: null }} onRecibo={id => setModal({ recibo: id })}/>}
          {caixas.map(c => <Turno key={c.id} c={c} onRecibo={id => setModal({ recibo: id })}/>)}</ul>}
        {!cx?.caixa && !caixas.length && <div className="py-14 text-center"><Wallet size={44} className="mx-auto text-gray-300"/><p className="mt-3 text-gray-600">Nenhum turno ainda. Abra o caixa para começar.</p></div>}
      </div>}
    </div>
    {(modal === 'venda_livre' || modal === 'despesa') && <MovimentoModal tipo={modal} onClose={() => setModal(null)}/>}
    {modal?.baixa && <BaixaModal baixa={modal.baixa} onClose={() => setModal(null)}/>}
    {modal?.pedir && <PedirCancelamento mov={modal.pedir} onClose={() => setModal(null)}/>}
    {modal?.recibo && <ReciboModal consulta movimentoId={modal.recibo} onClose={() => setModal(null)}/>}
  </div>
}

// Vendedor sem permissão para cancelar: pede, e quem decide é a agência.
function PedirCancelamento({ mov, onClose }) {
  const { user } = useAuth(), qc = useQueryClient(), [motivo, setMotivo] = useState('')
  const m = useMutation({ mutationFn: () => api.pdvAtualizarMovimento(mov.id, { status: 'cancelled', motivo: motivo.trim() || undefined }), onSuccess: () => qc.invalidateQueries({ queryKey: ['pdv'] }) })
  if (m.isSuccess) return <Modal titulo="Pedido enviado" onClose={onClose}><p className="text-sm text-gray-700">A {casa(user)} recebeu o pedido e avisa você quando decidir. Até lá, a venda continua valendo.</p><button type="button" onClick={onClose} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white">Fechar</button></Modal>
  return <Modal titulo="Pedir cancelamento" onClose={onClose}>
    <p className="text-sm text-gray-600">{[mov.code, mov.customer_name, brl(mov.total)].filter(Boolean).join(' · ')}</p>
    <label className="mt-3 block text-[13px] font-semibold text-gray-700">Motivo<textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={3} maxLength={200} placeholder="Ex.: cliente desistiu" className={campo + ' mt-1 h-auto py-2'}/></label>
    <p className="mt-2 text-[13px] text-gray-500">Quem cancela é a {casa(user)}.</p>
    {m.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}</p>}
    <button type="button" disabled={m.isPending || !motivo.trim()} onClick={() => m.mutate()} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-50">Enviar pedido</button>
  </Modal>
}
