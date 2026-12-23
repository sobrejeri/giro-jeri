import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, CheckCircle2, Loader2, MessageCircle, Pencil, Receipt, StickyNote } from 'lucide-react'
import { api } from '../lib/api'
import { brl, BaixaModal, mascaraCpf, ReciboModal, ROTULO_FORMA, zapDe } from '../components/pdv/comum'
import ClienteForm from '../components/pdv/ClienteForm'
import { dataBR, plural, telefoneBR } from '../lib/textos'

// Ficha do cliente do balcão: contato, totais e histórico de compras. Tocar
// numa compra abre o recibo e a OS; "Recebi" dá baixa no que ele ainda deve.
const POR_VEZ = 20
const diaLocal = v => v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) : ''

export default function ClienteFicha() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [modal, setModal] = useState(null) // 'editar' | { recibo } | { baixa }
  const [mostrar, setMostrar] = useState(POR_VEZ)
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['pdv', 'cliente', id], queryFn: () => api.pdvCliente(id) })
  // Volta para a lista como estava (com a busca); link aberto direto vai para a lista.
  const voltar = e => { if (window.history.state?.idx > 0) { e.preventDefault(); navigate(-1) } }
  const c = data?.cliente, r = data?.resumo || {}, compras = data?.compras || []
  const abertas = compras.filter(m => m.status === 'pending').length
  const zap = zapDe(c?.phone)
  const fechar = () => setModal(null)

  return <div className="space-y-3">
    <Link to="/clientes" onClick={voltar} className="-ml-1 inline-flex h-9 items-center gap-1 pr-2 text-sm font-semibold text-gray-600 hover:text-gray-900"><ChevronLeft size={18} aria-hidden="true"/>Clientes</Link>
    {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div>
    : isError || !c ? <div className="rounded-2xl border border-gray-100 bg-white p-8 text-center"><p className="font-semibold text-gray-800">Não foi possível abrir a ficha.</p><p className="mt-1 text-sm text-gray-500">{error?.message}</p>
        <button type="button" onClick={() => refetch()} className="mt-4 rounded-xl bg-gray-900 px-5 py-3 text-sm font-bold text-white">Tentar de novo</button></div>
    : <div className="space-y-4 lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
      <section aria-label="Dados do cliente" className="rounded-3xl bg-[#121214] p-3 text-white">
        <div className="flex items-center gap-3 p-2">
          <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/10 text-lg font-bold">{c.name?.[0]?.toUpperCase()}</span>
          <div className="min-w-0"><h2 className="break-words text-lg font-bold leading-snug">{c.name}</h2>
            <p className="text-[13px] text-white/60">{c.phone ? telefoneBR(c.phone) : 'Sem WhatsApp cadastrado'}</p>
            {data.cpf && <p className="text-[13px] text-white/60">CPF da última OS: {mascaraCpf(data.cpf)}</p>}</div>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[13px] text-white/60">Comprou</p><p className="mt-0.5 text-lg font-bold tabular-nums">{brl(r.comprado)}</p><p className="text-[12px] text-white/50">{r.compras ? plural(r.compras, 'compra', 'compras') : 'Nenhuma compra ainda'}</p>{r.ultima_compra && <p className="text-[12px] text-white/50">Última em {diaLocal(r.ultima_compra)}</p>}</div>
          <div className="rounded-2xl bg-white/[0.07] p-3"><p className="text-[13px] text-white/60">A receber</p><p className={'mt-0.5 text-lg font-bold tabular-nums ' + (r.a_receber > 0 ? 'text-amber-300' : '')}>{brl(r.a_receber)}</p><p className="text-[12px] text-white/50">{abertas ? plural(abertas, 'venda em aberto', 'vendas em aberto') : 'Nada em aberto'}</p></div>
        </div>
        <div className={'mt-2 grid gap-2 ' + (zap ? 'grid-cols-2' : '')}>
          {zap && <a href={zap} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#1fa855] text-sm font-bold text-white"><MessageCircle size={17} aria-hidden="true"/>WhatsApp</a>}
          <button type="button" onClick={() => setModal('editar')} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white/[0.12] text-sm font-bold text-white hover:bg-white/20"><Pencil size={16} aria-hidden="true"/>Editar</button>
        </div>
        {c.notes && <p className="mt-2 flex gap-2 whitespace-pre-wrap break-words rounded-2xl bg-white/[0.07] p-3 text-[13px] text-white/80"><StickyNote size={16} className="mt-0.5 shrink-0 text-white/50" aria-hidden="true"/><span className="min-w-0">{c.notes}</span></p>}
      </section>

      <section aria-label="Histórico de compras" className="overflow-hidden rounded-2xl border border-gray-100 bg-white">
        <div className="px-4 pb-2 pt-4"><h2 className="font-bold text-gray-900">Histórico de compras</h2><p className="text-xs text-gray-500">Vendas lançadas no Caixa.</p></div>
        {compras.length ? <ul className="divide-y divide-gray-100">{compras.slice(0, mostrar).map(m => <Compra key={m.id} m={m} onRecibo={() => setModal({ recibo: m.id })} onBaixa={() => setModal({ baixa: { mov: m } })}/>)}</ul>
        : <div className="px-4 py-10 text-center"><Receipt size={36} className="mx-auto text-gray-300" aria-hidden="true"/><p className="mt-3 text-sm text-gray-600">Nenhuma compra ainda.</p><p className="text-xs text-gray-500">As próximas vendas para este cliente aparecem aqui.</p></div>}
        {compras.length > mostrar && <button type="button" onClick={() => setMostrar(n => n + POR_VEZ)} className="w-full border-t border-gray-100 py-3.5 text-sm font-bold text-gray-700 hover:bg-gray-50">Ver mais ({compras.length - mostrar})</button>}
      </section>
    </div>}
    {modal === 'editar' && <ClienteForm cliente={c} onClose={fechar}/>}
    {modal?.recibo && <ReciboModal consulta movimentoId={modal.recibo} onClose={fechar}/>}
    {modal?.baixa && <BaixaModal baixa={modal.baixa} onClose={fechar}/>}
  </div>
}

