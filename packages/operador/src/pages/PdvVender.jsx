import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Plus, Minus, Trash2, ShoppingBasket, Loader2, Store, UserPlus, ChevronRight } from 'lucide-react'
import { api } from '../lib/api'
import { brl, campo, hojeISO, paraNumero, EscolhaForma, Modal, MovimentoModal, ReciboModal, BotaoCaixa } from '../components/pdv/comum'

// PDV › Vender: grade de serviços à esquerda e a cesta à direita (no celular,
// a cesta vira uma barra que abre por cima). Venda no balcão: escolhe os
// serviços, o cliente, a data e a forma de pagamento; sai o recibo.
const FILTROS = [['todos', 'Todos'], ['proprio', 'Meus serviços'], ['loja', 'Da minha loja'], ['turiva', 'Turiva']]

export default function PdvVender() {
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [cesta, setCesta] = useState([]) // { key, service_id, name, qty, unit_price, cover }
  const [modal, setModal] = useState(null) // 'checkout' | 'livre' | 'despesa' | { recibo }
  const [cestaAberta, setCestaAberta] = useState(false)
  const { data: catalogo = [], isLoading } = useQuery({ queryKey: ['pdv', 'catalogo'], queryFn: () => api.pdvCatalogo() })
  const lista = useMemo(() => catalogo.filter(s => (filtro === 'todos' || s.origem === filtro) && s.name.toLowerCase().includes(busca.trim().toLowerCase())), [catalogo, filtro, busca])
  const total = cesta.reduce((s, i) => s + i.qty * (paraNumero(i.unit_price) || 0), 0)
  const qtd = cesta.reduce((s, i) => s + i.qty, 0)

  const add = s => setCesta(c => { const e = c.find(i => i.service_id === s.id); return e ? c.map(i => i === e ? { ...i, qty: i.qty + 1 } : i) : [...c, { key: s.id, service_id: s.id, name: s.name, qty: 1, unit_price: s.price != null ? String(s.price).replace('.', ',') : '', cover: s.cover_image_url }] })
  const muda = (key, d) => setCesta(c => c.flatMap(i => i.key !== key ? [i] : i.qty + d <= 0 ? [] : [{ ...i, qty: i.qty + d }]))
  const preco = (key, v) => setCesta(c => c.map(i => i.key === key ? { ...i, unit_price: v } : i))

  const Cesta = <div className="flex h-full flex-col">
    <div className="flex items-center justify-between px-4 pt-4"><h2 className="font-bold text-gray-900">Cesta</h2>
      {cesta.length > 0 && <button type="button" onClick={() => setCesta([])} className="text-sm font-semibold text-gray-500 underline">Esvaziar cesta</button>}</div>
    {cesta.length ? <ul className="mt-2 flex-1 divide-y divide-gray-100 overflow-y-auto px-4">{cesta.map(i => <li key={i.key} className="py-3">
      <div className="flex items-start gap-2"><p className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{i.name}</p>
        <button type="button" onClick={() => muda(i.key, -i.qty)} aria-label={'Remover ' + i.name} className="text-gray-400 hover:text-red-600"><Trash2 size={15}/></button></div>
      <div className="mt-2 flex items-center gap-2">
        <div className="flex items-center rounded-lg border border-gray-200">
          <button type="button" onClick={() => muda(i.key, -1)} aria-label="Menos uma pessoa" className="grid h-8 w-8 place-items-center"><Minus size={14}/></button>
          <span className="w-8 text-center text-sm font-bold" aria-label={i.qty + ' pessoas'}>{i.qty}</span>
          <button type="button" onClick={() => muda(i.key, 1)} aria-label="Mais uma pessoa" className="grid h-8 w-8 place-items-center"><Plus size={14}/></button>
        </div>
        <span className="text-xs text-gray-500">×</span>
        <label className="flex flex-1 items-center rounded-lg border border-gray-200 px-2"><span className="text-xs text-gray-500">R$</span>
          <input value={i.unit_price} onChange={e => preco(i.key, e.target.value)} inputMode="decimal" placeholder="valor" aria-label={'Valor por pessoa de ' + i.name} className="h-8 w-full min-w-0 px-1 text-sm outline-none"/></label>
      </div>
    </li>)}</ul> : <div className="flex flex-1 flex-col items-center justify-center px-6 text-center text-gray-500"><ShoppingBasket size={40} className="mb-2 text-gray-300"/><p className="font-semibold text-gray-700">Cesta vazia</p><p className="text-sm">Toque nos serviços para adicionar.</p></div>}
    <div className="border-t border-gray-100 p-4">
      <button type="button" disabled={!cesta.length} onClick={() => { setCestaAberta(false); setModal('checkout') }} className="flex h-12 w-full items-center rounded-xl bg-brand px-4 font-bold text-white disabled:bg-gray-200 disabled:text-gray-400">
        <span className="w-8 text-left">{qtd}</span><span className="flex-1">Continuar</span><span>{brl(total)}</span><ChevronRight size={18} className="ml-1" aria-hidden="true"/></button>
    </div>
  </div>

  return <div className="flex flex-col">
    <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-4 py-3 lg:px-6">
      <h1 className="mr-auto text-xl font-bold text-gray-900">Vender</h1>
      <BotaoCaixa/>
      <button type="button" onClick={() => setModal('livre')} className="inline-flex h-10 items-center rounded-xl border border-emerald-300 px-4 text-sm font-bold text-emerald-700">Venda livre</button>
      <button type="button" onClick={() => setModal('despesa')} className="inline-flex h-10 items-center rounded-xl border border-red-300 px-4 text-sm font-bold text-red-600">Nova despesa</button>
    </div>
    <div className="flex min-h-0 flex-1">
      <section className="min-w-0 flex-1 p-4 pb-24 lg:p-6 lg:pb-6">
        <label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3"><Search size={18} className="text-gray-400" aria-hidden="true"/>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar serviços" aria-label="Buscar serviços" className="h-11 flex-1 bg-transparent outline-none"/></label>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">{FILTROS.map(([k, r]) => <button key={k} type="button" aria-pressed={filtro === k} onClick={() => setFiltro(k)}
          className={'shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ' + (filtro === k ? 'bg-brand/15 text-brand ring-1 ring-brand/40' : 'border border-gray-200 bg-white text-gray-600')}>{r}</button>)}</div>
        {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div> :
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{lista.map(s => { const n = cesta.find(i => i.service_id === s.id)?.qty
            return <button key={s.id} type="button" onClick={() => add(s)} className={'relative overflow-hidden rounded-2xl border bg-white text-left transition hover:shadow-md ' + (n ? 'border-brand ring-2 ring-brand/30' : 'border-gray-200')}>
              <div className="aspect-[4/3] bg-gray-100">{s.cover_image_url ? <img src={s.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-gray-300"><Store size={26}/></div>}</div>
              <div className="p-3"><p className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{s.name}</p>
                <p className="mt-1 text-sm font-bold text-gray-900">{s.price != null ? brl(s.price) : <span className="font-medium text-gray-500">Sob cotação</span>}</p></div>
              {n ? <span className="absolute right-2 top-2 grid h-7 min-w-7 place-items-center rounded-full bg-brand px-2 text-sm font-bold text-white">{n}</span> : null}
            </button> })}
            {!lista.length && <p className="col-span-full py-10 text-center text-gray-500">Nenhum serviço encontrado. Use “Venda livre” para vender outra coisa.</p>}
          </div>}
      </section>
      <aside className="hidden w-[360px] shrink-0 self-start border-l border-gray-200 bg-white lg:sticky lg:top-0 lg:block lg:h-[calc(100vh-160px)]">{Cesta}</aside>
    </div>

    {/* Celular: barra da cesta */}
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white p-3 lg:hidden">
      <button type="button" onClick={() => setCestaAberta(true)} className="flex h-12 w-full items-center rounded-xl bg-brand px-4 font-bold text-white">
        <ShoppingBasket size={18} className="mr-2" aria-hidden="true"/><span className="flex-1 text-left">{qtd ? qtd + (qtd === 1 ? ' item' : ' itens') : 'Cesta'}</span><span>{brl(total)}</span></button>
    </div>
    {cestaAberta && <div className="fixed inset-0 z-40 flex flex-col bg-black/40 lg:hidden" role="dialog" aria-modal="true" aria-label="Cesta">
      <button type="button" className="flex-1" aria-label="Fechar cesta" onClick={() => setCestaAberta(false)}/>
      <div className="max-h-[85vh] rounded-t-2xl bg-white">{Cesta}</div>
    </div>}

    {modal === 'checkout' && <Checkout cesta={cesta} total={total} onClose={() => setModal(null)} onFeito={mov => { setCesta([]); setModal({ recibo: mov.id }) }}/>}
    {(modal === 'livre' || modal === 'despesa') && <MovimentoModal tipo={modal === 'livre' ? 'venda_livre' : 'despesa'} onClose={() => setModal(null)} onFeito={mov => setModal(modal === 'livre' ? { recibo: mov.id } : null)}/>}
    {modal?.recibo && <ReciboModal movimentoId={modal.recibo} onClose={() => setModal(null)}/>}
  </div>
}

function Checkout({ cesta, total, onClose, onFeito }) {
  const qc = useQueryClient()
  const [forma, setForma] = useState('pix')
  const [pendente, setPendente] = useState(false)
  const [data, setData] = useState(hojeISO())
  const [busca, setBusca] = useState('')
  const [cliente, setCliente] = useState(null) // { id?, name, phone }
  const [novo, setNovo] = useState(false)
  const [novoNome, setNovoNome] = useState('')
  const [novoTel, setNovoTel] = useState('')
  const [erro, setErro] = useState(null)
  const { data: res } = useQuery({ queryKey: ['pdv', 'clientes', busca], queryFn: () => api.pdvClientes(busca), enabled: busca.trim().length >= 2 && !cliente })
  const semPreco = cesta.some(i => !(paraNumero(i.unit_price) > 0))
  const m = useMutation({
    mutationFn: async () => {
      let c = cliente
      if (!c && novo && novoNome.trim()) c = await api.pdvCriarCliente({ name: novoNome.trim(), phone: novoTel || undefined })
      return api.pdvVenda({
        items: cesta.map(i => ({ service_id: i.service_id, name: i.name, qty: i.qty, unit_price: paraNumero(i.unit_price) })),
        payment_method: forma, status: pendente ? 'pending' : 'paid', service_date: data || null, cliente_id: c?.id || null,
      })
    },
    onSuccess: mov => { qc.invalidateQueries({ queryKey: ['pdv'] }); onFeito(mov) }, onError: e => setErro(e.message),
  })
  return <Modal titulo="Finalizar venda" onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); m.mutate() }} className="space-y-4">
      <div className="rounded-xl bg-gray-50 p-3 text-sm">{cesta.map(i => <p key={i.key} className="flex justify-between gap-3"><span className="truncate">{i.qty}x {i.name}</span><span className="font-semibold">{brl(i.qty * (paraNumero(i.unit_price) || 0))}</span></p>)}
        <p className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-base font-bold"><span>Total</span><span>{brl(total)}</span></p></div>
      {semPreco && <p className="text-sm font-semibold text-amber-700">Informe o valor por pessoa de todos os serviços na cesta.</p>}
      <div>
        <p className="text-sm font-semibold text-gray-700">Cliente</p>
        {cliente ? <div className="mt-1 flex items-center gap-2 rounded-lg border border-gray-200 p-2.5"><span className="flex-1 text-sm"><strong>{cliente.name}</strong>{cliente.phone ? ' · ' + cliente.phone : ''}</span>
          <button type="button" onClick={() => { setCliente(null); setNovo(false) }} className="text-sm font-semibold text-gray-500 underline">Trocar</button></div>
        : novo ? <div className="mt-1 grid grid-cols-2 gap-2"><input autoFocus value={novoNome} onChange={e => setNovoNome(e.target.value)} placeholder="Nome" aria-label="Nome do cliente" className={campo + ' mt-0'}/>
            <input value={novoTel} onChange={e => setNovoTel(e.target.value)} placeholder="WhatsApp (opcional)" aria-label="WhatsApp do cliente" inputMode="tel" className={campo + ' mt-0'}/></div>
        : <div className="relative mt-1"><input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar cliente (opcional)" aria-label="Buscar cliente" className={campo + ' mt-0'}/>
            {(res?.clientes?.length > 0 || busca.trim().length >= 2) && <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
              {(res?.clientes || []).slice(0, 5).map(c => <li key={c.id}><button type="button" onClick={() => setCliente(c)} className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50"><strong>{c.name}</strong>{c.phone ? ' · ' + c.phone : ''}</button></li>)}
              <li><button type="button" onClick={() => { setNovo(true); setCliente(null) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold text-brand hover:bg-gray-50"><UserPlus size={15} aria-hidden="true"/>Cadastrar novo cliente</button></li>
            </ul>}</div>}
      </div>
      <label className="block text-sm font-semibold text-gray-700">Data do passeio<input type="date" value={data} onChange={e => setData(e.target.value)} className={campo}/></label>
      <div><p className="mb-1 text-sm font-semibold text-gray-700">Forma de pagamento</p><EscolhaForma valor={forma} onChange={setForma}/></div>
      <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={pendente} onChange={e => setPendente(e.target.checked)} className="h-4 w-4"/>Cliente vai pagar depois (a receber)</label>
      {erro && <p role="alert" className="text-sm font-semibold text-red-600">{erro}</p>}
      <button type="submit" disabled={m.isPending || semPreco || !(total > 0)} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{pendente ? 'Registrar a receber' : 'Confirmar pagamento'} · {brl(total)}</button>
    </form>
  </Modal>
}
