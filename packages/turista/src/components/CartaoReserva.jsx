import { ChevronRight } from 'lucide-react'

// Um cartão só para tudo o que aparece em Minhas Reservas (reserva, cotação,
// pedido com vários serviços e vaga): miniatura, situação, nome e quando.
const CHIPS = {
  espera:    'bg-amber-100 text-amber-800',
  ok:        'bg-emerald-100 text-emerald-800',
  andamento: 'bg-blue-100 text-blue-800',
  fim:       'bg-gray-100 text-gray-600',
  ruim:      'bg-red-50 text-red-700',
}
export const Chip = ({ tom, children }) => <span className={`inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-[11px] font-bold leading-none ${CHIPS[tom] || CHIPS.fim}`}>{children}</span>

const BOTOES = {
  cheio:  'bg-brand text-white',
  verde:  'bg-emerald-600 text-white',
  suave:  'bg-brand/10 text-brand',
  estrela:'bg-amber-50 text-amber-700',
  perigo: 'bg-red-50 text-red-600',
}
/** Botão dentro do cartão: não abre o detalhe junto. */
export function Botao({ tipo = 'suave', onClick, disabled, largo = false, children }) {
  return <button type="button" disabled={disabled} onClick={(e) => { e.stopPropagation(); onClick?.() }}
    className={`inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-[13px] font-bold active:scale-95 transition-transform disabled:opacity-60 ${largo ? 'w-full' : ''} ${BOTOES[tipo]}`}>{children}</button>
}

export default function CartaoReserva({ onAbrir, foto, Icone, tom, situacao, titulo, quando, linha, apagado = false, valor, rotuloValor, acoes, children }) {
  const temPe = valor != null || !!acoes
  return (
    <article className="flex flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <button type="button" onClick={onAbrir} disabled={!onAbrir} className="flex w-full items-center gap-3 text-left active:opacity-70 transition-opacity">
        {foto ? <img src={foto} alt="" className={`h-[72px] w-[72px] shrink-0 self-start rounded-2xl object-cover ${apagado ? 'opacity-60 grayscale' : ''}`} />
          : <span className={`flex h-[72px] w-[72px] shrink-0 items-center justify-center self-start rounded-2xl ${apagado ? 'bg-gray-100 text-gray-400' : 'bg-brand/10 text-brand'}`}><Icone size={26} /></span>}
        <span className="min-w-0 flex-1">
          <Chip tom={tom}>{situacao}</Chip>
          <span className={`mt-1 line-clamp-2 break-words text-[15px] font-bold leading-snug ${apagado ? 'text-gray-600' : 'text-gray-900'}`}>{titulo}</span>
          {quando && <span className="mt-0.5 block text-[13px] leading-snug text-gray-600">{quando}</span>}
          {linha && <span className="block truncate text-[12px] leading-snug text-gray-500">{linha}</span>}
        </span>
        {onAbrir && <ChevronRight size={18} className="shrink-0 text-gray-300" />}
      </button>
      {children && <div className="mt-3 space-y-2">{children}</div>}
      {temPe && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3">
          {valor != null && <p className="min-w-0">
            <span className="block text-[12px] leading-tight text-gray-500">{rotuloValor}</span>
            <span className={`block whitespace-nowrap text-[16px] font-bold leading-tight ${apagado ? 'text-gray-600' : 'text-gray-900'}`}>{valor}</span>
          </p>}
          {acoes && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{acoes}</div>}
        </div>
      )}
    </article>
  )
}
