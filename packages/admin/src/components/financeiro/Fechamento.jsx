import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import UserIdentity from '../UserIdentity'
import { FORMAS, NOME_DO_PLANO, dataBR, mesAtual, mudarMes, nomeDoMes } from '../../lib/financeiro'

const fmt = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dia = (iso) => String(iso || '').slice(0, 10).split('-').reverse().slice(0, 2).join('/')
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

export function SeletorMes({ mes, onChange }) {
  const seta = 'grid h-10 w-10 place-items-center rounded-lg text-gray-300 hover:bg-gray-700 disabled:opacity-30'
  return <div className="flex items-center gap-1 rounded-xl bg-gray-800 p-1" role="group" aria-label="Mês do fechamento">
    <button type="button" className={seta} aria-label="Mês anterior" onClick={() => onChange(mudarMes(mes, -1))}><ChevronLeft size={18}/></button>
    <span className="min-w-[156px] flex-1 text-center text-sm font-semibold text-gray-100" aria-live="polite">{nomeDoMes(mes)}</span>
    <button type="button" className={seta} aria-label="Próximo mês" disabled={mes >= mesAtual()} onClick={() => onChange(mudarMes(mes, 1))}><ChevronRight size={18}/></button>
  </div>
}

export const BotaoPlanilha = ({ onClick, disabled }) => <button type="button" onClick={onClick} disabled={disabled}
  className="flex h-11 items-center justify-center gap-2 rounded-xl border border-gray-700 bg-gray-800 px-4 text-sm font-semibold text-gray-100 disabled:opacity-40"><Download size={16}/>Planilha do período</button>

const Linha = ({ rotulo, detalhe, valor, cor = 'text-gray-100' }) => <div className="flex items-baseline justify-between gap-3 border-b border-gray-700/50 py-2.5 last:border-0">
  <dt className="min-w-0 text-sm text-gray-400">{rotulo}{detalhe && <span className="block text-xs text-gray-500">{detalhe}</span>}</dt>
  <dd className={'shrink-0 text-sm font-semibold tabular-nums ' + cor}>{fmt(valor)}</dd></div>

