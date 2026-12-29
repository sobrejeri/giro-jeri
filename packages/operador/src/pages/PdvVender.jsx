import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Plus, Minus, Trash2, ShoppingBasket, Loader2, Store, UserPlus, ChevronRight, X, PlusCircle, MinusCircle, Receipt, Users } from 'lucide-react'
import Carrossel from '../components/Carrossel'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { ehVendedor } from '../lib/vendedores'
import { useNavigate } from 'react-router-dom'
import { aoEscolherVeiculo, aoTrocarModo, quantidadeDoItem, quantosVeiculos, temTabela, totalDoItem, valorDoVeiculo, valorInicial } from '../lib/valorDoVeiculo'
import { brl, campo, hojeISO, paraNumero, EscolhaForma, Modal, MovimentoModal, ReciboModal, BotaoCaixa, TopoPdv, AvisoCaixaDinheiro, useCaixaParaDinheiro, mascaraDinheiro, dinheiroDe, Passageiros, passageirosInvalidos, passageirosParaEnvio, Secao, Rotulo, RodapeValor, campoData, useEtapas, FormaRepasse, LocaisDoServico, repasseParaEnvio } from '../components/pdv/comum'

const totalDe = (i) => totalDoItem(i, paraNumero(i.unit_price))
// O valor vem em número da tabela de preços; no campo ele é texto (R$ 0,00).
const comValor = ({ valor, ...r }) => (valor === undefined ? r : { ...r, unit_price: dinheiroDe(valor) })

