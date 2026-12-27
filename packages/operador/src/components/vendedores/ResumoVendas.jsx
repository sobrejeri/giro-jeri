import { useState } from 'react'
import { Ban, ChevronDown, CheckCircle2, Clock, Wallet } from 'lucide-react'
import { brl, ROTULO_FORMA } from '../pdv/comum'
import { dataCurta, vendas as nVendas, textoPeriodo } from '../../lib/vendedores'
import { Barra, Cartao, Dado, Linha } from './pecas'

// O desempenho de um vendedor no período. A agência vê na ficha dele; o vendedor
// vê o próprio no Financeiro. Mesmos números nos dois lados.
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const doMes = (hoje) => MESES[Number(hoje.slice(5, 7)) - 1]
export function CartaoVendas({ r, periodo, hoje, meta, vendidoNoMes, children }) {
  return <section className="rounded-3xl bg-[#121214] p-5 text-white">
    <div className="flex items-start justify-between gap-3"><p className="text-[13px] text-white/60">Vendido · {textoPeriodo(periodo, hoje)}</p>{children}</div>
    <p className="mt-1 text-[30px] font-bold leading-tight tabular-nums">{brl(r.vendido)}</p>
    {meta > 0 && <div className="mt-3"><Barra parte={(vendidoNoMes / meta) * 100} fundo="bg-white/15" rotulo="Meta do mês"/>
      <p className="mt-1.5 text-[13px] text-white/60">{Math.floor((vendidoNoMes / meta) * 100)}% da meta de {doMes(hoje)}: {brl(vendidoNoMes)} de {brl(meta)}</p></div>}
    <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/10 pt-4"><Dado rot="Vendas" val={r.vendas}/><Dado rot="Valor médio" val={brl(r.media)}/><Dado rot="Comissão" val={brl(r.comissao)}/></div>
  </section>
}