// Mensalidades: o que entrou no período e, no mês atual, o que falta entrar.
export function CardMensalidades({ dados, hoje, doMes }) {
  const [aberto, setAberto] = useState(false)
  const n = dados.pagamentos.length
  const previsto = hoje ? dados.recebido + hoje.a_receber + hoje.atrasado : 0
  const falta = hoje ? hoje.a_receber + hoje.atrasado : 0 // retrato de hoje, vale em qualquer período
  const pct = previsto > 0 ? Math.round(dados.recebido / previsto * 100) : 0
  const planos = hoje ? [['Essencial', hoje.planos.essencial], ['Completo', hoje.planos.completo], ['sem plano', hoje.planos.sem_plano]].filter(([, q]) => q > 0) : []
  return <Card>
    <CardHeader><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-gray-300">Mensalidades das agências</h2>
      <Link to="/lojas" className="shrink-0 text-xs font-semibold text-brand">Abrir mensalidades</Link></div></CardHeader>
    <CardBody>
      <p className="text-xs text-gray-500">Recebido</p>
      <p className="text-2xl font-bold text-gray-100 tabular-nums">{fmt(dados.recebido)}</p>
      {doMes && hoje && previsto > 0 && <><div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-900" role="img" aria-label={`${pct}% do previsto já recebido`}><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }}/></div>
        <p className="mt-1.5 text-xs text-gray-500">{pct}% dos {fmt(previsto)} previstos para o mês</p></>}
      {hoje && (falta > 0 || (doMes && previsto > 0)) && <dl className="mt-3">
          <Linha rotulo={`A receber até ${dia(hoje.fim_do_mes)}`} detalhe={hoje.a_receber_lista.length ? plural(hoje.a_receber_lista.length, 'agência', 'agências') : 'Nenhuma agência'} valor={hoje.a_receber}/>
          <Linha rotulo="Atrasado" detalhe={hoje.atrasadas.length ? hoje.atrasadas.slice(0, 3).map((a) => a.agencia).join(', ') + (hoje.atrasadas.length > 3 ? ` e mais ${hoje.atrasadas.length - 3}` : '') : 'Nenhuma agência'} valor={hoje.atrasado} cor={hoje.atrasado > 0 ? 'text-red-400' : 'text-gray-400'}/>
        </dl>}
      {hoje && (planos.length > 0 || hoje.em_teste + hoje.testes_vencidos + hoje.cortesia > 0) && <p className="mt-3 text-xs leading-relaxed text-gray-400">
        Hoje: {[...planos.map(([nome, q]) => `${q} ${nome}`), hoje.em_teste > 0 && `${hoje.em_teste} em teste grátis`, hoje.testes_vencidos > 0 && plural(hoje.testes_vencidos, 'teste terminou sem pagar', 'testes terminaram sem pagar'), hoje.cortesia > 0 && `${hoje.cortesia} em cortesia`].filter(Boolean).join(' · ')}.</p>}
      {hoje?.sem_preco > 0 && <p className="mt-2 text-xs text-amber-300">{plural(hoje.sem_preco, 'agência está', 'agências estão')} sem preço definido e não {hoje.sem_preco === 1 ? 'entra' : 'entram'} no previsto.</p>}
      {n === 0 ? <p className="mt-3 text-xs text-gray-500">Nenhum pagamento no período.</p> : <>
        <button type="button" onClick={() => setAberto(!aberto)} aria-expanded={aberto} className="mt-3 flex h-10 w-full items-center justify-between rounded-lg border border-gray-700 px-3 text-sm font-semibold text-gray-200">
          {plural(n, 'pagamento', 'pagamentos')}<ChevronDown size={16} className={'transition-transform ' + (aberto ? 'rotate-180' : '')}/></button>
        {aberto && <ul className="mt-1">{dados.pagamentos.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 border-b border-gray-700/50 py-2.5 last:border-0">
          <div className="min-w-0"><p className="truncate text-sm font-medium text-gray-200">{p.agencia}</p>
            <p className="text-xs text-gray-500">{[dataBR(p.data), NOME_DO_PLANO[p.pacote], p.automatico ? 'Pix automático' : FORMAS[p.forma] || p.forma].filter(Boolean).join(' · ')}</p></div>
          <p className="shrink-0 text-right text-sm font-semibold text-gray-100 tabular-nums">{fmt(p.valor)}{p.taxa > 0 && <span className="block text-xs font-normal text-gray-500">taxa {fmt(p.taxa)}</span>}</p></li>)}</ul>}
      </>}
    </CardBody></Card>
}

// Por onde passou o dinheiro das reservas, e quanto dele é das agências.
export function CardDasAgencias({ resumo }) {
  const r = resumo.repasse_agencias, c = resumo.canceladas
  return <Card>
    <CardHeader><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-gray-300">Dinheiro das reservas</h2>
      <Link to="/repasses" className="shrink-0 text-xs font-semibold text-brand">Abrir repasses</Link></div></CardHeader>
    <CardBody>
      {r && <><p className="text-xs text-gray-500">Falta repassar às agências</p>
        <p className={'text-2xl font-bold tabular-nums ' + (r.falta > 0 ? 'text-amber-300' : 'text-gray-100')}>{fmt(r.falta)}</p></>}
      <dl className="mt-3">
        <Linha rotulo="Sinais recebidos na sua conta" valor={resumo.sinais_recebidos}/>
        {r && <><Linha rotulo="Parte das agências" detalhe="Entrou na sua conta, mas não é ganho" valor={r.total}/><Linha rotulo="Já repassado" valor={r.repassado}/></>}
        <Linha rotulo="Pago direto à agência no embarque" detalhe="Não passa pela sua conta" valor={resumo.saldo_embarque}/>
        {c?.qtd > 0 && <Linha rotulo="Sinal de reservas canceladas" detalhe={`${plural(c.qtd, 'reserva', 'reservas')} · fora do ganho · devolvido ${fmt(c.devolvido)}`} valor={c.recebido}/>}
      </dl>
    </CardBody></Card>
}

