import { Link } from 'react-router-dom'
import { Lock, Smartphone, Banknote, ArrowDownToLine } from 'lucide-react'
import { contaDoSinal } from '../../lib/sinalLoja'

// Quanto o cliente paga pelo Pix para confirmar a reserva feita na loja. Só no
// plano Completo; nos demais fica o sinal de 15%, igual ao do site da Turiva.
const OPCOES = [[15, '85% no embarque'], [30, '70% no embarque'], [50, '50% no embarque'], [100, 'Nada no embarque']]
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const EXEMPLO = 200

export default function SinalDaLoja({ sinal, pct, onEscolher }) {
  const atual = sinal.completo ? pct : 15
  const c = contaDoSinal(EXEMPLO, atual, sinal.taxa_pix)
  const conta = [
    [Smartphone, 'O cliente paga no Pix', c.sinal, 'para confirmar a reserva'],
    ...(c.saldo > 0 ? [[Banknote, 'O cliente paga a você', c.saldo, 'no embarque']] : []),
    ...(sinal.completo ? [[ArrowDownToLine, 'A Turiva repassa a você', c.repasse, `depois do serviço concluído, já sem ${brl(c.taxa)} de taxa do Mercado Pago`]] : []),
  ]
  return <>
    <section className="rounded-2xl border border-gray-200 bg-white p-4" aria-labelledby="titulo-sinal">
      <h2 id="titulo-sinal" className="font-bold text-gray-900">Quanto o cliente paga para confirmar</h2>
      <p className="mt-0.5 text-[13px] leading-snug text-gray-500">Vale para os próximos pedidos feitos na sua loja. O que já foi pedido não muda, e no site da Turiva continua 15%.</p>
      <div role="radiogroup" aria-labelledby="titulo-sinal" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{OPCOES.map(([v, dica]) => {
        const on = v === atual, preso = !sinal.completo && v !== 15
        return <button key={v} type="button" role="radio" aria-checked={on} disabled={!sinal.completo} onClick={() => onEscolher(v)}
          className={'relative rounded-2xl p-3.5 text-left ' + (on ? 'bg-[#121214] text-white' : 'border border-gray-200 text-gray-900') + (preso ? ' opacity-60' : '')}>
          <span className="block text-[22px] font-extrabold leading-none tabular-nums">{v}%</span>
          <span className={'mt-1.5 block text-[12px] leading-tight ' + (on ? 'text-white/70' : 'text-gray-500')}>{dica}</span>
          {preso && <Lock size={14} className="absolute right-3 top-3 text-gray-400" aria-label="Só no plano Completo"/>}
        </button> })}</div>
      {!sinal.completo && <div className="mt-3 rounded-xl bg-gray-50 p-3 text-[13px] leading-snug text-gray-700">
        <p>Escolher outra porcentagem faz parte do <strong>plano Completo</strong>.</p>
        <Link to="/plano" className="mt-1 inline-flex min-h-[36px] items-center font-bold text-brand">Ver os planos</Link></div>}
    </section>

    <section className="rounded-3xl bg-[#121214] p-4 text-white" aria-label="Exemplo">
      <p className="text-[13px] text-white/60">Exemplo: reserva de {brl(EXEMPLO)}</p>
      <ul className="mt-2 divide-y divide-white/10">{conta.map(([Icone, rotulo, valor, quando]) => <li key={rotulo} className="flex items-center gap-3 py-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10"><Icone size={17} aria-hidden="true"/></span>
        <span className="min-w-0 flex-1 text-[14px] font-semibold leading-tight">{rotulo}<span className="block text-[12px] font-normal leading-snug text-white/60">{quando}</span></span>
        <strong className="shrink-0 text-[15px] tabular-nums">{brl(valor)}</strong></li>)}</ul>
      {sinal.completo && c.saldo === 0 && <p className="mt-1 rounded-xl bg-white/[0.07] p-3 text-[12px] leading-snug text-white/70">Com 100%, nada é cobrado no embarque: quem paga o motorista ou o guia é a sua agência.</p>}
    </section>
  </>
}
