import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Plus, Minus, Trash2, ShoppingBasket, Loader2, Store, UserPlus, ChevronRight, X, PlusCircle, MinusCircle, Receipt, Users } from 'lucide-react'
import { api } from '../lib/api'
import { useNavigate } from 'react-router-dom'
import { brl, campo, hojeISO, paraNumero, EscolhaForma, Modal, MovimentoModal, ReciboModal, BotaoCaixa, TopoPdv, AvisoCaixaDinheiro, useCaixaParaDinheiro, mascaraDinheiro, dinheiroDe } from '../components/pdv/comum'

// PDV › Vender: serviços em carrosséis por categoria (um por linha, como
// vitrine de loja) e a cesta — ao lado no PC, numa barra no celular. O
// primeiro toque coloca o serviço na cesta; depois as pessoas mudam no − / +
// do próprio cartão (antes cada toque somava uma pessoa sem querer).
export default function PdvVender() {
  const [busca, setBusca] = useState('')
  const [cesta, setCesta] = useState([]) // { key, service_id, name, qty, unit_price, cover }
  const [modal, setModal] = useState(null) // 'checkout' | 'livre' | 'despesa' | { recibo }
  const [cestaAberta, setCestaAberta] = useState(false)
  const navigate = useNavigate()
  const { data: catalogo = [], isLoading } = useQuery({ queryKey: ['pdv', 'catalogo'], queryFn: () => api.pdvCatalogo() })
  const termo = busca.trim().toLowerCase()
  const achados = useMemo(() => termo ? catalogo.filter(s => s.name.toLowerCase().includes(termo)) : [], [catalogo, termo])
  const grupos = useMemo(() => {
    const m = new Map()
    for (const s of catalogo) { const k = s.categoria || 'Outros passeios'; if (!m.has(k)) m.set(k, []); m.get(k).push(s) }
    return [...m.entries()]
  }, [catalogo])
  const total = cesta.reduce((s, i) => s + i.qty * (paraNumero(i.unit_price) || 0), 0)
  const pessoas = cesta.reduce((s, i) => s + i.qty, 0)
  const semValor = cesta.some(i => !(paraNumero(i.unit_price) > 0))
  const resumoCesta = cesta.length ? `${cesta.length} ${cesta.length === 1 ? 'serviço' : 'serviços'} · ${pessoas} ${pessoas === 1 ? 'pessoa' : 'pessoas'}` : 'Cesta vazia'

  const add = s => setCesta(c => c.some(i => i.service_id === s.id) ? c : [...c, { key: s.id, service_id: s.id, name: s.name, qty: 1, unit_price: s.price != null ? dinheiroDe(s.price) : '', cover: s.cover_image_url }])
  const muda = (key, d) => setCesta(c => c.flatMap(i => i.key !== key ? [i] : i.qty + d <= 0 ? [] : [{ ...i, qty: i.qty + d }]))
  const preco = (key, v) => setCesta(c => c.map(i => i.key === key ? { ...i, unit_price: v } : i))

  const Cartao = ({ s, larguraFixa }) => {
    const item = cesta.find(i => i.service_id === s.id)
    return <div className={'relative shrink-0 snap-start overflow-hidden rounded-2xl border bg-white ' + (larguraFixa ? 'w-[148px] lg:w-[176px] ' : '') + (item ? 'border-brand ring-2 ring-brand/25' : 'border-gray-200')}>
      <button type="button" onClick={() => add(s)} disabled={!!item} className="block w-full text-left disabled:cursor-default" aria-label={item ? s.name + ' na cesta' : 'Adicionar ' + s.name}>
        <div className="aspect-[4/3] bg-gray-100">{s.cover_image_url ? <img src={s.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-gray-300"><Store size={24}/></div>}</div>
        <div className="px-2.5 pt-2 pb-2.5"><p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-gray-900">{s.name}</p>
          <p className="mt-1 text-[13px] font-bold text-gray-900">{s.price != null ? brl(s.price) : <span className="font-medium text-gray-500">Sob cotação</span>}</p></div>
      </button>
      {!item && <span className="pointer-events-none absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-brand shadow" aria-hidden="true"><Plus size={18}/></span>}
      {item && <div className="absolute inset-x-2 top-2 flex items-center justify-between rounded-full bg-white p-0.5 shadow-md">
        <button type="button" onClick={() => muda(item.key, -1)} aria-label={'Menos uma pessoa em ' + s.name} className="grid h-8 w-8 place-items-center rounded-full text-gray-700">{item.qty === 1 ? <Trash2 size={15}/> : <Minus size={16}/>}</button>
        <span className="text-[15px] font-bold text-gray-900" aria-live="polite" aria-label={item.qty + (item.qty === 1 ? ' pessoa' : ' pessoas')}>{item.qty}</span>
        <button type="button" onClick={() => muda(item.key, 1)} aria-label={'Mais uma pessoa em ' + s.name} className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white"><Plus size={16}/></button>
      </div>}
    </div>
  }

  const Cesta = <div className="flex h-full flex-col">
    <div className="flex items-center justify-between px-4 pt-4"><div><h2 className="font-bold text-gray-900">Cesta</h2><p className="text-xs text-gray-500">{resumoCesta}</p></div>
      {cesta.length > 0 && <button type="button" onClick={() => setCesta([])} className="text-sm font-semibold text-gray-500 underline">Esvaziar</button>}</div>
    {cesta.length ? <ul className="mt-2 flex-1 divide-y divide-gray-100 overflow-y-auto px-4">{cesta.map(i => { const falta = !(paraNumero(i.unit_price) > 0)
      return <li key={i.key} className="flex gap-3 py-3">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">{i.cover && <img src={i.cover} alt="" className="h-full w-full object-cover"/>}</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2"><p className="min-w-0 flex-1 text-sm font-semibold leading-snug text-gray-900">{i.name}</p>
            <button type="button" onClick={() => muda(i.key, -i.qty)} aria-label={'Remover ' + i.name} className="text-gray-400 hover:text-red-600"><X size={16}/></button></div>
          <div className="mt-2 flex items-center gap-2">
            <div className="flex items-center rounded-full border border-gray-200">
              <button type="button" onClick={() => muda(i.key, -1)} aria-label="Menos uma pessoa" className="grid h-8 w-8 place-items-center"><Minus size={14}/></button>
              <span className="w-6 text-center text-sm font-bold" aria-label={i.qty + ' pessoas'}>{i.qty}</span>
              <button type="button" onClick={() => muda(i.key, 1)} aria-label="Mais uma pessoa" className="grid h-8 w-8 place-items-center"><Plus size={14}/></button>
            </div>
            <label className={'flex flex-1 items-center rounded-lg border px-2 ' + (falta ? 'border-amber-400 bg-amber-50' : 'border-gray-200')}><span className="text-xs text-gray-500">R$</span>
              <input value={i.unit_price} onChange={e => preco(i.key, mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00 por pessoa" aria-label={'Valor por pessoa de ' + i.name} className="h-8 w-full min-w-0 bg-transparent px-1 text-sm outline-none"/></label>
          </div>
          {falta && <p className="mt-1 text-xs font-semibold text-amber-700">Sob cotação: informe o valor combinado.</p>}
        </div>
      </li> })}</ul> : <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center text-gray-500"><ShoppingBasket size={40} className="mb-2 text-gray-300"/><p className="font-semibold text-gray-700">Cesta vazia</p><p className="text-sm">Toque no + dos serviços para adicionar.</p></div>}
    <div className="border-t border-gray-100 p-4">
      <button type="button" disabled={!cesta.length || semValor} onClick={() => { setCestaAberta(false); setModal('checkout') }} className="flex h-12 w-full items-center rounded-xl bg-brand px-4 font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
        <span className="flex-1 text-left">{semValor && cesta.length ? 'Falta informar valor' : 'Continuar'}</span><span>{brl(total)}</span><ChevronRight size={18} className="ml-1" aria-hidden="true"/></button>
    </div>
  </div>

  return <div className="flex flex-col">
    <div className="px-4 pt-3 lg:border-b lg:border-gray-200 lg:bg-white lg:px-6 lg:py-3">
      <div className="flex items-center gap-2 max-lg:hidden">
        <h1 className="mr-auto text-xl font-bold text-gray-900 max-lg:sr-only">Vender</h1>
        <span className="hidden lg:block"><BotaoCaixa/></span>
        <button type="button" onClick={() => setModal('livre')} className="hidden h-10 items-center gap-1.5 rounded-xl border border-emerald-300 px-4 text-sm font-bold text-emerald-700 lg:inline-flex"><PlusCircle size={16} aria-hidden="true"/>Lançamento</button>
        <button type="button" onClick={() => setModal('despesa')} className="hidden h-10 items-center gap-1.5 rounded-xl border border-red-300 px-4 text-sm font-bold text-red-600 lg:inline-flex"><MinusCircle size={16} aria-hidden="true"/>Nova despesa</button>
      </div>
      {/* Celular: cartão escuro com o saldo do dia e atalhos quadrados (referência: apps de banco) */}
      <div className="lg:hidden"><h1 className="sr-only">Vender</h1><TopoPdv atalhos={[[PlusCircle, 'Lançamento', () => setModal('livre')], [MinusCircle, 'Despesa', () => setModal('despesa')], [Receipt, 'Balanço', () => navigate('/balanco', { replace: true })], [Users, 'Clientes', () => navigate('/clientes', { replace: true })]]}/></div>
    </div>
    <div className="flex min-h-0 flex-1">
      <section className="min-w-0 flex-1 py-4 pb-28 lg:py-6 lg:pb-6">
        <div className="px-4 lg:px-6"><label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3"><Search size={18} className="text-gray-400" aria-hidden="true"/>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar serviços" aria-label="Buscar serviços" className="h-11 flex-1 bg-transparent outline-none"/>
          {busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca" className="text-gray-400"><X size={16}/></button>}</label></div>
        {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div>
        : termo ? <div className="mt-4 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 lg:px-6 xl:grid-cols-4">{achados.map(s => <Cartao key={s.id} s={s}/>)}
            {!achados.length && <p className="col-span-full py-10 text-center text-gray-500">Nenhum serviço com “{busca}”. Use “Lançamento” para vender outra coisa.</p>}</div>
        : grupos.map(([nome, itens]) => <section key={nome} className="mt-5" aria-label={nome}>
            <div className="mb-2 flex items-baseline gap-2 px-4 lg:px-6"><h2 className="text-[15px] font-bold text-gray-900">{nome}</h2><span className="text-xs text-gray-400">{itens.length}</span></div>
            <div className="flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 lg:scroll-px-6 lg:px-6 [scrollbar-width:thin]">{itens.map(s => <Cartao key={s.id} s={s} larguraFixa/>)}</div>
          </section>)}
        {!isLoading && !catalogo.length && <p className="px-4 py-10 text-center text-gray-500">Nenhum serviço ainda. Use “Lançamento” para registrar uma venda.</p>}
      </section>
      <aside className="hidden w-[360px] shrink-0 self-start border-l border-gray-200 bg-white lg:sticky lg:top-0 lg:block lg:h-[calc(100vh-160px)]">{Cesta}</aside>
    </div>

    {/* Celular: barra da cesta */}
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white p-3 lg:hidden">
      <button type="button" onClick={() => setCestaAberta(true)} className={'flex h-12 w-full items-center gap-2 rounded-xl px-4 font-bold ' + (cesta.length ? 'bg-brand text-white' : 'bg-gray-100 text-gray-500')}>
        <ShoppingBasket size={18} aria-hidden="true"/><span className="flex-1 text-left text-[15px]">{resumoCesta}</span>
        {cesta.length > 0 && (semValor ? <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs">Falta valor</span> : <span>{brl(total)}</span>)}</button>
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
  const { travado } = useCaixaParaDinheiro(forma, pendente)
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
      <AvisoCaixaDinheiro forma={forma} pendente={pendente}/>
      {erro && <p role="alert" className="text-sm font-semibold text-red-600">{erro}</p>}
      <button type="submit" disabled={m.isPending || semPreco || !(total > 0) || travado} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{pendente ? 'Registrar a receber' : 'Confirmar pagamento'} · {brl(total)}</button>
    </form>
  </Modal>
}
