import { Check, MapPin } from 'lucide-react'
import { porEstado } from '../../lib/vendedores'

// Cidades em que o vendedor trabalha. `valor`: undefined = ainda não escolheu,
// null = todas as da agência, lista = só estas.
export function EscolhaCidades({ regioes, valor, onChange }) {
  const algumas = Array.isArray(valor), marcadas = new Set(algumas ? valor : [])
  const trocar = (ids, por) => { const s = new Set(marcadas); for (const id of ids) por ? s.add(id) : s.delete(id); onChange(regioes.filter((r) => s.has(r.id)).map((r) => r.id)) }
  const opcao = (id, on, titulo, texto, acao) => <label key={id} className={'flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ' + (on ? 'border-gray-900 bg-gray-50' : 'border-gray-200')}>
    <input type="radio" name="cidades" checked={on} onChange={acao} className="peer sr-only"/>
    <span aria-hidden="true" className={'grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 ' + (on ? 'border-gray-900' : 'border-gray-300')}>{on && <span className="h-2.5 w-2.5 rounded-full bg-gray-900"/>}</span>
    <span className="min-w-0"><span className="block text-sm font-semibold text-gray-900">{titulo}</span><span className="block text-[13px] text-gray-500">{texto}</span></span></label>
  return <fieldset className="space-y-2">
    <legend className="mb-1.5 text-[13px] font-semibold text-gray-600">Cidades que atende</legend>
    {opcao('todas', valor === null, 'Todas as cidades da agência', 'Inclui as que você adicionar depois', () => onChange(null))}
    {opcao('algumas', algumas, 'Só algumas cidades', 'Recebe e vende só o que é delas', () => { if (!algumas) onChange([]) })}
    {algumas && <div className="space-y-4 rounded-xl border border-gray-200 p-3">{porEstado(regioes).map(({ estado, cidades }) => {
      const ids = cidades.map((c) => c.id), n = ids.filter((id) => marcadas.has(id)).length, tudo = n === ids.length
      return <div key={estado}>
        <div className="flex min-h-9 items-center justify-between gap-3"><p className="text-sm font-bold text-gray-900">{estado}</p>
          {ids.length > 1 && <button type="button" onClick={() => trocar(ids, !tudo)} className="h-9 rounded-lg px-2 text-[13px] font-bold text-brand-600">{tudo ? 'Desmarcar todas' : 'Marcar todas'}</button>}</div>
        <div className="mt-1 flex flex-wrap gap-2">{cidades.map((c) => { const on = marcadas.has(c.id)
          return <button key={c.id} type="button" role="checkbox" aria-checked={on} onClick={() => trocar([c.id], !on)} className={'flex min-h-10 max-w-full items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-left text-sm font-semibold ' + (on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{on && <Check size={15} className="shrink-0" aria-hidden="true"/>}{c.nome}</button> })}</div>
      </div> })}</div>}
  </fieldset>
}

/** Linha curta com o alfinete, na lista e na escolha de quem atende. */
export const LinhaCidades = ({ texto, alerta, className = '' }) => <span className={`flex items-start gap-1 text-[13px] leading-snug ${alerta ? 'font-semibold text-amber-700' : 'text-gray-600'} ${className}`}><MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true"/><span className="min-w-0">{texto}</span></span>

/** Lista completa, por estado. */
export const ListaCidades = ({ regioes }) => <dl className="space-y-2 py-1 text-sm">{porEstado(regioes).map(({ estado, cidades }) => <div key={estado}><dt className="font-semibold text-gray-900">{estado}</dt><dd className="text-gray-600">{cidades.map((c) => c.nome).join(', ')}</dd></div>)}</dl>