export function CaixaDeHoje({ caixa, vazio }) {
  if (!caixa) return <Cartao titulo="Caixa de hoje" lado={<span className="rounded-full bg-gray-100 px-2 py-1 text-[11px] font-bold text-gray-600">Fechado</span>}><p className="py-1 text-sm text-gray-500">{vazio}</p></Cartao>
  const r = caixa.resumo || {}
  return <Cartao titulo={<span className="inline-flex items-center gap-2"><Wallet size={18} className="text-brand" aria-hidden="true"/>Caixa de hoje</span>} lado={<span className="rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700">Aberto</span>}>
    <Linha rot="Aberto às" val={new Date(caixa.opened_at).toLocaleTimeString('pt-BR', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit' })}/>
    <Linha rot="Troco inicial" val={brl(caixa.opening_amount)}/>
    <Linha rot="Recebido em dinheiro" val={brl(r.por_forma?.dinheiro)}/>
    {r.gastos > 0 && <Linha rot="Despesas" val={'− ' + brl(r.gastos)} cor="text-red-600"/>}
    <Linha rot="Deve ter na gaveta" val={brl(caixa.expected_amount)} forte/>
  </Cartao>
}

export function ComoPagaram({ r }) {
  const formas = ['pix', 'cartao', 'dinheiro', 'outro'].filter((k) => k !== 'outro' || r.por_forma.outro > 0)
  return <Cartao titulo="Como os clientes pagaram">
    {formas.map((k) => <Linha key={k} rot={ROTULO_FORMA[k]} val={brl(r.por_forma[k])}/>)}
    <Linha rot="Reservas do site" val={brl(r.por_forma.site)}/>
    <Linha rot={`A receber${r.pendentes ? ` (${nVendas(r.pendentes)})` : ''}`} val={brl(r.a_receber)} cor={r.a_receber > 0 ? 'text-amber-700' : 'text-gray-900'}/>
    {r.despesas > 0 && <Linha rot="Despesas" val={'− ' + brl(r.despesas)} cor="text-red-600"/>}
    {r.repasses > 0 && <Linha rot="Repasses a motoristas" val={'− ' + brl(r.repasses)}/>}
    {r.canceladas > 0 && <Linha rot="Vendas canceladas" val={r.canceladas}/>}
  </Cartao>
}

// Um dia por linha, com a barra na proporção do melhor dia.
export function VendasPorDia({ dias }) {
  const [tudo, setTudo] = useState(false)
  if (dias.length < 2) return null
  const maior = Math.max(...dias.map((d) => d.valor)), lista = [...dias].reverse(), mostra = tudo ? lista : lista.slice(0, 7)
  return <Cartao titulo="Vendas por dia">
    <ul className="space-y-3 py-1">{mostra.map((d) => <li key={d.dia} className="grid grid-cols-[3rem_1fr_auto] items-center gap-3 text-sm">
      <span className="tabular-nums text-gray-600">{dataCurta(d.dia)}</span><Barra parte={(d.valor / maior) * 100} rotulo={`${dataCurta(d.dia)}: ${brl(d.valor)}`}/>
      <span className="text-right"><strong className="font-semibold tabular-nums text-gray-900">{brl(d.valor)}</strong><span className="ml-2 inline-block w-16 text-[12px] text-gray-500">{nVendas(d.vendas)}</span></span></li>)}</ul>
    {lista.length > 7 && <button type="button" onClick={() => setTudo((v) => !v)} className="mt-2 h-10 w-full text-sm font-bold text-gray-700">{tudo ? 'Mostrar menos' : `Ver os ${lista.length} dias`}</button>}
  </Cartao>
}

const quando = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
const SITUACAO = { paid: [CheckCircle2, 'Pago', 'text-emerald-700'], pending: [Clock, 'A receber', 'text-amber-700'], cancelled: [Ban, 'Cancelado', 'text-gray-500'] }
export function ListaVendas({ vendas, total, onAbrir }) {
  const [tudo, setTudo] = useState(false), mostra = tudo ? vendas : vendas.slice(0, 8)
  return <Cartao titulo={`Vendas${total ? ` (${total})` : ''}`}>
    {!vendas.length && <p className="py-1 text-sm text-gray-500">Nenhuma venda neste período.</p>}
    <ul className="divide-y divide-gray-100">{mostra.map((v) => { const [Ic, rot, cor] = SITUACAO[v.status] || SITUACAO.pending, balcao = v.origem === 'balcao', fora = v.status === 'cancelled'
      const conteudo = <>
        <span className="min-w-0 flex-1"><span className={'line-clamp-2 text-sm font-semibold ' + (fora ? 'text-gray-400 line-through' : 'text-gray-900')}>{v.servico || 'Venda'}</span>
          <span className="mt-0.5 block text-[12px] text-gray-500">{[quando(v.em), balcao ? ROTULO_FORMA[v.forma] : 'Reserva do site', v.cliente, v.codigo].filter(Boolean).join(' · ')}</span>
          <span className={'mt-1 inline-flex items-center gap-1 text-[12px] font-semibold ' + cor}><Ic size={13} aria-hidden="true"/>{rot}</span></span>
        <span className="shrink-0 text-right"><span className={'block text-sm font-bold tabular-nums ' + (fora ? 'text-gray-400 line-through' : 'text-gray-900')}>{brl(v.valor)}</span>
          {!fora && v.comissao > 0 && <span className="mt-0.5 block text-[12px] text-gray-500">Comissão {brl(v.comissao)}{v.situacao === 'prevista' ? ' prevista' : ''}</span>}</span></>
      return <li key={v.id}>{balcao && onAbrir ? <button type="button" onClick={() => onAbrir(v.id)} className="flex w-full items-start gap-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">{conteudo}</button> : <div className="flex items-start gap-3 py-3">{conteudo}</div>}</li> })}</ul>
    {vendas.length > 8 && <button type="button" onClick={() => setTudo((v) => !v)} className="mt-1 flex h-11 w-full items-center justify-center gap-1 text-sm font-bold text-gray-700">{tudo ? 'Mostrar menos' : `Ver as ${vendas.length} vendas`}<ChevronDown size={16} className={tudo ? 'rotate-180' : ''} aria-hidden="true"/></button>}
    {total > vendas.length && tudo && <p className="pb-1 text-center text-[12px] text-gray-500">Mostrando as {vendas.length} mais recentes. Escolha um período menor para ver as outras.</p>}
  </Cartao>
}
