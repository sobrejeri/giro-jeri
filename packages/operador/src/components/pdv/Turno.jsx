import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../contexts/AuthContext'
import { casa } from '../../lib/cooperativa'
import { brl, campo, mascaraDinheiro, Modal, paraNumero, ROTULO_FORMA } from './comum'

// Um turno (um caixa) na lista: só o período, líquido, vendas e se a gaveta
// bateu. Ao tocar, abre o relatório completo: quem fechou, vendas por forma,
// gastos, repasses, gaveta (esperado × contado) e os lançamentos.
export const dh = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
export default function Turno({ c, onRecibo, onConferir }) {
  const { user } = useAuth(), [aberto, setAberto] = useState(false)
  const [contar, setContar] = useState(false)
  const r = c.resumo || {}
  const andamento = !c.closed_at
  const auto = !andamento && (c.automatico || c.counted_amount == null)
  const semContagem = !andamento && c.counted_amount == null && c.conferido_valor == null
  // O que a agência recebeu na conferência vale mais do que a contagem do vendedor.
  const contado = c.conferido_valor ?? c.counted_amount
  const dif = Math.round((Number(contado) - Number(c.expected_amount)) * 100) / 100
  const { data: det, isLoading, isError, refetch } = useQuery({ queryKey: ['pdv', 'turno', c.id], queryFn: () => api.pdvMovimentos({ caixa_id: c.id }), enabled: aberto })
  const selo = andamento ? ['Em andamento', 'bg-emerald-50 text-emerald-700'] : semContagem ? ['Falta contar', 'bg-amber-50 text-amber-700']
    : dif === 0 ? ['Bateu', 'bg-emerald-50 text-emerald-700'] : dif > 0 ? ['Sobrou ' + brl(dif), 'bg-sky-50 text-sky-700'] : ['Faltou ' + brl(-dif), 'bg-red-50 text-red-700']
  const linha = (rot, val, cls = 'text-gray-900') => <div className="flex justify-between gap-3 text-[13px]"><span className="text-gray-500">{rot}</span><span className={'font-semibold tabular-nums ' + cls}>{val}</span></div>
  // Fecha no mesmo dia ou às 00:59 do dia seguinte: basta a hora. Turno antigo, de vários dias, mostra a data.
  const hora = (v) => new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const longo = !andamento && new Date(c.closed_at) - new Date(c.opened_at) > 24 * 3600_000
  const periodo = new Date(c.opened_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + (andamento ? ' · desde ' + hora(c.opened_at) : longo ? ` · ${hora(c.opened_at)} até ${dh(c.closed_at)}` : ` · ${hora(c.opened_at)}–${hora(c.closed_at)}`)
  const n = c.lancamentos ?? det?.movimentos?.length
  return <li data-turno>
    <button type="button" onClick={() => setAberto(v => !v)} aria-expanded={aberto} className="flex w-full items-center gap-1.5 px-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand lg:px-4 lg:hover:bg-gray-50">
      <span className="min-w-0 flex-1 lg:flex lg:items-center lg:gap-6">
        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 lg:w-[340px] lg:shrink-0"><span className="min-w-0"><strong className="text-[15px] font-bold tabular-nums text-gray-900">{periodo}</strong>{c.vendedor && <span className="block truncate text-[12px] font-semibold text-gray-600">{c.vendedor.nome}</span>}</span>
          <span className={'shrink-0 rounded-full px-2 py-1 text-[11px] font-bold ' + selo[1]}>{selo[0]}</span></span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-gray-500 lg:mt-0 lg:gap-x-0"><span className="lg:w-48">Líquido <strong className={'tabular-nums ' + ((r.liquido || 0) < 0 ? 'text-red-600' : 'text-gray-900')}>{brl(r.liquido)}</strong></span>
          <span>Vendas <strong className="tabular-nums text-gray-900">{brl(r.vendas)}</strong></span></span>
      </span>
      <ChevronDown size={17} className={'shrink-0 text-gray-400 transition-transform motion-reduce:transition-none ' + (aberto ? 'rotate-180' : '')} aria-hidden="true"/>
    </button>
    {aberto && <div className="px-3 pb-4 lg:px-4">
      <p className="text-[12px] text-gray-500">{andamento ? 'Caixa aberto' : auto ? 'Fechou sozinho às 00:59' : c.vendedor || onConferir ? 'Fechado pelo vendedor' : 'Fechado por você'}</p>
      <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-xl bg-[#121214] p-2.5 text-white sm:grid-cols-4">{['pix', 'cartao', 'dinheiro', 'outro'].map(k => <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.07] px-2.5 py-2"><p className="text-[12px] text-white/60">{ROTULO_FORMA[k]}</p><p className="text-[13px] font-semibold tabular-nums">{brl(r.por_forma?.[k])}</p></div>)}</div>
      <div className="mt-3 lg:grid lg:grid-cols-2 lg:gap-x-12"><div className="space-y-1">
        {linha('Despesas', '− ' + brl(r.gastos), 'text-red-600')}
        {linha('Repasses pagos', '− ' + brl(r.repasses))}
        {(r.repasses_pendentes || 0) > 0 && linha('Repasses a pagar', '− ' + brl(r.repasses_pendentes), 'text-amber-700')}
        {(r.a_receber || 0) > 0 && linha('A receber de clientes', brl(r.a_receber), 'text-amber-700')}
        </div><div className="mt-2 space-y-1 border-t border-dashed border-gray-200 pt-2 lg:mt-0 lg:border-0 lg:pt-0">
        {linha('Gaveta: troco inicial', brl(c.opening_amount))}
        {linha('Gaveta: dinheiro esperado', brl(c.expected_amount))}
        {!andamento && linha('Gaveta: contado', c.counted_amount == null ? 'não contado' : brl(c.counted_amount), c.counted_amount == null ? 'text-amber-700' : 'text-gray-900')}
        {c.notes && !c.automatico && <p className="pt-1 text-[12px] text-gray-500">Observação: {c.notes}</p>}
        {c.conferido_em && linha(`Recebido pela ${casa(user)}`, brl(c.conferido_valor))}
        {c.conferido_em && <p className="flex items-center gap-1 pt-1 text-[12px] font-semibold text-emerald-700"><CheckCircle2 size={14} aria-hidden="true"/>Conferido em {dh(c.conferido_em)}{c.conferido_nota ? ` · ${c.conferido_nota}` : ''}{onConferir && <button type="button" onClick={() => onConferir(c)} className="ml-1 min-h-9 px-2 font-bold text-gray-600 underline underline-offset-2">Corrigir</button>}</p>}
        {onConferir && !andamento && !c.conferido_em && <button type="button" onClick={() => onConferir(c)} className="mt-2 h-11 w-full rounded-xl bg-gray-900 text-[14px] font-bold text-white lg:w-auto lg:px-6">Conferir e receber</button>}
        {semContagem && !onConferir && <button type="button" onClick={() => setContar(true)} className="mt-2 h-11 w-full rounded-xl bg-gray-900 text-[14px] font-bold text-white lg:w-auto lg:px-6">Informar contagem da gaveta</button>}
      </div></div>
      <p className="mt-4 border-t border-gray-100 pt-3 text-[13px] font-bold text-gray-900">Lançamentos{n ? ` (${n})` : ''}</p>
      {isLoading ? <Loader2 size={18} className="mx-auto my-4 animate-spin text-gray-400" aria-label="Carregando"/>
      : isError ? <p className="py-3 text-[13px] text-gray-500">Não foi possível carregar. <button type="button" onClick={() => refetch()} className="font-bold text-brand-600">Tentar de novo</button></p>
      : (det?.movimentos || []).length ? <ul className="-mx-3 divide-y divide-gray-100 lg:-mx-4">{det.movimentos.map(m => <li key={m.id}><button type="button" disabled={m.kind === 'despesa'} onClick={() => onRecibo(m.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left enabled:hover:bg-gray-50 lg:px-4">
          <span className="w-10 shrink-0 text-[12px] tabular-nums text-gray-500">{hora(m.paid_at || m.created_at)}</span>
          <span className="min-w-0 flex-1"><span className={'block truncate text-[13px] font-semibold ' + (m.status === 'cancelled' ? 'text-gray-400 line-through' : 'text-gray-900')}>{m.description}</span>
            <span className="block text-[12px] text-gray-500">{ROTULO_FORMA[m.payment_method] || m.payment_method}{m.status === 'pending' ? ' · pendente' : m.status === 'cancelled' ? ' · cancelado' : ''}{m.customer_name ? ' · ' + m.customer_name : ''}</span></span>
          <span className={'text-[13px] font-bold tabular-nums ' + (m.status === 'cancelled' ? 'text-gray-400 line-through' : m.status === 'pending' ? 'text-amber-700' : m.kind === 'despesa' ? 'text-red-600' : 'text-emerald-700')}>{m.kind === 'despesa' ? '− ' : ''}{brl(m.total)}</span></button></li>)}</ul>
      : <p className="py-3 text-[13px] text-gray-500">Nenhum lançamento neste turno.</p>}
    </div>}
    {contar && <ContagemModal c={c} onClose={() => setContar(false)}/>}
  </li>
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
