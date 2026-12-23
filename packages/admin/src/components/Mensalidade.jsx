import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import Modal from './ui/Modal'

export const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/')
const dias = n => `${n} dia${n === 1 ? '' : 's'}`
const FORMAS = [['pix', 'Pix'], ['cartao', 'Cartão'], ['dinheiro', 'Dinheiro'], ['outro', 'Outro']]
const PERIODOS = [[30, '30 dias'], [90, '90 dias'], [180, '180 dias'], [365, '365 dias']]
const campo = 'mt-1 h-11 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-gray-100'
const paraValor = t => { const s = String(t || '').replace(/[^\d,.]/g, ''); return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s) || null }
const paraTexto = v => v == null || v === '' ? '' : Number(v).toFixed(2).replace('.', ',')

export function textoMensalidade(m) {
  if (!m?.controlada) return { texto: 'Sem cobrança', cor: 'text-gray-500' }
  if (m.dias === null) return { texto: 'Cortesia, sem vencimento', cor: 'text-gray-300' }
  const teste = m.plano === 'teste' ? 'Teste: ' : ''
  if (m.dias < 0) return { texto: `${teste}bloqueada, venceu há ${dias(-m.dias)}`.replace(/^b/, 'B'), cor: 'text-red-400' }
  if (m.dias === 0) return { texto: teste ? 'Teste: vence hoje' : 'Vence hoje', cor: 'text-red-400' }
  return { texto: `${teste}${teste ? 'faltam' : 'Faltam'} ${dias(m.dias)} (${dataBR(m.vence_em)})`.replace(/(f|F)altam 1 /, '$1alta 1 '), cor: m.dias <= 7 ? 'text-amber-300' : 'text-emerald-400' }
}

const Escolha = ({ rotulo, itens, valor, onChange }) => <fieldset><legend className="text-sm text-gray-400">{rotulo}</legend>
  <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">{itens.map(([k, r]) => <button key={k} type="button" aria-pressed={valor === k} onClick={() => onChange(k)}
    className={'h-10 rounded-lg text-sm font-semibold ' + (valor === k ? 'bg-gray-100 text-gray-900' : 'bg-gray-900 text-gray-300')}>{r}</button>)}</div></fieldset>
const Erro = ({ m }) => m.isError ? <p role="alert" className="text-sm font-semibold text-red-400">{m.error.message}</p> : null
const Principal = p => <button type="submit" {...p} className="h-12 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50"/>

function useAcao(fn, aoTerminar) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['mensalidades'] }), qc.invalidateQueries({ queryKey: ['agency-stores'] })]); qc.invalidateQueries({ queryKey: ['mensalidade-pagamentos'] }); aoTerminar?.() } })
}

export function GerirMensalidade({ agencia, m, padrao, onClose }) {
  const [aba, setAba] = useState(m?.controlada ? 'pagar' : 'plano')
  return <Modal open onClose={onClose} title={agencia.name}>
    <p className={'-mt-2 text-sm font-semibold ' + textoMensalidade(m).cor}>{textoMensalidade(m).texto}</p>
    {m?.controlada && <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-gray-900 p-1" role="group" aria-label="O que fazer">{[['pagar', 'Pagamento'], ['prazo', 'Mais prazo'], ['plano', 'Plano']].map(([k, r]) =>
      <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)} className={'h-10 rounded-lg text-sm font-semibold ' + (aba === k ? 'bg-gray-700 text-white' : 'text-gray-400')}>{r}</button>)}</div>}
    <div className="mt-4">{aba === 'pagar' ? <Pagar agencia={agencia} m={m} padrao={padrao} onClose={onClose}/> : aba === 'prazo' ? <Prazo agencia={agencia} m={m} onClose={onClose}/> : <Plano agencia={agencia} m={m} padrao={padrao} onClose={onClose}/>}</div>
  </Modal>
}

