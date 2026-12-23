import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, TrendingUp, Banknote, Receipt, Wallet, Inbox, Loader2, FileText, CheckCircle2, Ban } from 'lucide-react'
import { api } from '../lib/api'
import { brl, diaTurnoISO, ROTULO_FORMA, BotaoCaixa, MovimentoModal, ReciboModal, BaixaModal, Modal, campo, mascaraDinheiro, paraNumero } from '../components/pdv/comum'

// PDV › Balanço: transações do período (diário/semanal/mensal), resumo
// (balanço, vendas, gastos) e as abas Entradas · Saídas · A receber · A pagar.
// Segunda aba: os fechamentos de caixa.
const ABAS = [['entradas', 'Entradas'], ['saidas', 'Saídas'], ['receber', 'A receber'], ['pagar', 'A pagar']]
const filtroAba = { entradas: m => m.kind !== 'despesa' && m.status === 'paid', saidas: m => m.kind === 'despesa' && m.status === 'paid',
  receber: m => m.kind !== 'despesa' && m.status === 'pending', pagar: m => m.kind === 'despesa' && m.status === 'pending' }

export default function PdvBalanco({ embutido = false, onVender }) {
  const [vista, setVista] = useState('transacoes')
  const [periodoSel, setPeriodo] = useState('diario')
  const [data, setData] = useState(diaTurnoISO())
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState('entradas')
  const [modal, setModal] = useState(null)
  const qc = useQueryClient()
  const { data: r, isLoading } = useQuery({ queryKey: ['pdv', 'movimentos', periodoSel, data, busca], queryFn: () => api.pdvMovimentos({ periodo: periodoSel, data, q: busca }), enabled: vista === 'transacoes' })
  const { data: caixas = [] } = useQuery({ queryKey: ['pdv', 'caixas'], queryFn: () => api.pdvCaixas(), enabled: vista === 'turnos' })
  const { data: cx } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa(), enabled: vista === 'turnos' })
  const acao = useMutation({ mutationFn: ({ id, status }) => api.pdvAtualizarMovimento(id, { status }), onSuccess: () => qc.invalidateQueries({ queryKey: ['pdv'] }), onError: (e) => window.alert(e.message || 'Não foi possível atualizar.') })
  const res = r?.resumo || {}
  const lista = (r?.movimentos || []).filter(filtroAba[aba])
  const cards = [[TrendingUp, 'Balanço', res.balanco, 'bg-emerald-50 text-emerald-700', 'text-gray-900'], [Banknote, 'Vendas totais', res.vendas, 'bg-emerald-50 text-emerald-700', 'text-emerald-700'], [Receipt, 'Gastos totais', res.gastos, 'bg-red-50 text-red-600', 'text-red-600']]

  return <div className="min-h-[calc(100vh-64px)]">
    <div className="flex flex-wrap items-center gap-2 px-4 pt-3 lg:border-b lg:border-gray-200 lg:bg-white lg:px-6 lg:py-3">
      <h1 className={embutido ? 'sr-only' : 'mr-auto text-xl font-bold text-gray-900'}>Extrato</h1>{embutido && <span className="mr-auto" />}
      <BotaoCaixa compacto/>
    </div>
    <div className="p-4 lg:p-6">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1">
        {[['transacoes', 'Transações'], ['turnos', 'Turnos']].map(([k, rot]) => <button key={k} type="button" aria-pressed={vista === k} onClick={() => setVista(k)}
          className={'rounded-lg py-2.5 text-sm font-semibold ' + (vista === k ? 'bg-gray-900 text-white' : 'text-gray-500')}>{rot}</button>)}
      </div>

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
              <p className="text-xs text-gray-500">{new Date(m.paid_at || m.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{[ROTULO_FORMA[m.payment_method], m.customer_name, m.code].filter(Boolean).map(t => ' · ' + t).join('')}</p></div>
            <div className="flex shrink-0 flex-col items-end gap-1.5 lg:flex-row lg:items-center lg:gap-3">
            <p className={'font-bold ' + (m.kind === 'despesa' ? 'text-red-600' : 'text-emerald-700')}>{m.kind === 'despesa' ? '−' : '+'}{brl(m.total)}</p>
            <div className="flex gap-1">
              {m.status === 'pending' && <button type="button" onClick={() => setModal({ baixa: { mov: m } })} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"><CheckCircle2 size={13} aria-hidden="true"/>{m.kind === 'despesa' ? 'Paguei' : 'Recebi'}</button>}
              {m.kind !== 'despesa' && <button type="button" onClick={() => setModal({ recibo: m.id })} aria-label="Ver recibo" className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-600"><FileText size={14}/></button>}
              {m.status !== 'cancelled' && <button type="button" onClick={() => { if (window.confirm('Cancelar este movimento?')) acao.mutate({ id: m.id, status: 'cancelled' }) }} aria-label="Cancelar movimento" className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-400 hover:text-red-600"><Ban size={14}/></button>}
            </div></div>
          </li>)}</ul>
        : aba === 'pagar' && (r?.repasses_pendentes || []).length > 0 ? null
        : <div className="py-14 text-center"><Inbox size={44} className="mx-auto text-gray-300"/><p className="mt-3 text-gray-600">Você não tem registros nesta data.</p>
            {/* Lançar é na aba Vender: o extrato só consulta. */}
            {onVender && <button type="button" onClick={onVender} className="mt-4 rounded-xl bg-gray-900 px-5 py-3 text-sm font-bold text-white">Ir para Vender</button>}</div>}
      </> : <div className="mt-4 space-y-3">
        {cx?.caixa && <Turno c={{ ...cx.caixa, closed_at: null }} onRecibo={id => setModal({ recibo: id })}/>}
        {caixas.map(c => <Turno key={c.id} c={c} onRecibo={id => setModal({ recibo: id })}/>)}
        {!cx?.caixa && !caixas.length && <div className="py-14 text-center"><Wallet size={44} className="mx-auto text-gray-300"/><p className="mt-3 text-gray-600">Nenhum turno ainda. Abra o caixa para começar.</p></div>}
      </div>}
    </div>
    {(modal === 'venda_livre' || modal === 'despesa') && <MovimentoModal tipo={modal} onClose={() => setModal(null)}/>}
    {modal?.baixa && <BaixaModal baixa={modal.baixa} onClose={() => setModal(null)}/>}
    {modal?.recibo && <ReciboModal consulta movimentoId={modal.recibo} onClose={() => setModal(null)}/>}
  </div>
}

