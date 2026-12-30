import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X, Loader2, MessageCircle, Printer, CheckCircle2, Wallet, QrCode, CreditCard, Banknote, MoreHorizontal, Eye, EyeOff, Pencil, Check } from 'lucide-react'
import { api } from '../../lib/api'
import { valorDoVeiculo } from '../../lib/valorDoVeiculo'
import { useAuth } from '../../contexts/AuthContext'
import { ehVendedor } from '../../lib/vendedores'
import { casa, daEquipe } from '../../lib/cooperativa'

// Peças comuns do PDV da agência (Vender, Balanço, Clientes).
export const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const FORMAS = [['pix', 'Pix', QrCode], ['cartao', 'Cartão', CreditCard], ['dinheiro', 'Dinheiro', Banknote], ['outro', 'Outro', MoreHorizontal]]
export const ROTULO_FORMA = Object.fromEntries(FORMAS.map(([k, r]) => [k, r]))
export const hojeISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)
// Dia do caixa (turno): de 01:00 às 00:59 em Fortaleza. Usado no extrato e no
// resumo; a data do passeio continua sendo a do calendário (hojeISO).
export const diaTurnoISO = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10)
// "R$ 1.234,56" | "1.234,56" | "150" → 1234.56 / 150
export const paraNumero = v => { const t = String(v ?? '').replace(/[^\d,.-]/g, ''); return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t) }
// Campo de dinheiro: digitar só números e o valor vai se formando em R$ 0,00 (centavos à direita).
export const mascaraDinheiro = (v) => {
  const d = String(v ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 11)
  if (!d) return ''
  const n = d.padStart(3, '0')
  return 'R$ ' + Number(n.slice(0, -2)).toLocaleString('pt-BR') + ',' + n.slice(-2)
}
export const dinheiroDe = (n) => (n == null || n === '' || !Number.isFinite(Number(n)) ? '' : mascaraDinheiro(Math.round(Number(n) * 100)))
export const campo = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-[15px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40'

export function Modal({ titulo, onClose, children, largo }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className={'max-h-[94vh] max-h-[calc(100dvh-1.5rem)] w-full min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 sm:p-5 ' + (largo ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="mb-4 flex items-start gap-2"><h2 className="min-w-0 flex-1 break-words text-lg font-bold leading-snug text-gray-900">{titulo}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-gray-100"><X size={18}/></button></div>
        {children}
      </div>
    </div>, document.body
  )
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
    {!fechar && textoPular && <p className="-mt-2 mb-3 text-sm text-gray-500">Abra o caixa para fazer lançamentos e conferir a gaveta no fim do turno.</p>}
    <form onSubmit={e => { e.preventDefault(); m.mutate() }}>
      {fechar && <div className="mb-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-gray-500">Vendas do caixa</p><p className="text-lg font-bold text-emerald-700">{brl(caixa.resumo?.vendas)}</p></div>
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-gray-500">Dinheiro esperado</p><p className="text-lg font-bold text-gray-900">{brl(caixa.expected_amount)}</p></div>
      </div>}
      <label className="block text-sm font-semibold text-gray-700">{fechar ? 'Dinheiro contado na gaveta (R$)' : 'Dinheiro na gaveta para troco (R$)'}
        <input value={valor} onChange={e => { setErro(null); setValor(mascaraDinheiro(e.target.value)) }} inputMode="numeric" placeholder="R$ 0,00" className={campo + ' !text-base'}/></label>
      {dif != null && <p className={'mt-2 text-sm font-semibold ' + (dif === 0 ? 'text-emerald-700' : dif > 0 ? 'text-sky-700' : 'text-red-600')}>{dif === 0 ? 'Bateu certinho.' : dif > 0 ? `Sobrando ${brl(dif)}` : `Faltando ${brl(-dif)}`}</p>}
      {fechar && <label className="mt-3 block text-sm font-semibold text-gray-700">Observação<input value={obs} onChange={e => setObs(e.target.value)} maxLength={500} className={campo + ' !text-base'}/></label>}
      <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-[12px] text-gray-500">{fechar ? 'Se você não fechar, o caixa fecha sozinho às 00:59, sem a contagem da gaveta.' : 'O caixa fecha sozinho às 00:59 (fim do turno) se você não fechar antes.'}</p>
      {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{erro}</p>}
      <button type="submit" disabled={m.isPending} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gray-900 py-3 font-bold text-white disabled:opacity-60">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{fechar ? 'Fechar caixa' : 'Abrir caixa'}</button>
      {textoPular && <button type="button" onClick={onClose} className="mt-2 w-full rounded-xl py-3 font-bold text-gray-600 hover:bg-gray-50">{textoPular}</button>}
    </form>
  </Modal>
}

// Venda livre (sem item do catálogo) ou despesa.
// Blocos dos formulários do PDV: cada assunto num cartão numerado, campos com
// rótulo em cima, e o rodapé fixo com o resumo do valor e o botão.
export const campoData = campo + ' h-[46px] min-w-0 appearance-none bg-white text-left [&::-webkit-date-and-time-value]:text-left'
// Etapas: só uma aberta por vez. "Continuar" fecha a etapa (mostra o resumo,
// o ✓ e o lápis) e abre a próxima; o lápis reabre uma etapa já feita e fecha a
// que estava aberta. Etapas ainda não alcançadas ficam apagadas.
export function useEtapas(ultima, jaFeito = false) {
  const [atual, setAtual] = useState(1)
  // Ao editar, todas as etapas já estão preenchidas.
  const [max, setMax] = useState(jaFeito ? ultima + 1 : 1)
  return {
    concluiu: max >= ultima,
    props: (n) => ({ n, aberta: atual === n, feita: n < max, liberada: n <= max, ultima: n === ultima,
      onAbrir: () => { if (n <= max) setAtual(n) },
      onProximo: () => { const prox = Math.min(n + 1, ultima); setAtual(prox); setMax(m => Math.max(m, prox)) } }),
  }
}
export function Secao({ n, titulo, resumo, children, aberta, feita, liberada = true, ultima, onAbrir, onProximo, podeAvancar = true, falta, textoAvancar = 'Continuar' }) {
  const ref = useRef(null)
  useEffect(() => { if (aberta && n > 1) ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, [aberta, n])
  const badge = feita && !aberta
    ? <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check size={14} strokeWidth={3} aria-hidden="true"/></span>
    : <span className={'grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold ' + (liberada ? 'bg-[#121214] text-white' : 'bg-gray-200 text-gray-500')}>{n}</span>
  return <section ref={ref} className={'scroll-mt-2 rounded-2xl border p-4 transition-colors ' + (aberta ? 'border-gray-200 bg-white shadow-sm' : 'border-gray-100 bg-gray-50/70')}>
    {aberta ? <div className="flex items-center gap-2.5">{badge}<span className="text-[15px] font-bold text-gray-900">{titulo}</span></div>
    : <button type="button" onClick={onAbrir} disabled={!liberada} aria-label={feita ? 'Editar ' + titulo : titulo} className="flex w-full items-center gap-2.5 text-left disabled:cursor-default">
        {badge}
        <span className="min-w-0 flex-1"><span className={'block text-[15px] font-bold ' + (liberada ? 'text-gray-900' : 'text-gray-400')}>{titulo}</span>
          {feita && resumo && <span className="block truncate text-[12px] text-gray-500">{resumo}</span>}</span>
        {feita && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-gray-600 shadow-sm"><Pencil size={14} aria-hidden="true"/></span>}
      </button>}
    {aberta && <div className="mt-3 space-y-3">{children}
      {!ultima && <>
        {!podeAvancar && falta && <p className="text-xs font-semibold text-amber-700">{falta}</p>}
        <button type="button" onClick={onProximo} disabled={!podeAvancar} className="flex h-11 w-full items-center justify-center rounded-xl bg-[#121214] text-sm font-bold text-white disabled:opacity-40">{textoAvancar}</button>
      </>}
    </div>}
  </section>
}
export const Rotulo = ({ t, children, className = '' }) => <label className={'block min-w-0 text-[13px] font-semibold text-gray-600 ' + className}>{t}{children}</label>
export function RodapeValor({ total, repasse = 0, children, pronto = true }) {
  const { user } = useAuth(), liquido = Math.round((total - repasse) * 100) / 100, vendedor = ehVendedor(user)
  return <div className="sticky -bottom-5 -mx-5 mt-4 border-t border-gray-100 bg-white px-5 pb-5 pt-3">
    {total > 0 && <div className="mb-3 flex items-end justify-between gap-3">
      <div className="text-[12px] leading-tight text-gray-500"><p>Total {brl(total)}</p>{repasse > 0 && <p>Repasses − {brl(repasse)}</p>}</div>
      <div className="text-right"><p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{vendedor ? `A ${casa(user)} recebe` : 'Você recebe'}</p>
        <p className={'text-xl font-bold tabular-nums ' + (liquido < 0 ? 'text-red-600' : 'text-emerald-600')}>{brl(liquido)}</p></div>
    </div>}
    {pronto ? children : <p className="rounded-xl bg-gray-100 py-3 text-center text-[13px] font-semibold text-gray-500">Preencha as etapas para concluir</p>}
  </div>
}

/* Mais de um local no cadastro (do serviço ou dos serviços da cesta): um toque preenche o embarque. */
export function LocaisDoServico({ nomes, valor, onEscolher }) {
  if (!(nomes?.length > 1)) return null
  return <div role="group" aria-label="Locais de embarque do cadastro"><p className="text-[12px] text-gray-500">O cadastro tem mais de um local. Toque no combinado com o cliente:</p>
    <div className="mt-1.5 flex flex-wrap gap-2">{nomes.map(n => <button key={n} type="button" aria-pressed={valor === n} onClick={() => onEscolher(n)} className={`max-w-full truncate rounded-full border px-3 py-2 text-[13px] font-semibold ${valor === n ? 'border-brand bg-orange-50 text-brand' : 'border-gray-200 bg-white text-gray-700'}`}>{n}</button>)}</div></div>
}

const dataCurta = (d) => d ? d.split('-').reverse().slice(0, 2).join('/') : ''

export function MovimentoModal({ tipo, onClose, onFeito }) {
  const qc = useQueryClient()
  const despesa = tipo === 'despesa', vendedor = ehVendedor(useAuth().user)
  const [f, setF] = useState({ description: '', total: '', payment_method: 'pix', status: 'paid', customer_name: '', customer_phone: '', cpf: '',
    service_id: '', outro: false, data: hojeISO(), hora: '', embarque: '', veiculo: '', opcional: '', exNome: '', exTel: '', exPix: '', repasse: '', repassePago: false, repasseForma: 'pix', passageiros: [] })
  const [erro, setErro] = useState(null)
  const set = (k, v) => { setErro(null); setF(x => ({ ...x, [k]: v })) }
  const { travado } = useCaixaParaDinheiro(f.payment_method, f.status === 'pending')
  const { data: op } = useQuery({ queryKey: ['pdv', 'opcoes'], queryFn: () => api.pdvOpcoes(), enabled: !despesa, staleTime: 60_000 })
  const servicos = op?.servicos || []
  const grupos = [...new Set(servicos.map(s => s.grupo))]
  const total = paraNumero(f.total) || 0, repasse = despesa ? 0 : (paraNumero(f.repasse) || 0)
  const liquido = Math.round((total - repasse) * 100) / 100
  const cpfDig = f.cpf.replace(/\D/g, ''), cpfRuim = cpfDig.length > 0 && !cpfOk(cpfDig)
  // Valor da tela Preços para o veículo ou opcional escolhido. O digitado à mão fica.
  const valorDe = (servico, x, senao) => { const t = valorDoVeiculo(op, servico, x); return t ? { total: dinheiroDe(t.preco), daTabela: true } : { total: senao, daTabela: false } }
  const escolherVeiculo = (e) => setF(x => { const n = { ...x, ...e }, sv = servicos.find(s => s.id === x.service_id)
    return { ...n, ...(x.manual ? {} : valorDe(x.service_id, n, x.daTabela ? (sv?.preco ? dinheiroDe(sv.preco) : '') : x.total)) } })
  const precoNaLista = (v) => { const p = op?.precos?.[f.service_id]?.[v.id]; return p > 0 ? ' · ' + brl(p) : '' }
  const escolherServico = (v) => {
    if (v === '__outro') { setF(x => ({ ...x, service_id: '', outro: true, description: '' })); return }
    const sv = servicos.find(s => s.id === v)
    // Local de embarque do cadastro entra sozinho; o que foi digitado à mão fica. Com vários, a pessoa toca em um.
    const antes = servicos.find(s => s.id === f.service_id), doCadastro = [antes?.embarque, ...(antes?.embarques || [])]
    setF(x => ({ ...x, service_id: v, outro: false, manual: false, description: sv?.nome || '', embarque: sv?.embarque || (doCadastro.includes(x.embarque) ? '' : x.embarque), ...valorDe(v, x, sv?.preco ? dinheiroDe(sv.preco) : x.total) }))
  }
  const m = useMutation({
    mutationFn: () => {
      const body = { description: f.description, total, payment_method: f.payment_method, status: f.status }
      if (despesa) return api.pdvDespesa(body)
      const temEx = f.exNome || f.exTel || f.exPix || f.repasse
      return api.pdvVendaLivre({ ...body, customer_name: f.customer_name || undefined, customer_phone: f.customer_phone || undefined,
        detalhes: { service_id: f.service_id || null, cliente_cpf: cpfDig || undefined, ...(f.passageiros.length ? { passageiros: passageirosParaEnvio(f.passageiros) } : {}),
          data_hora: f.data ? f.data + (f.hora ? 'T' + f.hora : '') : null, embarque: f.embarque || undefined, veiculo: f.veiculo || undefined, opcional: f.opcional || undefined,
          ...(temEx ? { executor: { nome: f.exNome || undefined, telefone: f.exTel || undefined, pix: f.exPix || undefined } } : {}),
          ...(f.repasse ? { repasse: repasseParaEnvio(repasse, f.repassePago, vendedor ? 'dinheiro' : f.repasseForma) } : {}) } })
    },
    onSuccess: mov => { qc.invalidateQueries({ queryKey: ['pdv'] }); onFeito ? onFeito(mov) : onClose() }, onError: e => setErro(e.message),
  })
  const et = useEtapas(despesa ? 2 : 5)
  const resumos = {
    s: [f.description, total ? brl(total) : null, f.veiculo || f.opcional].filter(Boolean).join(' · '),
    q: [dataCurta(f.data), f.hora, f.embarque].filter(Boolean).join(' · ') || 'Sem data',
    c: [f.customer_name || 'Cliente sem nome', cpfDig.length === 11 ? 'CPF ok' : null, f.passageiros.length ? `+${f.passageiros.length} passageiro(s)` : null].filter(Boolean).join(' · '),
  }
  const sel = campo + ' bg-white'
  const resumoEx = [f.exNome, f.repasse ? 'repasse ' + f.repasse + (f.repassePago ? ' (pago)' : '') : null].filter(Boolean).join(' · ')
  const pagamento = <>
    <EscolhaForma valor={f.payment_method} onChange={v => set('payment_method', v)}/>
    <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.status === 'pending'} onChange={e => set('status', e.target.checked ? 'pending' : 'paid')} className="h-4 w-4"/>{despesa ? 'Ainda vou pagar (a pagar)' : 'Cliente ainda vai pagar (a receber)'}</label>
  </>
  return <Modal titulo={despesa ? 'Nova despesa' : 'Novo lançamento'} onClose={onClose}>
    {travado ? <AvisoCaixaDinheiro forma={f.payment_method} pendente={false}/> :
    <form onSubmit={e => { e.preventDefault(); m.mutate() }} className="space-y-3">
      {despesa ? <>
        <Secao {...et.props(1)} titulo="Despesa" resumo={[f.description, total ? brl(total) : null].filter(Boolean).join(' · ')} podeAvancar={!!f.description.trim() && total > 0} falta="Informe o que foi pago e o valor.">
          <Rotulo t="O que foi pago *"><input autoFocus value={f.description} onChange={e => set('description', e.target.value)} maxLength={300} required placeholder="Ex.: Combustível do buggy" className={campo}/></Rotulo>
          <Rotulo t="Valor *"><input value={f.total} onChange={e => set('total', mascaraDinheiro(e.target.value))} inputMode="numeric" required placeholder="R$ 0,00" className={campo}/></Rotulo>
        </Secao>
        <Secao {...et.props(2)} titulo="Pagamento">{pagamento}</Secao>
      </> : <>
        <Secao {...et.props(1)} titulo="Serviço" resumo={resumos.s} podeAvancar={!!f.description.trim() && total > 0 && !!(f.veiculo || f.opcional)} falta="Escolha o serviço, o veículo/opcional e informe o valor.">
          <Rotulo t="O que foi vendido *">
            <select value={f.outro ? '__outro' : f.service_id} onChange={e => escolherServico(e.target.value)} required={!f.outro} className={sel}>
              <option value="">Escolha o serviço</option>
              {grupos.map(g => <optgroup key={g} label={g}>{servicos.filter(s => s.grupo === g).map(s => <option key={s.id} value={s.id}>{s.nome}{s.preco ? ' — ' + brl(s.preco) : s.a_partir ? ' — a partir de ' + brl(s.a_partir) : ''}</option>)}</optgroup>)}
              <option value="__outro">Outro (digitar)</option>
            </select></Rotulo>
          {f.outro && <input autoFocus value={f.description} onChange={e => set('description', e.target.value)} maxLength={300} required placeholder="Descreva o serviço" aria-label="Descreva o serviço" className={campo}/>}
          <div className="grid grid-cols-2 gap-2">
            <Rotulo t="Valor *"><input value={f.total} onChange={e => { const v = mascaraDinheiro(e.target.value); setErro(null); setF(x => ({ ...x, total: v, manual: !!v, daTabela: false })) }} inputMode="numeric" required placeholder="R$ 0,00" className={campo}/></Rotulo>
            <Rotulo t="Veículo / opcional *">
              {(op?.veiculos || []).length + (op?.opcionais || []).length === 0 ? <input value={f.veiculo} onChange={e => setF(x => ({ ...x, veiculo: e.target.value, opcional: '' }))} maxLength={120} placeholder="Ex.: Buggy 01" className={campo}/> :
              <select value={f.veiculo ? 'v:' + f.veiculo : f.opcional ? 'o:' + f.opcional : ''} onChange={e => { const [k, ...r] = e.target.value.split(':'); const v = r.join(':'); escolherVeiculo({ veiculo: k === 'v' ? v : '', opcional: k === 'o' ? v : '' }) }} className={sel + ' h-[46px] truncate'}>
                <option value="">Escolha</option>
                {(op?.veiculos || []).length > 0 && <optgroup label="Veículos">{op.veiculos.map(v => <option key={v.id} value={'v:' + v.nome}>{v.nome}{v.lugares ? ` (${v.lugares} lugares)` : ''}{precoNaLista(v)}</option>)}</optgroup>}
                {(op?.opcionais || []).length > 0 && <optgroup label="Serviços opcionais">{op.opcionais.map(v => <option key={v.id} value={'o:' + v.nome}>{v.nome}{precoNaLista(v)}</option>)}</optgroup>}
              </select>}</Rotulo>
          </div>
          {f.daTabela && <p className="-mt-1 text-[12px] font-semibold text-emerald-700">Valor da sua tabela para {f.veiculo || f.opcional}.</p>}
        </Secao>
        <Secao {...et.props(2)} titulo="Quando e onde" resumo={resumos.q}>
          <div className="grid grid-cols-2 gap-2">
            <Rotulo t="Data"><input type="date" value={f.data} onChange={e => set('data', e.target.value)} className={campoData}/></Rotulo>
            <Rotulo t="Horário"><input type="time" value={f.hora} onChange={e => set('hora', e.target.value)} className={campoData}/></Rotulo>
          </div>
          <Rotulo t="Embarque"><input value={f.embarque} onChange={e => set('embarque', e.target.value)} maxLength={200} placeholder="Pousada, local de encontro…" className={campo}/></Rotulo>
          <LocaisDoServico nomes={servicos.find(s => s.id === f.service_id)?.embarques} valor={f.embarque} onEscolher={v => set('embarque', v)}/>
        </Secao>
        <Secao {...et.props(3)} titulo="Cliente" resumo={resumos.c} podeAvancar={!cpfRuim && !passageirosInvalidos(f.passageiros)} falta="Confira o CPF e os nomes dos passageiros.">
          <div className="grid grid-cols-2 gap-2">
            <Rotulo t="Nome"><input value={f.customer_name} onChange={e => set('customer_name', e.target.value)} maxLength={200} placeholder="Opcional" className={campo}/></Rotulo>
            <Rotulo t="WhatsApp"><input value={f.customer_phone} onChange={e => set('customer_phone', e.target.value)} inputMode="tel" placeholder="(88) 9…" className={campo}/></Rotulo>
          </div>
          <p className="-mt-1 text-xs text-gray-500">Com nome e WhatsApp, a compra fica na ficha do cliente.</p>
          <Rotulo t="CPF (para a OS)"><input value={f.cpf} onChange={e => set('cpf', mascaraCpf(e.target.value))} inputMode="numeric" placeholder="000.000.000-00" className={campo + (cpfRuim && cpfDig.length === 11 ? ' border-red-400' : '')}/></Rotulo>
          {cpfRuim && cpfDig.length === 11 && <p className="-mt-2 text-xs font-semibold text-red-600">CPF inválido. Confira os números.</p>}
          <Passageiros lista={f.passageiros} onChange={v => set('passageiros', v)}/>
        </Secao>
        <Secao {...et.props(4)} titulo="Motorista e repasse" resumo={resumoEx || 'Sem motorista ou repasse'} podeAvancar={liquido >= 0 && !!f.exNome.trim() && !!f.repasse.trim()} falta={liquido < 0 ? 'O repasse não pode ser maior que o valor.' : 'Informe o motorista/executor e o repasse.'}>
          <div className="grid grid-cols-2 gap-2">
            <Rotulo t="Motorista/executor *"><input value={f.exNome} onChange={e => set('exNome', e.target.value)} maxLength={120} placeholder="Nome" className={campo}/></Rotulo>
            <Rotulo t="WhatsApp"><input value={f.exTel} onChange={e => set('exTel', e.target.value)} inputMode="tel" placeholder="(88) 9…" className={campo}/></Rotulo>
          </div>
          {!vendedor && <Rotulo t="Chave Pix"><input value={f.exPix} onChange={e => set('exPix', e.target.value)} maxLength={140} placeholder="CPF, telefone, e-mail ou aleatória" className={campo}/></Rotulo>}
          <div className="grid grid-cols-2 items-end gap-2">
            <Rotulo t="Repasse *"><input value={f.repasse} onChange={e => set('repasse', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></Rotulo>
            <label className="flex h-[46px] items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700"><input type="checkbox" checked={f.repassePago} onChange={e => set('repassePago', e.target.checked)} className="h-4 w-4"/>Já paguei</label>
          </div>
          {f.repassePago && <FormaRepasse valor={f.repasseForma} onChange={v => set('repasseForma', v)}/>}
        </Secao>
        <Secao {...et.props(5)} titulo="Pagamento do cliente">{pagamento}</Secao>
      </>}
      {erro && <p role="alert" className="text-sm font-semibold text-red-600">{erro}</p>}
      <RodapeValor total={despesa ? 0 : total} repasse={repasse} pronto={et.concluiu}>
        <button type="submit" disabled={m.isPending || travado || (!despesa && (liquido < 0 || !(f.veiculo || f.opcional) || !f.exNome.trim() || !f.repasse.trim() || cpfRuim || passageirosInvalidos(f.passageiros)))} className={'flex h-12 w-full items-center justify-center gap-2 rounded-xl font-bold text-white disabled:opacity-60 ' + (despesa ? 'bg-red-600' : 'bg-emerald-600')}>{m.isPending && <Loader2 size={16} className="animate-spin"/>}{despesa ? `Registrar despesa${total ? ' · ' + brl(total) : ''}` : 'Registrar e gerar OS'}</button>
      </RodapeValor>
    </form>}
  </Modal>
}

// Como o repasse foi pago. Em dinheiro, sai da gaveta e desconta do esperado.
// Só envia a forma quando muda a conta da gaveta.
export const repasseParaEnvio = (valor, pago, forma) => ({ valor, pago: !!pago, ...(pago && forma === 'dinheiro' ? { forma } : {}) })
export function FormaRepasse({ valor, onChange }) {
  // Vendedor só paga repasse com o dinheiro da gaveta; em Pix, quem paga é a agência.
  const { user } = useAuth()
  if (ehVendedor(user)) return <p className="rounded-lg bg-white p-2.5 text-[12px] text-gray-600 ring-1 ring-gray-200">Pago com o dinheiro da sua gaveta. Repasse em Pix é com a {casa(user)}.</p>
  return <div><p className="mb-1 text-[12px] font-semibold text-gray-600">Como você pagou o repasse?</p>
    <div className="grid grid-cols-2 gap-1.5">{[['pix', 'Pix'], ['dinheiro', 'Dinheiro da gaveta']].map(([k, rot]) =>
      <button key={k} type="button" aria-pressed={(valor || 'pix') === k} onClick={() => onChange(k)} className={'h-10 rounded-lg border text-[12px] font-semibold ' + ((valor || 'pix') === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{rot}</button>)}</div></div>
}

// Baixa: recebi do cliente, paguei a despesa ou paguei o repasse. Pergunta a
// forma, porque só o dinheiro vivo mexe na gaveta.
export function BaixaModal({ baixa, onClose }) {
  const qc = useQueryClient()
  const rep = baixa.tipo === 'repasse'
  const vendedor = ehVendedor(useAuth().user)
  const [forma, setForma] = useState(rep ? (vendedor ? 'dinheiro' : 'pix') : (baixa.mov.payment_method || 'pix'))
  const { travado } = useCaixaParaDinheiro()
  const m = useMutation({
    mutationFn: () => rep ? api.pdvPagarRepasse(baixa.movimento_id, { indice: baixa.indice, forma }) : api.pdvAtualizarMovimento(baixa.mov.id, { status: 'paid', payment_method: forma }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pdv'] }); onClose() },
  })
  const titulo = rep ? 'Pagar repasse' : baixa.mov.kind === 'despesa' ? 'Pagar despesa' : 'Receber do cliente'
  return <Modal titulo={titulo} onClose={onClose}>
    <div className="mb-4 rounded-xl bg-gray-50 p-3"><p className="text-sm text-gray-600">{rep ? [baixa.executor, baixa.servico].filter(Boolean).join(' · ') : baixa.mov.description}</p>
      <p className="text-xl font-bold tabular-nums text-gray-900">{brl(rep ? baixa.valor : baixa.mov.total)}</p>
      {rep && baixa.pix && !vendedor && <p className="mt-1 break-all text-[13px] text-gray-600">Chave Pix: <strong>{baixa.pix}</strong></p>}</div>
    {travado ? <AvisoCaixaDinheiro/> : <>
      {rep ? <FormaRepasse valor={forma} onChange={setForma}/> : <EscolhaForma valor={forma} onChange={setForma}/>}
      {m.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}</p>}
      <button type="button" disabled={m.isPending} onClick={() => m.mutate()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">{m.isPending && <Loader2 size={16} className="animate-spin"/>}{rep || baixa.mov.kind === 'despesa' ? 'Confirmar que paguei' : 'Confirmar que recebi'}</button></>}
  </Modal>
}

// Recibo: mostra, envia no WhatsApp do cliente e imprime. `consulta` = aberto
// pelo Extrato, e não logo depois de registrar.
export function ReciboModal({ movimentoId, onClose, consulta = false }) {
  const { user } = useAuth()
  const [baixa, setBaixa] = useState(null)
  const { data, isLoading } = useQuery({ queryKey: ['pdv', 'recibo', movimentoId], queryFn: () => api.pdvRecibo(movimentoId) })
  const mov = data?.movimento
  const tel = (mov?.customer_phone || '').replace(/\D/g, '')
  const zap = data ? `https://wa.me/${tel ? (tel.length <= 11 ? '55' + tel : tel) : ''}?text=${encodeURIComponent(data.texto)}` : null
  return <Modal titulo={consulta ? 'Recibo e OS' : 'Lançamento registrado'} onClose={onClose}>
    {isLoading || !mov ? <div className="grid place-items-center py-10"><Loader2 className="animate-spin text-gray-400"/></div> : <>
      {mov.status === 'cancelled' ? <p className="rounded-xl bg-red-50 p-3 font-semibold text-red-700">Lançamento cancelado. Não envie esta OS.</p> : <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-800"><CheckCircle2 size={20} aria-hidden="true"/><p className="font-semibold">{mov.status === 'pending' ? 'Venda registrada como a receber.' : 'Pagamento registrado.'}</p></div>}
      <div id="recibo-pdv" className="mt-4 rounded-xl border border-dashed border-gray-300 p-4 font-mono text-[13px] leading-relaxed text-gray-800 whitespace-pre-wrap">{data.texto.replace(/\*/g, '')}</div>
      {mov.status !== 'cancelled' && (data.repasses || []).length > 0 && <div className="mt-4 rounded-xl bg-gray-50 p-3">
        <p className="text-sm font-bold text-gray-900">Repasses</p>
        {data.repasses.map((r, k) => <div key={k} className="mt-2 flex items-center gap-2 text-[13px]"><span className="min-w-0 flex-1 truncate text-gray-600">{r.executor || r.servico}</span><strong className="tabular-nums">{brl(r.valor)}</strong>
          {r.pago ? <span className="rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700">Pago</span>
            : <button type="button" onClick={() => setBaixa({ tipo: 'repasse', movimento_id: mov.id, ...r })} className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white">Pagar</button>}</div>)}
      </div>}
      {baixa && <BaixaModal baixa={baixa} onClose={() => setBaixa(null)}/>}
      {mov.status !== 'cancelled' && <div className="mt-4 grid grid-cols-[1.45fr_1fr] gap-2">
        <a href={zap} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#1fa855] px-2 py-3 text-[15px] font-bold text-white"><MessageCircle size={17} aria-hidden="true"/>Enviar no WhatsApp</a>
        <button type="button" onClick={() => imprimir(data.texto)} className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-2 py-3 text-[15px] font-bold text-gray-800"><Printer size={17} aria-hidden="true"/>Imprimir</button>
      </div>}
      {mov.status !== 'cancelled' && data.os_executor && ((data.executores || []).length > 0 || mov.detalhes?.veiculo || mov.detalhes?.data_hora || mov.detalhes?.horario || (mov.items || []).some(i => i.veiculo || i.opcional)) && <div className="mt-4 rounded-xl bg-gray-50 p-3">
        <p className="text-sm font-bold text-gray-900">Ordem de serviço (OS)</p>
        <p className="text-xs text-gray-500">Para o executor vai o repasse{ehVendedor(user) ? '' : ' e a chave Pix'}; para o cliente, só o serviço e o valor.</p>
        <div className="mt-2 grid gap-2">
          {(data.executores?.length ? data.executores : [{ nome: null, telefone: null, texto: data.os_executor }]).map((e, k) =>
            <a key={k} href={linkZap(e.telefone, e.texto)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl bg-gray-900 py-2.5 text-[13px] font-bold text-white"><MessageCircle size={15} aria-hidden="true"/>OS para {e.nome || 'o executor'}</a>)}
          <a href={linkZap(mov.customer_phone, data.os_cliente)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white py-2.5 text-[13px] font-bold text-gray-800"><MessageCircle size={15} aria-hidden="true"/>OS para o cliente</a>
        </div>
        <button type="button" onClick={() => imprimir(data.os_impressa || data.os_executor)} className="mt-2 w-full rounded-lg py-2 text-[13px] font-semibold text-gray-600 hover:bg-white">Imprimir OS</button>
      </div>}
      <button type="button" onClick={onClose} className="mt-2 w-full rounded-xl py-3 font-bold text-gray-600 hover:bg-gray-50">{consulta ? 'Fechar' : 'Novo lançamento'}</button>
    </>}
  </Modal>
}

// Só a conversa, sem texto pronto. Sem número, null.
export const zapDe = (tel) => { const d = String(tel || '').replace(/\D/g, ''); return d ? 'https://wa.me/' + (d.length <= 11 ? '55' + d : d) : null }
const linkZap = (tel, texto) => { const d = String(tel || '').replace(/\D/g, ''); return `https://wa.me/${d ? (d.length <= 11 ? '55' + d : d) : ''}?text=${encodeURIComponent(texto || '')}` }

function imprimir(texto) {
  const w = window.open('', '_blank', 'width=380,height=600')
  if (!w) return
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  w.document.write(`<!doctype html><title>${/^\W*ORDEM DE SERVIÇO/.test(texto) ? 'Ordem de serviço' : 'Recibo'}</title><pre style="font:13px/1.5 monospace;white-space:pre-wrap;margin:16px">${esc(texto.replace(/\*/g, ''))}</pre>`)
  w.document.close(); w.focus(); w.print()
}

// Barra do caixa: situação + abrir/fechar.
export function BotaoCaixa({ compacto }) {
  const { data } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa() })
  const [aberto, setAberto] = useState(false), { user } = useAuth()
  if (data?.available === false) return null
  const caixa = data?.caixa
  if (!caixa && user?.vendedor?.pausado) return null // desativado só fecha o que ficou aberto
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
  const { data: mov } = useQuery({ queryKey: ['pdv', 'movimentos', 'diario', diaTurnoISO(), ''], queryFn: () => api.pdvMovimentos({ periodo: 'diario', data: diaTurnoISO() }) })
  const { data: cx } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa() })
  const [oculto, setOculto] = useState(() => { try { return localStorage.getItem('pdv_ocultar') === '1' } catch { return false } })
  const [caixaModal, setCaixaModal] = useState(false)
  const caixa = cx?.caixa
  // Caixa aberto: números do TURNO (desse caixa). Fechado: do dia (01:00–00:59).
  const r = (caixa ? caixa.resumo : mov?.resumo) || {}
  const v = n => oculto ? 'R$ ••••' : brl(n)
  const alternar = () => { setOculto(o => { try { localStorage.setItem('pdv_ocultar', o ? '0' : '1') } catch { /* sem storage */ } return !o }) }
  return <div className="rounded-3xl bg-[#121214] p-3 text-white">
    <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
      <div className="rounded-2xl bg-white/[0.07] p-3.5 max-[359px]:p-2.5">
        <p className="flex items-center gap-1.5 text-[12px] text-white/60"><span className={'h-2 w-2 rounded-full ' + (caixa ? 'bg-emerald-400' : 'bg-white/30')} aria-hidden="true"/>{caixa ? 'Caixa aberto' : 'Caixa fechado'}</p>
        <p className="mt-1 text-[11px] uppercase tracking-wide text-white/50">{caixa ? 'Saldo do turno' : 'Saldo de hoje'}</p>
        <p className="text-[22px] font-bold leading-tight max-[359px]:text-[18px]">{v(r.balanco)}</p>
        {(r.repasses > 0 || r.repasses_pendentes > 0) && <p className="text-[12px] text-white/60">Líquido <strong className="text-emerald-400">{v(r.liquido)}</strong></p>}
        <button type="button" onClick={() => setCaixaModal(true)} className="mt-2 text-[13px] font-semibold text-sky-400">{caixa ? 'Fechar caixa' : 'Abrir caixa'}</button>
      </div>
      <div className="flex flex-col justify-between rounded-2xl bg-white/[0.07] p-3.5 max-[359px]:p-2.5">
        <div className="flex items-start justify-between"><p className="text-[12px] text-white/60">Vendas</p>
          <button type="button" onClick={alternar} aria-label={oculto ? 'Mostrar valores' : 'Esconder valores'} className="-m-1 p-1 text-white/70">{oculto ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
        <p className="text-[15px] font-bold max-[359px]:text-[13px]">{v(r.vendas)}</p>
        <p className="text-[12px] text-white/60">A receber</p><p className="text-[14px] font-semibold text-amber-300">{v(r.a_receber)}</p>
      </div>
    </div>
    {atalhos.length > 0 && <div className={'mt-2 grid gap-2 ' + (atalhos.length === 3 ? 'grid-cols-3' : 'grid-cols-4')}>{atalhos.map(([Ic, rot, acao]) =>
      <button key={rot} type="button" onClick={acao} className={(atalhos.length === 3 ? 'h-20' : 'aspect-square') + ' flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-white/[0.07] text-[11px] font-semibold tracking-tight text-white/90 active:bg-white/15 max-[359px]:text-[10px]'}>
        <Ic size={20} aria-hidden="true"/>{rot}</button>)}</div>}
    {caixaModal && <CaixaModal caixa={caixa} onClose={() => setCaixaModal(false)}/>}
  </div>
}

// Dinheiro em espécie só com o caixa aberto (Pix, cartão e "a receber" não
// passam pela gaveta). Devolve se a venda está travada e o aviso para mostrar.
export function useCaixaParaDinheiro(forma, pendente) {
  const { data } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa() })
  // Pedido do dono: qualquer lançamento só com o caixa aberto (forma/pendente ficam para compatibilidade).
  const travado = data?.available !== false && !!data && !data.caixa
  return { travado, caixa: data?.caixa || null }
}
export function AvisoCaixaDinheiro({ forma, pendente }) {
  const { travado } = useCaixaParaDinheiro(forma, pendente)
  const [abrir, setAbrir] = useState(false)
  if (!travado) return null
  return <div className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3" role="alert">
    <Wallet size={20} className="shrink-0 text-amber-700" aria-hidden="true"/>
    <p className="flex-1 text-sm text-amber-900">Abra o caixa para fazer lançamentos.</p>
    <button type="button" onClick={() => setAbrir(true)} className="shrink-0 rounded-lg bg-gray-900 px-3 py-2 text-xs font-bold text-white">Abrir caixa</button>
    {abrir && <CaixaModal caixa={null} onClose={() => setAbrir(false)}/>}
  </div>
}

// Lembrete depois do login: uma vez por dia, se o caixa estiver fechado.
export function LembreteCaixa() {
  const { pathname } = useLocation()
  // A configuração da loja e as demais telas não são operações de caixa. Quem está na fila da
  // cooperativa executa serviços: o lembrete só aparece no próprio Caixa.
  const naEquipe = !!daEquipe(useAuth().user)
  const telaCaixa = pathname === '/caixa' || (pathname === '/dashboard' && !naEquipe)
  const hoje = diaTurnoISO()
  const [visto, setVisto] = useState(() => { try { return localStorage.getItem('pdv_lembrete_caixa') === hoje } catch { return false } })
  const { data } = useQuery({ queryKey: ['pdv', 'caixa'], queryFn: () => api.pdvCaixa(), enabled: telaCaixa && !visto })
  const [aberto, setAberto] = useState(true)
  const marcar = () => { try { localStorage.setItem('pdv_lembrete_caixa', hoje) } catch { /* sem storage */ } setVisto(true) }
  if (!telaCaixa || visto || !data || data.available === false || data.caixa || !aberto) return null
  const h = new Date().getHours()
  const saudacao = h < 12 ? 'Bom dia!' : h < 18 ? 'Boa tarde!' : 'Boa noite!'
  return <CaixaModal caixa={null} titulo={`${saudacao} Abrir o caixa de hoje?`} textoPular="Agora não"
    onClose={() => { marcar(); setAberto(false) }}/>
}

// Passageiros da OS (além do cliente principal): nome e CPF de cada um.
export const mascaraCpf = (v) => { const d = String(v || '').replace(/\D/g, '').slice(0, 11); return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4') }
export function cpfOk(d) {
  d = String(d || '').replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}
export const passageirosInvalidos = (lista) => lista.some(p => !p.nome.trim() || (p.cpf.replace(/\D/g, '').length > 0 && !cpfOk(p.cpf)))
export const passageirosParaEnvio = (lista) => lista.filter(p => p.nome.trim()).map(p => ({ nome: p.nome.trim(), cpf: p.cpf.replace(/\D/g, '') || undefined }))
export function Passageiros({ lista, onChange, pessoas = 0 }) {
  const faltam = Math.max(0, pessoas - 1 - lista.length)
  const muda = (k, campo, v) => onChange(lista.map((p, i) => i === k ? { ...p, [campo]: v } : p))
  return <div className="space-y-2">
    <div className="flex items-baseline justify-between"><p className="text-sm font-semibold text-gray-700">Demais passageiros</p>
      {pessoas > 1 && <span className="text-xs text-gray-500">{pessoas} pessoas no total{faltam ? ` · faltam ${faltam}` : ''}</span>}</div>
    {lista.map((p, k) => { const ruim = p.cpf.replace(/\D/g, '').length === 11 && !cpfOk(p.cpf)
      return <div key={k} className="flex items-start gap-2">
        <span className="mt-2.5 w-5 shrink-0 text-right text-xs font-bold text-gray-400">{k + 2}.</span>
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
          <input value={p.nome} onChange={e => muda(k, 'nome', e.target.value)} maxLength={120} placeholder="Nome" aria-label={`Nome do passageiro ${k + 2}`} className={campo + ' mt-0'}/>
          <input value={p.cpf} onChange={e => muda(k, 'cpf', mascaraCpf(e.target.value))} inputMode="numeric" placeholder="CPF" aria-label={`CPF do passageiro ${k + 2}`} className={campo + ' mt-0' + (ruim ? ' border-red-400' : '')}/>
        </div>
        <button type="button" onClick={() => onChange(lista.filter((_, i) => i !== k))} aria-label={`Remover passageiro ${k + 2}`} className="mt-2 grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-400 hover:text-red-600"><X size={16}/></button>
      </div> })}
    {lista.some(p => p.cpf.replace(/\D/g, '').length === 11 && !cpfOk(p.cpf)) && <p className="text-xs font-semibold text-red-600">Há CPF de passageiro inválido.</p>}
    <button type="button" onClick={() => onChange([...lista, { nome: '', cpf: '' }])} className="text-sm font-semibold text-brand">+ Adicionar passageiro</button>
  </div>
}