export function CardPorAgencia({ dados }) {
  const { linhas, estacionamento, outros, total } = dados
  const extras = [estacionamento !== 0 && ['Estacionamento', estacionamento], outros !== 0 && ['Outros lançamentos', outros]].filter(Boolean)
  const num = 'py-2.5 px-3 text-right tabular-nums'
  return <Card>
    <CardHeader><h2 className="text-sm font-semibold text-gray-300">Resultado por agência</h2>
      <p className="mt-0.5 text-[12px] text-gray-500">Quanto cada uma vendeu e quanto rendeu ao Turiva, somando comissão e mensalidade.</p></CardHeader>
    <CardBody>
      {!linhas.length && !extras.length ? <p className="py-6 text-center text-sm text-gray-500">Nenhuma venda ou mensalidade no período.</p> : <>
        <ul className="space-y-2 md:hidden">{linhas.map((l) => <li key={l.id} className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
          <div className="flex items-center justify-between gap-3"><UserIdentity name={l.nome} userType={l.tipo} photo={l.photo} size={28} nameClass="text-gray-200"/>
            <p className="shrink-0 text-right"><span className="block text-[11px] text-gray-500">Rendeu</span><span className="text-sm font-bold text-green-400 tabular-nums">{fmt(l.rendeu)}</span></p></div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">{[['Site oficial', l.site], ['Loja da agência', l.loja], ['Comissão', l.comissao], ['Mensalidade', l.mensalidade]].map(([nome, v]) =>
            <div key={nome}><dt className="text-[11px] text-gray-500">{nome}</dt><dd className={'tabular-nums ' + (v ? 'text-gray-200' : 'text-gray-600')}>{fmt(v)}</dd></div>)}</dl></li>)}
          {extras.map(([nome, v]) => <li key={nome} className="flex justify-between rounded-xl border border-gray-800 bg-gray-900/40 p-3 text-sm"><span className="text-gray-400">{nome}</span><span className="font-semibold text-green-400 tabular-nums">{fmt(v)}</span></li>)}
          <li className="flex justify-between rounded-xl border-2 border-gray-700 bg-gray-900/60 p-3 text-sm font-bold"><span className="text-gray-300">Total</span><span className="text-green-400 tabular-nums">{fmt(total.rendeu)}</span></li></ul>
        <div className="-mx-1 hidden overflow-x-auto md:block"><table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-gray-700/50 text-[11px] uppercase tracking-wide text-gray-500">
            <th className="py-2 pr-3 text-left font-medium">Agência</th>{['Site oficial', 'Loja da agência', 'Comissão', 'Mensalidade', 'Rendeu'].map((t) => <th key={t} className="px-3 py-2 text-right font-medium">{t}</th>)}</tr></thead>
          <tbody>{linhas.map((l) => <tr key={l.id} className="border-b border-gray-800 last:border-0">
            <td className="py-2.5 pr-3"><UserIdentity name={l.nome} userType={l.tipo} photo={l.photo} size={26} nameClass="text-gray-200"/></td>
            {[l.site, l.loja, l.comissao, l.mensalidade].map((v, i) => <td key={i} className={num + (v ? ' text-gray-300' : ' text-gray-600')}>{fmt(v)}</td>)}
            <td className={num + ' font-semibold text-green-400'}>{fmt(l.rendeu)}</td></tr>)}
            {extras.map(([nome, v]) => <tr key={nome} className="border-b border-gray-800 last:border-0"><td className="py-2.5 pr-3 text-gray-400" colSpan={5}>{nome}</td><td className={num + ' font-semibold text-green-400'}>{fmt(v)}</td></tr>)}</tbody>
          <tfoot><tr className="border-t-2 border-gray-700 font-bold"><td className="py-2.5 pr-3 text-gray-400">Total</td>{[total.site, total.loja, total.comissao, total.mensalidade].map((v, i) => <td key={i} className={num + ' text-gray-200'}>{fmt(v)}</td>)}<td className={num + ' text-green-400'}>{fmt(total.rendeu)}</td></tr></tfoot></table></div></>}
      <p className="mt-3 text-[11px] text-gray-500">"Rendeu" já desconta as taxas de pagamento e os afiliados. As vendas do balcão da agência não aparecem aqui: são só dela.</p>
    </CardBody></Card>
}