function Compra({ m, onRecibo, onBaixa }) {
  const cancelada = m.status === 'cancelled', devendo = m.status === 'pending'
  return <li className="flex items-center gap-3 px-4 py-3">
    <button type="button" onClick={onRecibo} aria-label={`Ver recibo de ${m.description || 'venda'}, ${brl(m.total)}`} className="min-w-0 flex-1 text-left">
      <span className={'line-clamp-2 text-[15px] font-semibold leading-snug ' + (cancelada ? 'text-gray-400 line-through' : 'text-gray-900')}>{m.description || 'Venda'}</span>
      <span className="mt-0.5 block text-xs text-gray-500">{devendo && <strong className="font-semibold text-amber-700">A receber · </strong>}{[diaLocal(m.created_at), devendo || cancelada ? null : ROTULO_FORMA[m.payment_method]].filter(Boolean).join(' · ')}<span className="whitespace-nowrap"> · {m.code}</span></span>
      {m.data_servico && <span className="block text-xs text-gray-500">Serviço em {dataBR(m.data_servico)}</span>}
    </button>
    <div className="flex shrink-0 flex-col items-end gap-1.5">
      <p className={'font-bold tabular-nums ' + (cancelada ? 'text-gray-400' : 'text-gray-900')}>{brl(m.total)}</p>
      {devendo ? <button type="button" onClick={onBaixa} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"><CheckCircle2 size={13} aria-hidden="true"/>Recebi</button>
        : <span className={'rounded-full px-2 py-0.5 text-[11px] font-bold ' + (cancelada ? 'bg-gray-100 text-gray-500' : 'bg-emerald-50 text-emerald-700')}>{cancelada ? 'Cancelada' : 'Pago'}</span>}
    </div>
  </li>
}