// PDV › Vender: serviços em carrosséis por categoria (um por linha, como
// vitrine de loja) e a cesta — ao lado no PC, numa barra no celular. O
// primeiro toque coloca o serviço na cesta; depois as pessoas mudam no − / +
// do próprio cartão (antes cada toque somava uma pessoa sem querer).
export default function PdvVender({ abas, onExtrato }) {
  const [busca, setBusca] = useState('')
  const [cesta, setCesta] = useState([]) // { key, service_id, name, qty, unit_price, cover }
  const [modal, setModal] = useState(null) // 'checkout' | 'livre' | 'despesa' | { recibo }
  const [cestaAberta, setCestaAberta] = useState(false)
  const navigate = useNavigate(), { user } = useAuth()
  const semDespesa = ehVendedor(user) && !user.vendedor?.pode_despesas // a agência libera por pessoa
  const { data: catalogo = [], isLoading } = useQuery({ queryKey: ['pdv', 'catalogo'], queryFn: () => api.pdvCatalogo() })
  const termo = busca.trim().toLowerCase()
  const achados = useMemo(() => termo ? catalogo.filter(s => s.name.toLowerCase().includes(termo)) : [], [catalogo, termo])
  const grupos = useMemo(() => {
    const m = new Map()
    for (const s of catalogo) { const k = s.categoria || 'Outros passeios'; if (!m.has(k)) m.set(k, []); m.get(k).push(s) }
    return [...m.entries()]
  }, [catalogo])
  const total = cesta.reduce((s, i) => s + totalDe(i), 0)
  const pessoas = cesta.reduce((s, i) => s + i.qty, 0)
  const semValor = cesta.some(i => !(paraNumero(i.unit_price) > 0))
  const semOS = cesta.some(i => faltaOS(i).length > 0) // veículo, executor e repasse são obrigatórios
  const travaCesta = semValor || semOS
  const avisoCesta = semValor ? 'Falta informar valor' : semOS ? 'Preencha os dados da OS' : null
  const resumoCesta = cesta.length ? `${cesta.length} ${cesta.length === 1 ? 'serviço' : 'serviços'} · ${pessoas} ${pessoas === 1 ? 'pessoa' : 'pessoas'}` : 'Cesta vazia'

  const add = s => setCesta(c => c.some(i => i.service_id === s.id) ? c : [...c, { key: s.id, service_id: s.id, name: s.name, qty: 1, unit_price: dinheiroDe(valorInicial(s)), pessoa: s.pessoa ?? null, por_veiculo: s.a_partir > 0, modo: 'pessoa', embarque: s.embarque, embarques: s.embarques, cover: s.cover_image_url }])
  const muda = (key, d) => setCesta(c => c.flatMap(i => i.key !== key ? [i] : i.qty + d <= 0 ? [] : [{ ...i, qty: i.qty + d }]))
  const preco = (key, v) => setCesta(c => c.map(i => i.key === key ? { ...i, unit_price: v, manual: !!v } : i))
  const detalhe = (key, campos) => setCesta(c => c.map(i => i.key === key ? { ...i, ...campos } : i))
  const { data: opcoes } = useQuery({ queryKey: ['pdv', 'opcoes'], queryFn: () => api.pdvOpcoes(), staleTime: 60_000 })

  const Cartao = ({ s, larguraFixa }) => {
    const item = cesta.find(i => i.service_id === s.id)
    return <div className={'relative shrink-0 snap-start overflow-hidden rounded-2xl border bg-white ' + (larguraFixa ? 'w-[148px] lg:w-[176px] ' : '') + (item ? 'border-brand ring-2 ring-brand/25' : 'border-gray-200')}>
      <button type="button" onClick={() => add(s)} disabled={!!item} className="block w-full text-left disabled:cursor-default" aria-label={item ? s.name + ' na cesta' : 'Adicionar ' + s.name}>
        <div className="aspect-[4/3] bg-gray-100">{s.cover_image_url ? <img src={s.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-gray-300"><Store size={24}/></div>}</div>
        <div className="px-2.5 pt-2 pb-2.5"><p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-gray-900">{s.name}</p>
          <p className="mt-1 text-[13px] font-bold text-gray-900">{s.pessoa > 0 ? <>{brl(s.pessoa)} <span className="font-medium text-gray-500">por pessoa</span></> : s.a_partir > 0 ? <><span className="font-medium text-gray-500">a partir de</span> {brl(s.a_partir)}</> : s.price != null ? brl(s.price) : <span className="font-medium text-gray-500">Sob cotação</span>}</p></div>
      </button>
      {!item && <span className="pointer-events-none absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-brand shadow" aria-hidden="true"><Plus size={18}/></span>}
      {item && <div className="absolute inset-x-2 top-2 flex items-center justify-between rounded-full bg-white p-0.5 shadow-md">
        <button type="button" onClick={() => muda(item.key, -1)} aria-label={'Menos uma pessoa em ' + s.name} className="grid h-8 w-8 place-items-center rounded-full text-gray-700">{item.qty === 1 ? <Trash2 size={15}/> : <Minus size={16}/>}</button>
        <span className="text-[15px] font-bold text-gray-900" aria-live="polite" aria-label={item.qty + (item.qty === 1 ? ' pessoa' : ' pessoas')}>{item.qty}</span>
        <button type="button" onClick={() => muda(item.key, 1)} aria-label={'Mais uma pessoa em ' + s.name} className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white"><Plus size={16}/></button>
      </div>}
    </div>
  }

  const Cesta = <div className="flex min-h-0 flex-1 flex-col">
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
            <label className={'flex flex-1 items-center rounded-lg border px-2 ' + (falta ? 'border-amber-400 bg-amber-50' : 'border-gray-200')}>
              <input value={i.unit_price} onChange={e => preco(i.key, mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder={i.modo === 'veiculo' ? 'R$ 0,00' : 'R$ 0,00 por pessoa'} aria-label={`Valor ${i.modo === 'veiculo' ? 'por veículo' : 'por pessoa'} de ${i.name}`} className="h-8 w-full min-w-0 bg-transparent px-1 text-sm outline-none"/></label>
          </div>
          {falta && <p className="mt-1 text-xs font-semibold text-amber-700">{i.por_veiculo && !(i.veiculo || i.opcional) ? 'Escolha o veículo: o valor da sua tabela entra sozinho.' : 'Sob cotação: informe o valor combinado.'}</p>}
          <CobrarPor item={i} opcoes={opcoes} onChange={(campos) => detalhe(i.key, campos)}/>
          <DetalhesItem item={i} opcoes={opcoes} onChange={(campos) => detalhe(i.key, campos)}/>
        </div>
      </li> })}</ul> : <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center text-gray-500"><ShoppingBasket size={40} className="mb-2 text-gray-300"/><p className="font-semibold text-gray-700">Cesta vazia</p><p className="text-sm">Toque no + dos serviços para adicionar.</p></div>}
    <div className="border-t border-gray-100 p-4">
      <button type="button" disabled={!cesta.length || travaCesta} onClick={() => { setCestaAberta(false); setModal('checkout') }} className="flex h-12 w-full items-center rounded-xl bg-brand px-4 font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
        <span className="flex-1 text-left lg:text-sm">{avisoCesta && cesta.length ? avisoCesta : 'Continuar'}</span><span>{brl(total)}</span><ChevronRight size={18} className="ml-1" aria-hidden="true"/></button>
    </div>
  </div>

  return <div className="-mx-4 flex flex-col lg:mx-0">
    <h1 className="sr-only">Vender</h1>
    <div className="lg:flex lg:flex-wrap lg:items-center lg:gap-2">
      {abas}
      <div className="hidden items-center gap-2 lg:flex">
        <BotaoCaixa/>
        <button type="button" onClick={() => setModal('livre')} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-4 text-sm font-bold text-emerald-700 hover:bg-emerald-50"><PlusCircle size={16} aria-hidden="true"/>Lançamento</button>
        {semDespesa ? null : <button type="button" onClick={() => setModal('despesa')} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-red-300 bg-white px-4 text-sm font-bold text-red-600 hover:bg-red-50"><MinusCircle size={16} aria-hidden="true"/>Nova despesa</button>}
      </div>
      {/* Celular: cartão escuro com o saldo do dia e atalhos quadrados (referência: apps de banco) */}
      <div className="px-4 pt-3 lg:hidden"><TopoPdv atalhos={[[PlusCircle, 'Lançamento', () => setModal('livre')], ...(semDespesa ? [] : [[MinusCircle, 'Despesa', () => setModal('despesa')]]), [Receipt, 'Extrato', () => (onExtrato ? onExtrato() : navigate('/caixa?aba=extrato', { replace: true }))], [Users, 'Clientes', () => navigate('/clientes', { replace: true })]]}/></div>
    </div>
    <div className="flex min-h-0 flex-1 lg:mt-4 lg:gap-5">
      <section className="min-w-0 flex-1 py-4 pb-28 lg:py-0">
        <div className="px-4 lg:px-0"><label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3"><Search size={18} className="text-gray-400" aria-hidden="true"/>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar serviços" aria-label="Buscar serviços" className="h-11 flex-1 bg-transparent outline-none"/>
          {busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca" className="text-gray-400"><X size={16}/></button>}</label></div>
        {isLoading ? <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-gray-400"/></div>
        : termo ? <div className="mt-4 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 lg:px-0 xl:grid-cols-4">{achados.map(s => <Cartao key={s.id} s={s}/>)}
            {!achados.length && <p className="col-span-full py-10 text-center text-gray-500">Nenhum serviço com “{busca}”. Use “Lançamento” para vender outra coisa.</p>}</div>
        : grupos.map(([nome, itens]) => <section key={nome} className="mt-5" aria-label={nome}>
            <Carrossel nome={nome} margem="px-4 lg:px-0" trilha="scroll-px-4 px-4"
              cabeca={<><h2 className="text-[15px] font-bold text-gray-900">{nome}</h2><span className="text-xs text-gray-400">{itens.length}</span></>}>{itens.map(s => <Cartao key={s.id} s={s} larguraFixa/>)}</Carrossel>
          </section>)}
        {!isLoading && !catalogo.length && <p className="px-4 py-10 text-center text-gray-500">Nenhum serviço ainda. Use “Lançamento” para registrar uma venda.</p>}
      </section>
      {/* PC: a altura desconta o que fica acima, para o "Continuar" nunca sair da tela;
          com muitos serviços, só a lista rola. */}
      <aside className="hidden max-h-[calc(100vh-232px)] w-[340px] shrink-0 self-start overflow-hidden rounded-2xl border border-gray-200 bg-white lg:sticky lg:top-0 lg:flex lg:flex-col xl:w-[360px]" aria-label="Cesta">{Cesta}</aside>
    </div>

    {/* Celular: barra da cesta */}
    <div data-rodape="celular" className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white p-3 lg:hidden">
      <button type="button" onClick={() => setCestaAberta(true)} className={'flex h-12 w-full items-center gap-2 rounded-xl px-4 font-bold ' + (cesta.length ? 'bg-brand text-white' : 'bg-gray-100 text-gray-500')}>
        <ShoppingBasket size={18} aria-hidden="true"/><span className="flex-1 text-left text-[15px]">{resumoCesta}</span>
        {cesta.length > 0 && (travaCesta ? <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs">{semValor ? 'Falta valor' : 'Falta dados da OS'}</span> : <span>{brl(total)}</span>)}</button>
    </div>
    {cestaAberta && <div className="fixed inset-0 z-40 flex flex-col bg-black/40 lg:hidden" role="dialog" aria-modal="true" aria-label="Cesta">
      <button type="button" className="flex-1" aria-label="Fechar cesta" onClick={() => setCestaAberta(false)}/>
      <div className="flex max-h-[85vh] flex-col rounded-t-2xl bg-white">{Cesta}</div>
    </div>}

    {modal === 'checkout' && <Checkout cesta={cesta} total={total} onClose={() => setModal(null)} onFeito={mov => { setCesta([]); setModal({ recibo: mov.id }) }}/>}
    {(modal === 'livre' || modal === 'despesa') && <MovimentoModal tipo={modal === 'livre' ? 'venda_livre' : 'despesa'} onClose={() => setModal(null)} onFeito={mov => setModal(modal === 'livre' ? { recibo: mov.id } : null)}/>}
    {modal?.recibo && <ReciboModal movimentoId={modal.recibo} onClose={() => setModal(null)}/>}
  </div>
}

function Checkout({ cesta, total, onClose, onFeito }) {
  const vendedor = ehVendedor(useAuth().user)
  const qc = useQueryClient()
  const [forma, setForma] = useState('pix')
  const [pendente, setPendente] = useState(false)
  const [data, setData] = useState(hojeISO())
  const [busca, setBusca] = useState('')
  const [cliente, setCliente] = useState(null) // { id?, name, phone }
  const [novo, setNovo] = useState(false)
  const [novoNome, setNovoNome] = useState('')
  const [novoTel, setNovoTel] = useState('')
  const [cpf, setCpf] = useState('')
  const [horario, setHorario] = useState('')
  // Um só local de embarque na cesta: já vem preenchido do cadastro. Com mais de um, a pessoa toca no certo.
  const locais = [...new Set(cesta.flatMap(i => i.embarques || [i.embarque]).filter(Boolean))]
  const [embarque, setEmbarque] = useState(locais.length === 1 ? locais[0] : '')
  const [passageiros, setPassageiros] = useState([])
  const pessoas = cesta.reduce((t, i) => Math.max(t, i.qty), 0)
  const [erro, setErro] = useState(null)
  const repasses = cesta.reduce((t, i) => t + (paraNumero(i.repasse) || 0), 0)
  const cpfDig = cpf.replace(/\D/g, '')
  const { data: res } = useQuery({ queryKey: ['pdv', 'clientes', busca], queryFn: () => api.pdvClientes(busca), enabled: busca.trim().length >= 2 && !cliente })
  const semPreco = cesta.some(i => !(paraNumero(i.unit_price) > 0))
  const { travado } = useCaixaParaDinheiro(forma, pendente)
  const m = useMutation({
    mutationFn: async () => {
      let c = cliente
      if (!c && novo && novoNome.trim()) c = await api.pdvCriarCliente({ name: novoNome.trim(), phone: novoTel || undefined })
      return api.pdvVenda({
        items: cesta.map(i => ({ service_id: i.service_id, name: i.name, ...quantidadeDoItem(i), unit_price: paraNumero(i.unit_price),
          ...(i.veiculo ? { veiculo: i.veiculo } : {}), ...(i.opcional ? { opcional: i.opcional } : {}),
          ...(i.exNome || i.exTel || i.exPix ? { executor: { nome: i.exNome || undefined, telefone: i.exTel || undefined, pix: i.exPix || undefined } } : {}),
          ...(i.repasse ? { repasse: repasseParaEnvio(paraNumero(i.repasse), i.repassePago, vendedor ? 'dinheiro' : i.repasseForma) } : {}) })),
        payment_method: forma, status: pendente ? 'pending' : 'paid', service_date: data || null, cliente_id: c?.id || null,
        detalhes: { horario: horario || null, embarque: embarque || undefined, cliente_cpf: cpfDig || undefined, ...(passageiros.length ? { passageiros: passageirosParaEnvio(passageiros) } : {}) },
      })
    },
    onSuccess: mov => { qc.invalidateQueries({ queryKey: ['pdv'] }); onFeito(mov) }, onError: e => setErro(e.message),
  })
  const et = useEtapas(4)
  const cpfRuimC = cpfDig.length > 0 && !cpfOk(cpfDig)
  const bloqueado = m.isPending || semPreco || cesta.some(i => faltaOS(i).length > 0) || !(total > 0) || travado || (cpfDig.length > 0 && !cpfOk(cpfDig)) || passageirosInvalidos(passageiros) || total - repasses < 0
  return <Modal titulo="Finalizar venda" onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); m.mutate() }} className="space-y-3">
      <Secao {...et.props(1)} titulo="Pedido" resumo={`${cesta.length} serviço(s) · ${brl(total)}`} podeAvancar={!semPreco && total > 0}>
        <div className="divide-y divide-gray-100 rounded-xl bg-white px-3 text-sm">{cesta.map(i => <div key={i.key} className="py-2.5">
          <p className="flex justify-between gap-3"><span className="min-w-0 truncate font-semibold text-gray-900">{i.modo === 'veiculo' ? quantosVeiculos(i) : i.qty}x {i.name}</span><span className="font-semibold tabular-nums">{brl(totalDe(i))}</span></p>
          {(i.veiculo || i.opcional || i.exNome || i.repasse) && <p className="mt-0.5 truncate text-[12px] text-gray-500">{[i.veiculo || i.opcional, i.modo === 'veiculo' ? `${i.qty} ${i.qty === 1 ? 'pessoa' : 'pessoas'}` : null, i.exNome, i.repasse ? 'repasse ' + i.repasse : null].filter(Boolean).join(' · ')}</p>}
        </div>)}</div>
        {semPreco && <p className="text-sm font-semibold text-amber-700">Informe o valor de todos os serviços na cesta.</p>}
      </Secao>
      <Secao {...et.props(2)} titulo="Cliente" resumo={[cliente?.name || (novo && novoNome) || 'Sem cliente', cpfDig.length === 11 ? 'CPF ok' : null, passageiros.length ? `+${passageiros.length} passageiro(s)` : null].filter(Boolean).join(' · ')} podeAvancar={!cpfRuimC && !passageirosInvalidos(passageiros)} falta="Confira o CPF e os nomes dos passageiros.">
        {cliente ? <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white p-2.5"><span className="flex-1 text-sm"><strong>{cliente.name}</strong>{cliente.phone ? ' · ' + cliente.phone : ''}</span>
          <button type="button" onClick={() => { setCliente(null); setNovo(false) }} className="text-sm font-semibold text-gray-500 underline">Trocar</button></div>
        : novo ? <div className="grid grid-cols-2 gap-2">
            <Rotulo t="Nome"><input autoFocus value={novoNome} onChange={e => setNovoNome(e.target.value)} placeholder="Nome do cliente" className={campo}/></Rotulo>
            <Rotulo t="WhatsApp"><input value={novoTel} onChange={e => setNovoTel(e.target.value)} placeholder="(88) 9…" inputMode="tel" className={campo}/></Rotulo></div>
        : <div className="relative"><Rotulo t="Buscar ou cadastrar"><input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Nome ou WhatsApp (opcional)" className={campo + ' bg-white'}/></Rotulo>
            {(res?.clientes?.length > 0 || busca.trim().length >= 2) && <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
              {(res?.clientes || []).slice(0, 5).map(c => <li key={c.id}><button type="button" onClick={() => setCliente(c)} className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50"><strong>{c.name}</strong>{c.phone ? ' · ' + c.phone : ''}</button></li>)}
              <li><button type="button" onClick={() => { setNovo(true); setCliente(null); setNovoNome(busca) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold text-brand hover:bg-gray-50"><UserPlus size={15} aria-hidden="true"/>Cadastrar novo cliente</button></li>
            </ul>}</div>}
        <Rotulo t="CPF (para a OS)"><input value={cpf} onChange={e => setCpf(mascaraCpf(e.target.value))} inputMode="numeric" placeholder="000.000.000-00" className={campo + (cpfDig.length === 11 && !cpfOk(cpfDig) ? ' border-red-400' : '')}/></Rotulo>
        {cpfDig.length === 11 && !cpfOk(cpfDig) && <p className="-mt-2 text-xs font-semibold text-red-600">CPF inválido. Confira os números.</p>}
        <Passageiros lista={passageiros} onChange={setPassageiros} pessoas={pessoas}/>
      </Secao>
      <Secao {...et.props(3)} titulo="Quando e onde" resumo={[data ? data.split('-').reverse().slice(0, 2).join('/') : 'Sem data', horario, embarque].filter(Boolean).join(' · ')}>
        <div className="grid grid-cols-2 gap-2">
          <Rotulo t="Data do passeio"><input type="date" value={data} onChange={e => setData(e.target.value)} className={campoData}/></Rotulo>
          <Rotulo t="Horário"><input type="time" value={horario} onChange={e => setHorario(e.target.value)} className={campoData}/></Rotulo>
        </div>
        <Rotulo t="Embarque"><input value={embarque} onChange={e => setEmbarque(e.target.value)} maxLength={200} placeholder="Pousada, local de encontro…" className={campo}/></Rotulo>
        <LocaisDoServico nomes={locais} valor={embarque} onEscolher={setEmbarque}/>
      </Secao>
      <Secao {...et.props(4)} titulo="Pagamento do cliente">
        <EscolhaForma valor={forma} onChange={setForma}/>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={pendente} onChange={e => setPendente(e.target.checked)} className="h-4 w-4"/>Cliente vai pagar depois (a receber)</label>
        <AvisoCaixaDinheiro forma={forma} pendente={pendente}/>
      </Secao>
      {erro && <p role="alert" className="text-sm font-semibold text-red-600">{erro}</p>}
      <RodapeValor total={total} repasse={repasses} pronto={et.concluiu}>
        <button type="submit" disabled={bloqueado} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{pendente ? 'Registrar a receber' : 'Confirmar pagamento'} · {brl(total)}</button>
      </RodapeValor>
    </form>
  </Modal>
}

const mascaraCpf = (v) => { const d = String(v || '').replace(/\D/g, '').slice(0, 11); return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4') }
function cpfOk(d) {
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}

// Detalhes da OS de cada serviço da cesta: veículo/opcional, executor, Pix e repasse.
// O que falta na OS de um serviço da cesta (todos obrigatórios).
function faltaOS(i) {
  const f = []
  if (!(i.veiculo || i.opcional)) f.push('veículo')
  if (!String(i.exNome || '').trim()) f.push('executor')
  if (!String(i.repasse || '').trim()) f.push('repasse')
  else if (paraNumero(i.repasse) > totalDe(i)) f.push('repasse menor que o valor')
  return f
}
const listaE = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1] : l[0]

// Por pessoa ou por veículo. Escolhido o veículo com valor na tela Preços, já vem por
// veículo; quem vende pode voltar ao valor por pessoa com um toque.
function CobrarPor({ item: i, opcoes, onChange }) {
  if (!temTabela(opcoes) || !(i.veiculo || i.opcional)) return null
  const porV = i.modo === 'veiculo', n = quantosVeiculos(i), tabela = valorDoVeiculo(opcoes, i.service_id, i), valor = paraNumero(i.unit_price) || 0
  const nome = i.veiculo || i.opcional, daTabela = porV && tabela && valor === tabela.preco
  return <div className="mt-2">
    <div role="radiogroup" aria-label={'Como cobrar ' + i.name} className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-0.5">
      {[['pessoa', 'Por pessoa'], ['veiculo', i.veiculo ? 'Por veículo' : 'Pelo serviço']].map(([k, r]) => <button key={k} type="button" role="radio" aria-checked={i.modo === k} onClick={() => i.modo !== k && onChange(comValor(aoTrocarModo(i, k, opcoes)))}
        className={'h-8 rounded-md text-[12px] font-bold ' + (i.modo === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500')}>{r}</button>)}</div>
    {porV && <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-gray-600">
      <span className="min-w-0">{n > 1 && valor > 0 ? <>{n} × {brl(valor)} = <strong className="text-gray-900">{brl(totalDe(i))}</strong></> : daTabela ? 'Valor da sua tabela' : i.veiculo ? 'Quantos veículos' : 'Quantidade'}</span>
      <span className="flex shrink-0 items-center rounded-full border border-gray-200 bg-white">
        <button type="button" disabled={n <= 1} onClick={() => onChange({ nv: n - 1 })} aria-label={'Menos um: ' + nome} className="grid h-7 w-7 place-items-center disabled:opacity-30"><Minus size={12}/></button>
        <span className="w-4 text-center font-bold text-gray-900">{n}</span>
        <button type="button" disabled={n >= 50} onClick={() => onChange({ nv: n + 1 })} aria-label={'Mais um: ' + nome} className="grid h-7 w-7 place-items-center"><Plus size={12}/></button></span></div>}
    {porV && i.lugares && i.qty > n * i.lugares && <p className="mt-1 text-[11px] font-semibold text-amber-700">{i.qty} pessoas para {n * i.lugares} lugares. Confira a quantidade.</p>}
  </div>
}

// Detalhes da OS de cada serviço da cesta: veículo/opcional, executor, Pix e
// repasse. Abre sozinho enquanto faltar algo obrigatório.
function DetalhesItem({ item: i, opcoes, onChange }) {
  const vendedor = ehVendedor(useAuth().user)
  const falta = faltaOS(i)
  const [aberto, setAberto] = useState(falta.length > 0)
  const [digitar, setDigitar] = useState(false)
  const precoNaLista = (v) => { const p = opcoes?.precos?.[i.service_id]?.[v.id]; return p > 0 ? ' · ' + brl(p) : '' }
  const temLista = (opcoes?.veiculos || []).length + (opcoes?.opcionais || []).length > 0
  const resumo = [i.veiculo || i.opcional, i.exNome, i.repasse ? 'repasse ' + i.repasse : null].filter(Boolean).join(' · ')
  const campoP = 'block h-9 w-full min-w-0 rounded-lg border bg-white px-2 text-[13px] outline-none focus:ring-2 focus:ring-brand/30 '
  const borda = (ok) => ok ? 'border-gray-200' : 'border-amber-400'
  const rot = 'block text-[11px] font-semibold text-gray-500'
  return <div className="mt-2">
    <button type="button" onClick={() => setAberto(v => !v)} aria-expanded={aberto} className={'flex w-full items-center gap-1.5 text-left text-[12px] font-semibold ' + (falta.length ? 'text-amber-700' : 'text-gray-600')}>
      <ChevronRight size={14} className={aberto ? 'rotate-90' : ''} aria-hidden="true"/>
      {falta.length ? <span className="truncate">Falta {listaE(falta)} (obrigatório)</span> : <span className="truncate">{resumo}</span>}
    </button>
    {aberto && <div className="mt-2 space-y-2 rounded-xl bg-gray-50 p-2.5">
      <label className={rot}>Veículo ou serviço opcional *
        {temLista && !digitar ? <select value={i.veiculo ? 'v:' + i.veiculo : i.opcional ? 'o:' + i.opcional : ''} aria-label={'Veículo ou opcional de ' + i.name}
          onChange={e => { if (e.target.value === '__digitar') { setDigitar(true); onChange(comValor(aoEscolherVeiculo(i, {}, opcoes))); return } const [k, ...r] = e.target.value.split(':'); const v = r.join(':'); onChange(comValor(aoEscolherVeiculo(i, { veiculo: k === 'v' ? v : '', opcional: k === 'o' ? v : '' }, opcoes))) }} className={campoP + borda(i.veiculo || i.opcional) + ' mt-0.5'}>
          <option value="">Escolha</option>
          {(opcoes?.veiculos || []).length > 0 && <optgroup label="Veículos">{opcoes.veiculos.map(v => <option key={v.id} value={'v:' + v.nome}>{v.nome}{v.lugares ? ` (${v.lugares})` : ''}{precoNaLista(v)}</option>)}</optgroup>}
          {(opcoes?.opcionais || []).length > 0 && <optgroup label="Serviços opcionais">{opcoes.opcionais.map(v => <option key={v.id} value={'o:' + v.nome}>{v.nome}{precoNaLista(v)}</option>)}</optgroup>}
          <option value="__digitar">Outro (digitar)</option>
        </select>
        : <input value={i.veiculo || ''} onChange={e => onChange({ veiculo: e.target.value, opcional: '' })} maxLength={120} placeholder="Ex.: Buggy 01, Hilux prata" aria-label={'Veículo de ' + i.name} className={campoP + borda(i.veiculo) + ' mt-0.5'}/>}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={rot}>Motorista/executor *<input value={i.exNome || ''} onChange={e => onChange({ exNome: e.target.value })} maxLength={120} placeholder="Nome" aria-label={'Executor de ' + i.name} className={campoP + borda(String(i.exNome || '').trim()) + ' mt-0.5'}/></label>
        <label className={rot}>WhatsApp<input value={i.exTel || ''} onChange={e => onChange({ exTel: e.target.value })} inputMode="tel" placeholder="(88) 9…" aria-label={'WhatsApp do executor de ' + i.name} className={campoP + borda(true) + ' mt-0.5'}/></label>
      </div>
      {!vendedor && <label className={rot}>Chave Pix<input value={i.exPix || ''} onChange={e => onChange({ exPix: e.target.value })} maxLength={140} placeholder="CPF, telefone, e-mail ou aleatória" aria-label={'Chave Pix do executor de ' + i.name} className={campoP + borda(true) + ' mt-0.5'}/></label>}
      <div className="grid grid-cols-2 items-end gap-2">
        <label className={rot}>Repasse *<input value={i.repasse || ''} onChange={e => onChange({ repasse: mascaraDinheiro(e.target.value) })} inputMode="numeric" placeholder="R$ 0,00" aria-label={'Repasse de ' + i.name} className={campoP + borda(String(i.repasse || '').trim() && !falta.includes('repasse menor que o valor')) + ' mt-0.5'}/></label>
        <label className="flex h-9 items-center gap-1.5 text-[12px] text-gray-700"><input type="checkbox" checked={!!i.repassePago} onChange={e => onChange({ repassePago: e.target.checked })} className="h-4 w-4"/>Repasse pago</label>
      </div>
      {i.repassePago && <FormaRepasse valor={i.repasseForma} onChange={v => onChange({ repasseForma: v })}/>}
      {falta.includes('repasse menor que o valor') && <p className="text-[11px] font-semibold text-red-600">O repasse não pode ser maior que o valor do serviço.</p>}
    </div>}
  </div>
}
