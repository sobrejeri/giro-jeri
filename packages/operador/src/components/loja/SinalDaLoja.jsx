import { Link } from 'react-router-dom'
import { Lock, Smartphone, Banknote, ArrowDownToLine } from 'lucide-react'
import { contaDoSinal, lerSinal, paraCampo, soNumero, textoPct } from '../../lib/sinalLoja'

// Quanto o cliente paga pelo Pix para confirmar a reserva feita na loja. A agência do
// plano Completo escreve a porcentagem que quiser; em branco, e nos outros planos, vale o
// padrão dela. Servidor antigo (sem `livre`): só as quatro opções de antes.
const OPCOES = [[15, '85% no embarque'], [30, '70% no embarque'], [50, '50% no embarque'], [100, 'Nada no embarque']]
const ATALHOS = [10, 15, 30, 50, 100]
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const EXEMPLO = 200

/** A porcentagem que vale agora, com o que está escrito no formulário. */
export const sinalAtual = (sinal, form) => (!sinal?.completo ? sinal?.padrao ?? 15 : sinal.livre ? lerSinal(form.sinal_loja).pct ?? sinal.padrao : form.sinal_pct)

export default function SinalDaLoja({ sinal, form, onMudar, soAluga }) {
  const livre = !!sinal.livre, atual = sinalAtual(sinal, form), padrao = sinal.padrao ?? 15, { erro } = lerSinal(form.sinal_loja)
  const c = contaDoSinal(EXEMPLO, atual, sinal.taxa_pix), seguindo = !String(form.sinal_loja ?? '').trim()
  const conta = [
    [Smartphone, 'O cliente paga no Pix', c.sinal, 'para confirmar a reserva'],
    ...(c.saldo > 0 ? [[Banknote, 'O cliente paga a você', c.saldo, 'no embarque']] : []),
    ...(sinal.completo ? [[ArrowDownToLine, 'A Turiva repassa a você', c.repasse, `depois do serviço concluído, já sem ${brl(c.taxa)} de taxa do Mercado Pago`]] : []),
  ]
  const atalho = (on, texto, valor) => <button key={texto} type="button" aria-pressed={on} onClick={() => onMudar('sinal_loja', valor)}
    className={'h-10 rounded-full border px-3.5 text-[13px] font-bold tabular-nums ' + (on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{texto}</button>
  return <>
    <section className="rounded-2xl border border-gray-200 bg-white p-4" aria-labelledby="titulo-sinal">
      <h2 id="titulo-sinal" className="font-bold text-gray-900">Quanto o cliente paga para confirmar</h2>
      <p className="mt-0.5 text-[13px] leading-snug text-gray-500">Vale para os próximos pedidos feitos na sua loja. O que já foi pedido não muda, e no site da Turiva {livre ? 'vale o sinal combinado com ela' : 'continua 15%'}.</p>
      {livre && sinal.completo && <>
        <label className="mt-3 flex items-center justify-between gap-3 text-[14px] font-semibold text-gray-800">Sinal da sua loja
          <span className="relative w-32 shrink-0"><input inputMode="decimal" maxLength={5} value={form.sinal_loja ?? ''} placeholder={paraCampo(padrao)} onChange={(e) => onMudar('sinal_loja', soNumero(e.target.value))} aria-invalid={!!erro}
            className={'h-14 w-full rounded-xl border bg-white pl-3 pr-9 text-right text-[22px] font-extrabold tabular-nums text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/40 ' + (erro ? 'border-red-400' : 'border-gray-200')}/><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-lg font-bold text-gray-500">%</span></span></label>
        {erro && <p role="alert" className="mt-1.5 text-[13px] font-semibold text-red-700">{erro}</p>}
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Atalhos">{atalho(seguindo, `Padrão (${textoPct(padrao)})`, '')}{ATALHOS.filter((v) => v !== padrao).map((v) => atalho(!seguindo && !erro && atual === v, `${v}%`, String(v)))}</div>
        {!soAluga && <p className="mt-3 text-[13px] leading-snug text-gray-500">Um serviço pode ter outro sinal: em <Link to="/servicos" className="font-bold text-brand">Serviços</Link>, toque em Definir preço. Nos que você criou, em <Link to="/precos" className="font-bold text-brand">Preços</Link>.</p>}</>}
      {livre && !sinal.completo && <p className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-gray-200 px-3.5 py-3 text-[14px] font-semibold text-gray-800">Sinal da sua loja<span className="inline-flex items-center gap-2 text-[22px] font-extrabold tabular-nums text-gray-900"><Lock size={15} className="text-gray-400" aria-label="Só muda no plano Completo"/>{textoPct(padrao)}</span></p>}
      {!livre && <div role="radiogroup" aria-labelledby="titulo-sinal" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{OPCOES.map(([v, dica]) => {
        const on = v === atual, preso = !sinal.completo && v !== 15
        return <button key={v} type="button" role="radio" aria-checked={on} disabled={!sinal.completo} onClick={() => onMudar('sinal_pct', v)}
          className={'relative rounded-2xl p-3.5 text-left ' + (on ? 'bg-[#121214] text-white' : 'border border-gray-200 text-gray-900') + (preso ? ' opacity-60' : '')}>
          <span className="block text-[22px] font-extrabold leading-none tabular-nums">{v}%</span>
          <span className={'mt-1.5 block text-[12px] leading-tight ' + (on ? 'text-white/70' : 'text-gray-500')}>{dica}</span>
          {preso && <Lock size={14} className="absolute right-3 top-3 text-gray-400" aria-label="Só no plano Completo"/>}
        </button> })}</div>}
      {!sinal.completo && <div className="mt-3 rounded-xl bg-gray-50 p-3 text-[13px] leading-snug text-gray-700">
        <p>Escolher outra porcentagem faz parte do <strong>plano Completo</strong>.</p>
        <Link to="/plano" className="mt-1 inline-flex min-h-[36px] items-center font-bold text-brand">Ver os planos</Link></div>}
    </section>

    <section className="rounded-3xl bg-[#121214] p-4 text-white" aria-label="Exemplo">
      <p className="text-[13px] text-white/60">Exemplo: reserva de {brl(EXEMPLO)} com sinal de {textoPct(atual)}</p>
      <ul className="mt-2 divide-y divide-white/10">{conta.map(([Icone, rotulo, valor, quando]) => <li key={rotulo} className="flex items-center gap-3 py-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10"><Icone size={17} aria-hidden="true"/></span>
        <span className="min-w-0 flex-1 text-[14px] font-semibold leading-tight">{rotulo}<span className="block text-[12px] font-normal leading-snug text-white/60">{quando}</span></span>
        <strong className="shrink-0 text-[15px] tabular-nums">{brl(valor)}</strong></li>)}</ul>
      {sinal.completo && c.saldo === 0 && <p className="mt-1 rounded-xl bg-white/[0.07] p-3 text-[12px] leading-snug text-white/70">Com 100%, nada é cobrado no embarque: quem paga o motorista ou o guia é a sua agência.</p>}
    </section>
  </>
}