// Relatório de um turno (um caixa): do abrir ao fechar, quem fechou, vendas por
// forma, gastos, repasses, líquido, gaveta (esperado × contado) e, ao tocar,
// os lançamentos daquele turno.
const dh = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
function Turno({ c, onRecibo }) {
  const [aberto, setAberto] = useState(false)
  const [contar, setContar] = useState(false)
  const r = c.resumo || {}
  const andamento = !c.closed_at
  const auto = !andamento && (c.automatico || c.counted_amount == null)
  const semContagem = !andamento && c.counted_amount == null
  const dif = Math.round((Number(c.counted_amount) - Number(c.expected_amount)) * 100) / 100
  const { data: det, isLoading } = useQuery({ queryKey: ['pdv', 'turno', c.id], queryFn: () => api.pdvMovimentos({ caixa_id: c.id }), enabled: aberto })
  const selo = andamento ? ['Em andamento', 'bg-emerald-50 text-emerald-700'] : semContagem ? ['Falta contar', 'bg-amber-50 text-amber-700']
    : dif === 0 ? ['Bateu', 'bg-emerald-50 text-emerald-700'] : dif > 0 ? ['Sobrou ' + brl(dif), 'bg-sky-50 text-sky-700'] : ['Faltou ' + brl(-dif), 'bg-red-50 text-red-700']
  const linha = (rot, val, cls = 'text-gray-900') => <div className="flex justify-between gap-3 text-[13px]"><span className="text-gray-500">{rot}</span><span className={'font-semibold tabular-nums ' + cls}>{val}</span></div>
  return <article className="overflow-hidden rounded-2xl border border-gray-100 bg-white">
    <div className="p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1"><p className="text-[15px] font-bold text-gray-900">{dh(c.opened_at)} → {andamento ? 'agora' : dh(c.closed_at)}</p>
          <p className="text-[12px] text-gray-500">{andamento ? 'Caixa aberto' : auto ? 'Fechou sozinho às 00:59' : 'Fechado por você'}</p></div>
        <span className={'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ' + selo[1]}>{selo[0]}</span>
      </div>
      <div className="mt-3 rounded-xl bg-[#121214] p-3 text-white">
        <div className="flex items-end justify-between"><div><p className="text-[11px] uppercase tracking-wide text-white/50">Líquido do turno</p><p className={'text-xl font-bold tabular-nums ' + ((r.liquido || 0) < 0 ? 'text-red-400' : 'text-white')}>{brl(r.liquido)}</p></div>
          <div className="text-right"><p className="text-[11px] text-white/50">Vendas</p><p className="font-bold tabular-nums text-emerald-400">{brl(r.vendas)}</p></div></div>
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">{['pix', 'cartao', 'dinheiro', 'outro'].map(k => <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.07] px-2.5 py-1.5"><p className="text-[11px] text-white/50">{ROTULO_FORMA[k]}</p><p className="text-[12px] font-semibold tabular-nums">{brl(r.por_forma?.[k])}</p></div>)}</div>
      </div>
      <div className="mt-3 space-y-1">
        {linha('Despesas', '− ' + brl(r.gastos), 'text-red-600')}
        {linha('Repasses pagos', '− ' + brl(r.repasses))}
        {(r.repasses_pendentes || 0) > 0 && linha('Repasses a pagar', '− ' + brl(r.repasses_pendentes), 'text-amber-700')}
        {(r.a_receber || 0) > 0 && linha('A receber de clientes', brl(r.a_receber), 'text-amber-700')}
        <div className="my-2 border-t border-dashed border-gray-200"/>
        {linha('Gaveta: troco inicial', brl(c.opening_amount))}
        {linha('Gaveta: dinheiro esperado', brl(c.expected_amount))}
        {!andamento && linha('Gaveta: contado', semContagem ? 'não contado' : brl(c.counted_amount), semContagem ? 'text-amber-700' : 'text-gray-900')}
        {c.notes && !c.automatico && <p className="pt-1 text-[12px] text-gray-500">Observação: {c.notes}</p>}
        {semContagem && <button type="button" onClick={() => setContar(true)} className="mt-2 h-10 w-full rounded-xl bg-gray-900 text-[13px] font-bold text-white">Informar contagem da gaveta</button>}
      </div>
    </div>
    <button type="button" onClick={() => setAberto(v => !v)} aria-expanded={aberto} className="flex w-full items-center justify-between border-t border-gray-100 px-4 py-3 text-[13px] font-semibold text-brand">
      <span>{aberto ? 'Ocultar lançamentos' : `Ver lançamentos${c.lancamentos != null ? ' (' + c.lancamentos + ')' : ''}`}</span><FileText size={15} aria-hidden="true"/></button>
    {aberto && <ul className="divide-y divide-gray-100 border-t border-gray-100">
      {isLoading ? <li className="p-4 text-center text-sm text-gray-500"><Loader2 size={16} className="mx-auto animate-spin"/></li>
      : (det?.movimentos || []).length ? det.movimentos.map(m => <li key={m.id}><button type="button" disabled={m.kind === 'despesa'} onClick={() => onRecibo(m.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left enabled:hover:bg-gray-50">
          <span className="w-11 shrink-0 text-[12px] tabular-nums text-gray-500">{new Date(m.paid_at || m.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          <span className="min-w-0 flex-1"><span className={'block truncate text-[13px] font-semibold ' + (m.status === 'cancelled' ? 'text-gray-400 line-through' : 'text-gray-900')}>{m.description}</span>
            <span className="block text-[11px] text-gray-500">{ROTULO_FORMA[m.payment_method] || m.payment_method}{m.status === 'pending' ? ' · pendente' : m.status === 'cancelled' ? ' · cancelado' : ''}{m.customer_name ? ' · ' + m.customer_name : ''}</span></span>
          <span className={'text-[13px] font-bold tabular-nums ' + (m.status === 'cancelled' ? 'text-gray-400 line-through' : m.status === 'pending' ? 'text-amber-700' : m.kind === 'despesa' ? 'text-red-600' : 'text-emerald-700')}>{m.kind === 'despesa' ? '− ' : ''}{brl(m.total)}</span></button></li>)
      : <li className="p-4 text-center text-sm text-gray-500">Nenhum lançamento neste turno.</li>}
    </ul>}
    {contar && <ContagemModal c={c} onClose={() => setContar(false)}/>}
  </article>
}

// Contar a gaveta depois, quando o caixa fechou sozinho às 00:59.
function ContagemModal({ c, onClose }) {
  const qc = useQueryClient()
  const [valor, setValor] = useState('')
  const m = useMutation({ mutationFn: () => api.pdvContarCaixa(c.id, { counted_amount: paraNumero(valor) }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['pdv'] }); onClose() } })
  return <Modal titulo="Contagem da gaveta" onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); m.mutate() }}>
      <p className="mb-3 text-sm text-gray-600">Turno de {dh(c.opened_at)}. Dinheiro esperado: <strong>{brl(c.expected_amount)}</strong>. A contagem só pode ser informada uma vez.</p>
      <label className="block text-sm font-semibold text-gray-700">Dinheiro contado na gaveta<input autoFocus required value={valor} onChange={e => setValor(mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></label>
      {m.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}</p>}
      <button type="submit" disabled={m.isPending || !valor} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-60">Salvar contagem</button>
    </form>
  </Modal>
}
