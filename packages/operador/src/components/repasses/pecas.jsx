import { ChevronDown } from 'lucide-react'
import { brl } from '../pdv/comum'
import { dataCurta, primeiroNome } from '../../lib/vendedores'
import { FORMA, SITUACAO } from '../../lib/repasses'
import { Cartao } from '../vendedores/pecas'

// Peças dos repasses: a cooperativa e a própria pessoa veem as mesmas linhas.
const detalhe = (s) => [dataCurta(s.data) + (s.hora ? ` às ${s.hora}` : ''), s.codigo, s.veiculo].filter(Boolean).join(' · ')
/** O que falta dizer para o valor fazer sentido (pedido com mais de um veículo). */
function dividido(s) {
  if (s.recebeu) return s.embarque > 0 ? `O cliente pagou o saldo a ${s.recebeu}. ${brl(s.embarque)} são deste serviço.` : null
  if (s.dos_colegas?.some((c) => c.valor > 0)) return `O saldo recebido do cliente inclui ${s.dos_colegas.map((c) => `${brl(c.valor)} de ${primeiroNome(c.nome)}`).join(' e ')}.`
  return null
}
export function Servico({ s, lado, className = 'py-3' }) {
  const nota = dividido(s)
  return <div className={'flex min-w-0 flex-1 items-start justify-between gap-3 ' + className}>
    <span className="min-w-0"><span className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{s.servico}</span><span className="mt-0.5 block text-[13px] leading-snug text-gray-500">{detalhe(s)}</span>
      {nota && <span className="mt-1 block text-[13px] leading-snug text-gray-600">{nota}</span>}</span>
    {lado}
  </div>
}
export const Situacao = ({ s }) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-bold ${SITUACAO[s.situacao]?.[1]}`}>{s.situacao === 'embarque' && s.recebeu ? `Saldo com ${primeiroNome(s.recebeu)}` : SITUACAO[s.situacao]?.[0]}</span>
/** Valor do serviço com a situação embaixo. `onMudar`: só a cooperativa, no que não está em "A acertar". */
export const Valor = ({ s, onMudar }) => <span className="shrink-0 text-right"><span className="block text-sm font-bold tabular-nums text-gray-900">{brl(s.bruto)}</span><span className="mt-1 block"><Situacao s={s}/></span>
  {onMudar && s.origem === 'site' && ['embarque', 'quitado'].includes(s.situacao) && <button type="button" onClick={() => onMudar(s)} className="-mr-2 mt-0.5 h-8 px-2 text-[13px] font-semibold text-gray-600 underline underline-offset-2">Mudar repasse</button>}</span>

/** Serviços do período. */
export function Feitos({ servicos, onMudar, vazio = 'Nenhum serviço concluído neste período.' }) {
  return <Cartao titulo="Serviços do período">
    {servicos.length ? <ul className="divide-y divide-gray-100">{servicos.map((s) => <li key={s.chave}><Servico s={s} lado={<Valor s={s} onMudar={onMudar}/>}/></li>)}</ul> : <p className="py-1 text-sm text-gray-500">{vazio}</p>}
  </Cartao>
}
export function Pagamentos({ lista, titulo, onDesfazer, ocupado }) {
  return <Cartao titulo={titulo}>
    {lista.length ? <ul className="divide-y divide-gray-100">{lista.map((p) => <li key={p.id}><details className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0"><span className="block text-sm font-bold tabular-nums text-gray-900">{brl(Math.abs(p.valor))}{p.valor < 0 && ' recebidos pela cooperativa'}</span><span className="block text-[13px] leading-snug text-gray-500">{[new Date(p.em).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }), FORMA[p.forma], p.nota].filter(Boolean).join(' · ')}</span></span>
        <ChevronDown size={18} className="shrink-0 text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true"/></summary>
      <ul className="mb-2 rounded-xl bg-gray-50 px-3">{p.itens.map((i) => <li key={i.chave} className="flex items-baseline justify-between gap-3 border-b border-gray-200/70 py-2 text-[13px] last:border-0"><span className="min-w-0"><span className="text-gray-900">{i.servico}</span><span className="block text-gray-500">{[dataCurta(i.data), i.codigo].filter(Boolean).join(' · ')}</span></span><span className="shrink-0 font-semibold tabular-nums text-gray-900">{brl(i.valor)}</span></li>)}</ul>
      {onDesfazer && (p.desfaz ? <button type="button" disabled={ocupado} onClick={() => onDesfazer(p)} className="mb-2 h-10 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-900 disabled:opacity-60">Desfazer pagamento</button> : <p className="mb-3 text-[13px] text-gray-500">Pago pelo Caixa. Fica no extrato do dia.</p>)}
    </details></li>)}</ul> : <p className="py-1 text-sm text-gray-500">Nenhum pagamento neste período.</p>}
  </Cartao>
}
/** Já marcados e ainda não feitos. */
export function Agendados({ servicos, operacoes }) {
  if (!servicos.length) return null
  const passou = servicos.filter((s) => s.atrasado).length
  return <details className="group rounded-2xl bg-white shadow-sm ring-1 ring-gray-100" open={passou > 0}>
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 text-[15px] font-bold text-gray-900 [&::-webkit-details-marker]:hidden">Ainda não concluídos ({servicos.length})<ChevronDown size={18} className="shrink-0 text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true"/></summary>
    <div className="px-4 pb-3">{passou > 0 && <p className="rounded-xl bg-amber-50 p-3 text-[13px] leading-snug text-amber-950">{passou === 1 ? '1 serviço já passou da data' : `${passou} serviços já passaram da data`} sem ser concluído em Operações. O repasse só entra na conta depois disso.{operacoes && <> {operacoes}</>}</p>}
      <ul className="divide-y divide-gray-100">{servicos.map((s) => <li key={s.chave}><Servico s={s} lado={<span className="shrink-0 text-right text-sm font-bold tabular-nums text-gray-900">{brl(s.bruto)}{s.atrasado && <span className="mt-1 block text-[11.5px] font-bold text-amber-700">Falta concluir</span>}</span>}/></li>)}</ul></div>
  </details>
}
