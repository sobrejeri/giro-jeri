import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X, Loader2, MessageCircle, Printer, CheckCircle2, Wallet, QrCode, CreditCard, Banknote, MoreHorizontal, Eye, EyeOff } from 'lucide-react'
import { api } from '../../lib/api'

// Peças comuns do PDV da agência (Vender, Balanço, Clientes).
export const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const FORMAS = [['pix', 'Pix', QrCode], ['cartao', 'Cartão', CreditCard], ['dinheiro', 'Dinheiro', Banknote], ['outro', 'Outro', MoreHorizontal]]
export const ROTULO_FORMA = Object.fromEntries(FORMAS.map(([k, r]) => [k, r]))
export const hojeISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)
export const paraNumero = v => Number(String(v ?? '').replace(/\./g, '').replace(',', '.'))
export const campo = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-[15px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40'

export function Modal({ titulo, onClose, children, largo }) {
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label={titulo}>
    <div className={'max-h-[94vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl ' + (largo ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
      <div className="mb-4 flex items-center"><h2 className="flex-1 text-lg font-bold text-gray-900">{titulo}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100"><X size={18}/></button></div>
      {children}
    </div>
  </div>
}

export function EscolhaForma({ valor, onChange }) {
  return <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Forma de pagamento">
    {FORMAS.map(([k, rot, Ic]) => <button key={k} type="button" role="radio" aria-checked={valor === k} onClick={() => onChange(k)}
      className={'flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[13px] font-semibold ' + (valor === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-700 hover:border-gray-400')}>
      <Ic size={18} aria-hidden="true"/>{rot}</button>)}
  </div>
}

// Caixa: abrir (valor inicial) ou fechar (valor contado × esperado).
export function CaixaModal({ caixa, onClose, titulo, textoPular }) {
  const qc = useQueryClient()
  const [valor, setValor] = useState('')
  const [obs, setObs] = useState('')
  const [erro, setErro] = useState(null)
  const fechar = !!caixa
  const m = useMutation({
    mutationFn: () => fechar ? api.pdvFecharCaixa({ counted_amount: paraNumero(valor || 0), notes: obs || undefined }) : api.pdvAbrirCaixa({ opening_amount: paraNumero(valor || 0) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pdv'] }); onClose() }, onError: e => setErro(e.message),
  })
  const contado = paraNumero(valor || 0), dif = fechar && valor !== '' ? Math.round((contado - Number(caixa.expected_amount)) * 100) / 100 : null
  return <Modal titulo={titulo || (fechar ? 'Fechar caixa' : 'Abrir caixa')} onClose={onClose}>
    {!fechar && textoPular && <p className="-mt-2 mb-3 text-sm text-gray-500">Abra o caixa para registrar vendas em dinheiro e conferir a gaveta no fim do dia. Pix e cartão funcionam mesmo com o caixa fechado.</p>}
    <form onSubmit={e => { e.preventDefault(); m.mutate() }}>
      {fechar && <div className="mb-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-gray-500">Vendas do caixa</p><p className="text-lg font-bold text-emerald-700">{brl(caixa.resumo?.vendas)}</p></div>
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-gray-500">Dinheiro esperado</p><p className="text-lg font-bold text-gray-900">{brl(caixa.expected_amount)}</p></div>
      </div>}
      <label className="block text-sm font-semibold text-gray-700">{fechar ? 'Dinheiro contado na gaveta (R$)' : 'Dinheiro na gaveta para troco (R$)'}
        <input autoFocus value={valor} onChange={e => { setErro(null); setValor(e.target.value) }} inputMode="decimal" placeholder="0,00" className={campo}/></label>
      {dif != null && <p className={'mt-2 text-sm font-semibold ' + (dif === 0 ? 'text-emerald-700' : dif > 0 ? 'text-sky-700' : 'text-red-600')}>{dif === 0 ? 'Bateu certinho.' : dif > 0 ? `Sobrando ${brl(dif)}` : `Faltando ${brl(-dif)}`}</p>}
      {fechar && <label className="mt-3 block text-sm font-semibold text-gray-700">Observação<input value={obs} onChange={e => setObs(e.target.value)} maxLength={500} className={campo}/></label>}
      {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{erro}</p>}
      <button type="submit" disabled={m.isPending} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gray-900 py-3 font-bold text-white disabled:opacity-60">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{fechar ? 'Fechar caixa' : 'Abrir caixa'}</button>
      {textoPular && <button type="button" onClick={onClose} className="mt-2 w-full rounded-xl py-3 font-bold text-gray-600 hover:bg-gray-50">{textoPular}</button>}
    </form>
  </Modal>
}

// Venda livre (sem item do catálogo) ou despesa.
export function MovimentoModal({ tipo, onClose, onFeito }) {
  const qc = useQueryClient()
  const despesa = tipo === 'despesa'
  const [f, setF] = useState({ description: '', total: '', payment_method: 'pix', status: 'paid', customer_name: '' })
  const [erro, setErro] = useState(null)
  const set = (k, v) => { setErro(null); setF(x => ({ ...x, [k]: v })) }
  const { travado } = useCaixaParaDinheiro(f.payment_method, f.status === 'pending')
  const m = useMutation({
    mutationFn: () => {
      const body = { description: f.description, total: paraNumero(f.total), payment_method: f.payment_method, status: f.status }
      return despesa ? api.pdvDespesa(body) : api.pdvVendaLivre({ ...body, customer_name: f.customer_name || undefined })
    },
    onSuccess: mov => { qc.invalidateQueries({ queryKey: ['pdv'] }); onFeito ? onFeito(mov) : onClose() }, onError: e => setErro(e.message),
  })
  return <Modal titulo={despesa ? 'Nova despesa' : 'Venda livre'} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); m.mutate() }} className="space-y-3">
      <label className="block text-sm font-semibold text-gray-700">{despesa ? 'O que foi pago' : 'O que foi vendido'} *<input autoFocus value={f.description} onChange={e => set('description', e.target.value)} maxLength={300} required placeholder={despesa ? 'Ex.: Combustível do buggy' : 'Ex.: Transfer até o Preá'} className={campo}/></label>
      <label className="block text-sm font-semibold text-gray-700">Valor (R$) *<input value={f.total} onChange={e => set('total', e.target.value)} inputMode="decimal" required placeholder="0,00" className={campo}/></label>
      {!despesa && <label className="block text-sm font-semibold text-gray-700">Cliente<input value={f.customer_name} onChange={e => set('customer_name', e.target.value)} maxLength={200} placeholder="Opcional" className={campo}/></label>}
      <div><p className="mb-1 text-sm font-semibold text-gray-700">Forma de pagamento</p><EscolhaForma valor={f.payment_method} onChange={v => set('payment_method', v)}/></div>
      <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.status === 'pending'} onChange={e => set('status', e.target.checked ? 'pending' : 'paid')} className="h-4 w-4"/>{despesa ? 'Ainda vou pagar (a pagar)' : 'Ainda vou receber (a receber)'}</label>
      <AvisoCaixaDinheiro forma={f.payment_method} pendente={f.status === 'pending'}/>
      {erro && <p role="alert" className="text-sm font-semibold text-red-600">{erro}</p>}
      <button type="submit" disabled={m.isPending || travado} className={'flex w-full items-center justify-center gap-2 rounded-xl py-3 font-bold text-white disabled:opacity-60 ' + (despesa ? 'bg-red-600' : 'bg-emerald-600')}>{m.isPending && <Loader2 size={16} className="animate-spin"/>}{despesa ? 'Registrar despesa' : 'Registrar venda'}</button>
    </form>
  </Modal>
}

// Recibo: mostra, envia no WhatsApp do cliente e imprime.
export function ReciboModal({ movimentoId, onClose }) {
  const { data, isLoading } = useQuery({ queryKey: ['pdv', 'recibo', movimentoId], queryFn: () => api.pdvRecibo(movimentoId) })
  const mov = data?.movimento
  const tel = (mov?.customer_phone || '').replace(/\D/g, '')
  const zap = data ? `https://wa.me/${tel ? (tel.length <= 11 ? '55' + tel : tel) : ''}?text=${encodeURIComponent(data.texto)}` : null
  return <Modal titulo="Venda registrada" onClose={onClose}>
    {isLoading || !mov ? <div className="grid place-items-center py-10"><Loader2 className="animate-spin text-gray-400"/></div> : <>
      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-800"><CheckCircle2 size={20} aria-hidden="true"/><p className="font-semibold">{mov.status === 'pending' ? 'Venda registrada como a receber.' : 'Pagamento registrado.'}</p></div>
      <div id="recibo-pdv" className="mt-4 rounded-xl border border-dashed border-gray-300 p-4 font-mono text-[13px] leading-relaxed text-gray-800 whitespace-pre-wrap">{data.texto.replace(/\*/g, '')}</div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <a href={zap} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-[#1fa855] py-3 font-bold text-white"><MessageCircle size={17} aria-hidden="true"/>Enviar no WhatsApp</a>
        <button type="button" onClick={() => imprimir(data.texto)} className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 py-3 font-bold text-gray-800"><Printer size={17} aria-hidden="true"/>Imprimir</button>
      </div>
      <button type="button" onClick={onClose} className="mt-2 w-full rounded-xl py-3 font-bold text-gray-600 hover:bg-gray-50">Nova venda</button>
    </>}
  </Modal>
}

function imprimir(texto) {
  const w = window.open('', '_blank', 'width=380,height=600')
  if (!w) return
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  w.document.write(`<!doctype html><title>Recibo</title><pre style="font:13px/1.5 monospace;white-space:pre-wrap;margin:16px">${esc(texto.replace(/\*/g, ''))}</pre>`)
  w.document.close(); w.focus(); w.print()
}

// Barra do caixa: situação + abrir/fechar.
export function BotaoCaixa({ compacto }) {
  const { data } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa() })
  const [aberto, setAberto] = useState(false)
  if (data?.available === false) return null
  const caixa = data?.caixa
  return <>
    <button type="button" onClick={() => setAberto(true)} className={'inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-bold ' + (caixa ? 'border border-emerald-300 bg-emerald-50 text-emerald-800' : 'bg-gray-900 text-white')}>
      <Wallet size={16} aria-hidden="true"/>{caixa ? (compacto ? <><span className="lg:hidden">Fechar caixa</span><span className="hidden lg:inline">Caixa aberto · Fechar</span></> : 'Caixa aberto · Fechar') : 'Abrir caixa'}
    </button>
    {aberto && <CaixaModal caixa={caixa} onClose={() => setAberto(false)}/>}
  </>
}

// Topo do PDV no celular, no estilo dos apps de banco: cartão escuro com o
// saldo do dia (dá para esconder os valores no olho) e atalhos quadrados.
export function TopoPdv({ atalhos = [] }) {
  const { data: mov } = useQuery({ queryKey: ['pdv', 'movimentos', 'diario', hojeISO(), ''], queryFn: () => api.pdvMovimentos({ periodo: 'diario', data: hojeISO() }) })
  const { data: cx } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa() })
  const [oculto, setOculto] = useState(() => { try { return localStorage.getItem('pdv_ocultar') === '1' } catch { return false } })
  const [caixaModal, setCaixaModal] = useState(false)
  const r = mov?.resumo || {}
  const caixa = cx?.caixa
  const v = n => oculto ? 'R$ ••••' : brl(n)
  const alternar = () => { setOculto(o => { try { localStorage.setItem('pdv_ocultar', o ? '0' : '1') } catch { /* sem storage */ } return !o }) }
  return <div className="rounded-3xl bg-[#121214] p-3 text-white">
    <div className="grid grid-cols-[1.4fr_1fr] gap-2">
      <div className="rounded-2xl bg-white/[0.07] p-3.5">
        <p className="flex items-center gap-1.5 text-[12px] text-white/60"><span className={'h-2 w-2 rounded-full ' + (caixa ? 'bg-emerald-400' : 'bg-white/30')} aria-hidden="true"/>{caixa ? 'Caixa aberto' : 'Caixa fechado'}</p>
        <p className="mt-1 text-[11px] uppercase tracking-wide text-white/50">Saldo de hoje</p>
        <p className="text-[22px] font-bold leading-tight">{v(r.balanco)}</p>
        <button type="button" onClick={() => setCaixaModal(true)} className="mt-2 text-[13px] font-semibold text-sky-400">{caixa ? 'Fechar caixa' : 'Abrir caixa'}</button>
      </div>
      <div className="flex flex-col justify-between rounded-2xl bg-white/[0.07] p-3.5">
        <div className="flex items-start justify-between"><p className="text-[12px] text-white/60">Vendas</p>
          <button type="button" onClick={alternar} aria-label={oculto ? 'Mostrar valores' : 'Esconder valores'} className="-m-1 p-1 text-white/70">{oculto ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
        <p className="text-[15px] font-bold">{v(r.vendas)}</p>
        <p className="text-[12px] text-white/60">A receber</p><p className="text-[14px] font-semibold text-amber-300">{v(r.a_receber)}</p>
      </div>
    </div>
    {atalhos.length > 0 && <div className="mt-2 grid grid-cols-4 gap-2">{atalhos.map(([Ic, rot, acao]) =>
      <button key={rot} type="button" onClick={acao} className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-2xl bg-white/[0.07] text-[12px] font-semibold text-white/90 active:bg-white/15">
        <Ic size={20} aria-hidden="true"/>{rot}</button>)}</div>}
    {caixaModal && <CaixaModal caixa={caixa} onClose={() => setCaixaModal(false)}/>}
  </div>
}

// Dinheiro em espécie só com o caixa aberto (Pix, cartão e "a receber" não
// passam pela gaveta). Devolve se a venda está travada e o aviso para mostrar.
export function useCaixaParaDinheiro(forma, pendente) {
  const { data } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa() })
  const travado = forma === 'dinheiro' && !pendente && data?.available !== false && !!data && !data.caixa
  return { travado, caixa: data?.caixa || null }
}
export function AvisoCaixaDinheiro({ forma, pendente }) {
  const { travado } = useCaixaParaDinheiro(forma, pendente)
  const [abrir, setAbrir] = useState(false)
  if (!travado) return null
  return <div className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3" role="alert">
    <Wallet size={20} className="shrink-0 text-amber-700" aria-hidden="true"/>
    <p className="flex-1 text-sm text-amber-900">Para receber em dinheiro, abra o caixa.</p>
    <button type="button" onClick={() => setAbrir(true)} className="shrink-0 rounded-lg bg-gray-900 px-3 py-2 text-xs font-bold text-white">Abrir caixa</button>
    {abrir && <CaixaModal caixa={null} onClose={() => setAbrir(false)}/>}
  </div>
}

// Lembrete depois do login: uma vez por dia, se o caixa estiver fechado.
export function LembreteCaixa() {
  const hoje = hojeISO()
  const [visto, setVisto] = useState(() => { try { return localStorage.getItem('pdv_lembrete_caixa') === hoje } catch { return false } })
  const { data } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa(), enabled: !visto })
  const [aberto, setAberto] = useState(true)
  const marcar = () => { try { localStorage.setItem('pdv_lembrete_caixa', hoje) } catch { /* sem storage */ } setVisto(true) }
  if (visto || !data || data.available === false || data.caixa || !aberto) return null
  const h = new Date().getHours()
  const saudacao = h < 12 ? 'Bom dia!' : h < 18 ? 'Boa tarde!' : 'Boa noite!'
  return <CaixaModal caixa={null} titulo={`${saudacao} Abrir o caixa de hoje?`} textoPular="Agora não"
    onClose={() => { marcar(); setAberto(false) }}/>
}
