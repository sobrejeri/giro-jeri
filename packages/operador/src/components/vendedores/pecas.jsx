import { useState } from 'react'
import { ACESSO, corDe, iniciais } from '../../lib/vendedores'

// Peças das telas de vendedores (equipe, ficha e financeiro do vendedor).
export function Avatar({ pessoa, tam = 'h-11 w-11 text-sm' }) {
  const [falhou, setFalhou] = useState(false)
  return <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full font-bold text-white ${tam} ${corDe(pessoa?.id)}`} aria-hidden="true">
    {iniciais(pessoa?.nome)}
    {pessoa?.foto && !falhou && <img src={pessoa.foto} alt="" onError={() => setFalhou(true)} className="absolute inset-0 h-full w-full object-cover"/>}
  </span>
}
export const Selo = ({ acesso, className = '' }) => <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-bold ${ACESSO[acesso]?.cor || ''} ${className}`}>{ACESSO[acesso]?.rotulo}</span>
export const Cartao = ({ titulo, lado, children, className = '' }) => <section className={'rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-100 ' + className}>
  {titulo && <div className="mb-1 flex min-h-8 items-center justify-between gap-3"><h2 className="text-[15px] font-bold text-gray-900">{titulo}</h2>{lado}</div>}
  {children}
</section>
export const Linha = ({ rot, val, cor = 'text-gray-900', forte }) => <div className="flex items-baseline justify-between gap-3 border-b border-gray-100 py-2.5 text-sm last:border-0"><span className="min-w-0 text-gray-600">{rot}</span><span className={`shrink-0 tabular-nums ${forte ? 'font-bold' : 'font-semibold'} ${cor}`}>{val}</span></div>
/** Número do cartão escuro. */
export const Dado = ({ rot, val }) => <div className="min-w-0"><p className="text-[12px] leading-tight text-white/60">{rot}</p><p className="mt-0.5 text-[16px] font-bold tabular-nums leading-tight">{val}</p></div>
export function Barra({ parte, cor = 'bg-brand', fundo = 'bg-gray-100', rotulo }) {
  const p = Math.max(0, Math.min(100, parte || 0))
  return <div className={`h-1.5 overflow-hidden rounded-full ${fundo}`} role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={rotulo}><div className={`h-full rounded-full ${cor}`} style={{ width: `${p}%` }}/></div>
}
