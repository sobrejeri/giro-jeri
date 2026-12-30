import { Check, Minus } from 'lucide-react'
import { comissaoPorCategoria, comparacao } from '../lib/mensalidade'

// Os planos lado a lado: preço por mês, por ano e o que cada um tem. Usado no
// cadastro (quem ainda não tem conta) e em Meu plano. `topo`: o que vai embaixo
// do nome de cada plano. Preço que não veio do servidor não aparece.
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number(v) % 1 ? 2 : 0 })
const CLARO = { linha: 'border-gray-100', rotulo: 'text-gray-700', forte: 'text-gray-900', fraco: 'text-gray-500', texto: 'text-gray-700', sim: 'text-emerald-600', nao: 'text-gray-300', zero: 'text-emerald-700' }
const ESCURO = { linha: 'border-white/10', rotulo: 'text-white/75', forte: 'text-white', fraco: 'text-white/60', texto: 'text-white/75', sim: 'text-emerald-400', nao: 'text-white/30', zero: 'text-emerald-400' }
const Marca = ({ v, t }) => (v === true ? <><Check size={18} className={'mx-auto ' + t.sim} aria-hidden="true"/><span className="sr-only">Tem</span></>
  : v === false ? <><Minus size={18} className={'mx-auto ' + t.nao} aria-hidden="true"/><span className="sr-only">Não tem</span></>
  : <span className={'text-[13px] font-bold ' + (v === 'Zero' ? t.zero : t.texto)}>{v}</span>)

export default function ComparaPlanos({ planos, desconto, comissao, sinal, sinalPadrao, topo, escuro = false }) {
  const t = escuro ? ESCURO : CLARO, colunas = [['essencial', 'Essencial', 1], ['completo', 'Completo', 2]]
  const de = (id) => planos.find((p) => p.id === id), temMes = planos.some((p) => p.valor), temAno = planos.some((p) => p.anual)
  const alto = escuro ? 'py-2 ' : 'py-2.5 '
  const linha = (rotulo, celula, forte) => <tr key={typeof rotulo === 'string' ? rotulo : 'ano'} className={'border-t ' + t.linha}><th scope="row" className={alto + 'pr-2 text-[13px] font-medium leading-snug ' + (forte ? t.forte + ' font-bold ' : t.rotulo + ' ') + (escuro ? '' : 'sm:text-[14px]')}>{rotulo}</th>
    {colunas.map((c) => <td key={c[0]} className={alto + 'px-0.5 text-center'}>{celula(c)}</td>)}</tr>
  const preco = (v, tam) => (v ? <strong className={'whitespace-nowrap tabular-nums ' + tam + ' ' + t.forte}>{brl(v)}</strong> : <span className={'text-[13px] ' + t.fraco}>Consulte</span>)
  const porCategoria = comissaoPorCategoria(comissao)
  return <><table className="w-full table-fixed border-collapse text-left">
    <colgroup><col/>{colunas.map(([id]) => <col key={id} className={escuro ? 'w-[28%]' : 'w-[29%] sm:w-36'}/>)}</colgroup>
    <thead><tr className="align-top"><td/>{colunas.map(([id, nome]) => <th key={id} scope="col" className="px-0.5 pb-3 text-center sm:px-2"><span className={'block text-[15px] font-extrabold ' + t.forte}>{nome}</span>{topo?.(id, nome)}</th>)}</tr></thead>
    <tbody>
      {temMes && linha('Por mês', ([id]) => preco(de(id)?.valor, 'text-[15px]'), true)}
      {temAno && linha(<>Por ano{desconto > 0 && <span className={'block text-[12px] font-bold ' + t.zero}>{desconto}% de desconto</span>}</>, ([id]) => { const p = de(id); return <>{preco(p?.anual, 'text-[13px] min-[380px]:text-[14px]')}{p?.anual && desconto > 0 && <span className={'block whitespace-nowrap text-[10px] leading-tight min-[380px]:text-[11px] ' + t.fraco}>{brl(Math.round(p.anual / 12 * 100) / 100)}/mês</span>}</> }, true)}
      {comparacao(comissao, sinal, sinalPadrao).map((c) => linha(c[0], ([, , i]) => <Marca v={c[i]} t={t}/>))}
    </tbody>
  </table>
  {porCategoria && <p className={'border-t pt-2.5 text-[13px] leading-relaxed ' + t.linha + ' ' + t.rotulo}>Comissão por tipo de serviço: <strong className={t.forte}>{porCategoria}</strong></p>}</>
}