function Pagar({ agencia, m, padrao, onClose }) {
  const [valor, setValor] = useState(paraTexto(m.valor ?? padrao))
  const [periodo, setPeriodo] = useState(30)
  const [forma, setForma] = useState('pix')
  const [obs, setObs] = useState('')
  const [chave] = useState(() => crypto.randomUUID())
  const acao = useAcao(() => api.pagarMensalidade(agencia.id, { valor: paraValor(valor), dias: periodo, forma, chave, ...(obs.trim() ? { observacao: obs.trim() } : {}) }), onClose)
  const historico = useQuery({ queryKey: ['mensalidade-pagamentos', agencia.id], queryFn: () => api.pagamentosMensalidade(agencia.id) })
  const ultimo = historico.data?.find(p => !p.cancelado_em)?.id
  const [certeza, setCerteza] = useState(false)
  const desfazer = useAcao(pagamento => api.desfazerMensalidade(agencia.id, pagamento), onClose)
  const base = Math.max(m.dias ?? 0, 0) + periodo
  const novo = new Date(Date.now() - 3 * 3600e3 + base * 864e5).toISOString()
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <label className="block text-sm text-gray-400">Valor recebido (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={campo}/></label>
    <Escolha rotulo="Período pago" itens={PERIODOS} valor={periodo} onChange={setPeriodo}/>
    <Escolha rotulo="Forma" itens={FORMAS} valor={forma} onChange={setForma}/>
    <label className="block text-sm text-gray-400">Observação (opcional)<input value={obs} maxLength={300} onChange={e => setObs(e.target.value)} className={campo}/></label>
    <p className="text-sm text-gray-300">Novo vencimento: <strong className="text-white">{dataBR(novo)}</strong></p>
    <Erro m={acao}/><Principal disabled={acao.isPending || !paraValor(valor)}>{acao.isPending ? 'Registrando…' : m.bloqueada ? 'Registrar e liberar acesso' : 'Registrar pagamento'}</Principal>
    {historico.data?.length > 0 && <div><h3 className="text-sm font-bold text-gray-200">Pagamentos anteriores</h3><ul className="mt-1 divide-y divide-gray-700 text-sm text-gray-400">{historico.data.map(p =>
      <li key={p.id} className="py-2"><div className="flex justify-between gap-3"><span className={p.cancelado_em ? 'line-through' : ''}>{new Date(p.created_at).toLocaleDateString('pt-BR')} · {FORMAS.find(f => f[0] === p.forma)?.[1]} · {dias(p.dias)}{p.observacao ? ` · ${p.observacao}` : ''}</span><strong className={'shrink-0 text-gray-200 ' + (p.cancelado_em ? 'line-through' : '')}>{brl(p.valor)}</strong></div>
        {p.cancelado_em ? <span className="text-xs">Desfeito</span> : p.id === ultimo && <button type="button" disabled={desfazer.isPending} onClick={() => certeza ? desfazer.mutate(p.id) : setCerteza(true)} className="mt-1 h-8 text-xs font-bold text-amber-300">{certeza ? 'Confirmar: desfazer e voltar o vencimento' : 'Registrei errado, desfazer'}</button>}</li>)}</ul><Erro m={desfazer}/></div>}
  </form>
}

function Prazo({ agencia, m, onClose }) {
  const [n, setN] = useState(3)
  const acao = useAcao(() => api.prazoMensalidade(agencia.id, n), onClose)
  if (m.dias === null) return <p className="text-sm text-gray-400">Esta agência é cortesia e não tem vencimento.</p>
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <p className="text-sm text-gray-400">Libera o acesso por mais alguns dias sem registrar pagamento.</p>
    <Escolha rotulo="Quantos dias" itens={[[1, '1 dia'], [3, '3 dias'], [5, '5 dias'], [7, '7 dias']]} valor={n} onChange={setN}/>
    <Erro m={acao}/><Principal disabled={acao.isPending}>{acao.isPending ? 'Salvando…' : `Dar mais ${dias(n)}`}</Principal></form>
}

function Plano({ agencia, m, padrao, onClose }) {
  const [plano, setPlano] = useState(m?.plano || 'teste')
  const [n, setN] = useState(m?.plano === 'mensal' ? '30' : '15')
  const [valor, setValor] = useState(paraTexto(m?.valor ?? padrao))
  const [certeza, setCerteza] = useState(false)
  const qtd = Number(n), valido = plano === 'cortesia' || (Number.isInteger(qtd) && qtd >= 1 && qtd <= 366)
  const acao = useAcao(() => api.definirMensalidade(agencia.id, { plano, valor: paraValor(valor), ...(plano === 'cortesia' ? {} : { dias: qtd }) }), onClose)
  const encerrar = useAcao(() => api.encerrarMensalidade(agencia.id), onClose)
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <Escolha rotulo="Plano" itens={[['teste', 'Teste grátis'], ['mensal', 'Mensal'], ['cortesia', 'Cortesia']]} valor={plano} onChange={p => { setPlano(p); setN(p === 'mensal' ? '30' : '15') }}/>
    {plano === 'cortesia' ? <p className="text-sm text-gray-400">Acesso liberado sem vencimento e sem contador.</p>
      : <label className="block text-sm text-gray-400">Vence em quantos dias, a partir de hoje<input inputMode="numeric" value={n} onChange={e => setN(e.target.value.replace(/\D/g, '').slice(0, 3))} className={campo}/></label>}
    {plano !== 'cortesia' && <label className="block text-sm text-gray-400">Valor da mensalidade (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={campo}/></label>}
    {m?.controlada && plano !== 'cortesia' && <p className="text-sm text-amber-300">Isto troca o vencimento atual. Para registrar dinheiro recebido, use Pagamento.</p>}
    {!m?.controlada && <p className="text-sm text-gray-400">A loja personalizada é ligada junto.</p>}
    <Erro m={acao}/><Erro m={encerrar}/><Principal disabled={acao.isPending || !valido}>{acao.isPending ? 'Salvando…' : m?.controlada ? 'Salvar plano' : 'Iniciar mensalidade'}</Principal>
    {m?.controlada && <button type="button" disabled={encerrar.isPending} onClick={() => certeza ? encerrar.mutate() : setCerteza(true)} className="h-10 w-full text-sm font-semibold text-gray-400">{certeza ? 'Confirmar: parar de cobrar e voltar para a loja básica' : 'Parar de cobrar'}</button>}
  </form>
}

export function AjustesMensalidade({ atual, pixDisponivel, onClose }) {
  const [chave, setChave] = useState(atual.pix_chave || '')
  const [nome, setNome] = useState(atual.pix_nome || '')
  const [valor, setValor] = useState(paraTexto(atual.valor_padrao))
  const [auto, setAuto] = useState(atual.pix_automatico === 'true')
  const acao = useAcao(() => api.salvarAjustesMensalidade({ pix_automatico: auto, pix_chave: chave.trim(), pix_nome: nome.trim(), valor_padrao: paraValor(valor) }), onClose)
  return <Modal open onClose={onClose} title="Pix e valor da mensalidade"><form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <label className="block text-sm text-gray-400">Chave Pix que recebe<input value={chave} maxLength={140} onChange={e => setChave(e.target.value)} className={campo}/></label>
    <label className="block text-sm text-gray-400">Nome que aparece no Pix<input value={nome} maxLength={80} onChange={e => setNome(e.target.value)} className={campo}/></label>
    <label className="block text-sm text-gray-400">Valor padrão (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={campo}/></label>
    <button type="button" role="switch" aria-checked={auto} disabled={!pixDisponivel && !auto} onClick={() => setAuto(a => !a)} className="flex w-full items-center gap-3 rounded-lg border border-gray-700 p-3 text-left disabled:opacity-60">
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-gray-100">Pix automático</span><span className="block text-sm text-gray-400">{pixDisponivel ? 'A agência gera o código no painel e o acesso libera sozinho. O valor cai na conta Mercado Pago da Turiva.' : 'O Mercado Pago não está configurado no servidor.'}</span></span>
      <span className={'relative h-6 w-11 shrink-0 rounded-full transition-colors ' + (auto ? 'bg-emerald-600' : 'bg-gray-700')}><span className={'absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ' + (auto ? 'translate-x-[22px]' : 'translate-x-0.5')}/></span></button>
    <p className="text-sm text-gray-500">A agência vê estes dados ao pagar. O valor pode ser diferente em cada agência.</p>
    <Erro m={acao}/><Principal disabled={acao.isPending}>{acao.isPending ? 'Salvando…' : 'Salvar'}</Principal></form></Modal>
}
