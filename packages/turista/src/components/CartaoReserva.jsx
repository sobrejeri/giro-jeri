import { Children } from 'react'
import { CheckCircle2, ChevronRight, Clock, Navigation, XCircle } from 'lucide-react'
import Miniatura from './Miniatura'
import { tomDaSituacao } from './ResumoDaReserva'

// Um cartão só para tudo o que aparece em Minhas Reservas (reserva, cotação,
// pedido com vários serviços e vaga). Quatro partes, sempre na mesma ordem e
// com divisão entre elas: situação, serviço, valores e botões.
const ICONES = { espera: Clock, ok: CheckCircle2, andamento: Navigation, fim: CheckCircle2, ruim: XCircle }

const BOTOES = {
  cheio:  'bg-brand text-white',
  verde:  'bg-emerald-600 text-white',
  suave:  'bg-brand/10 text-brand',
  estrela:'bg-amber-50 text-amber-800',
  perigo: 'bg-red-50 text-red-600',
}
const estilo = (tipo, largo) => `inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-3.5 text-[14px] font-bold leading-tight active:scale-[0.98] transition-transform disabled:opacity-60 [&>svg]:shrink-0 ${largo ? 'w-full' : 'whitespace-nowrap'} ${BOTOES[tipo]}`
/** Botão (ou link) dentro do cartão: não abre o detalhe junto. */
export function Botao({ tipo = 'suave', href, onClick, disabled, largo = false, children }) {
  if (href) return <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className={estilo(tipo, largo)}>{children}</a>
  return <button type="button" disabled={disabled} onClick={(e) => { e.stopPropagation(); onClick?.() }} className={estilo(tipo, largo)}>{children}</button>
}

export default function CartaoReserva({ onAbrir, foto, Icone, tom, IconeSituacao, situacao, codigo, tipo, titulo, dados = [], linhas = [], rotuloValor, valor, apagado = false, acoes, acoesLargas = false, children }) {
  const c = tomDaSituacao(tom)
  const Situacao = IconeSituacao || ICONES[tom] || Clock
  const campos = dados.filter(([, v]) => v && v !== '—')
  const botoes = Children.toArray(acoes)
  // Um botão curto fica ao lado do total; os demais, na linha de baixo.
  const aoLado = botoes.length === 1 && valor != null && !acoesLargas
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <div className={`flex items-center justify-between gap-3 px-4 py-2.5 ${c.faixa}`}>
        <p className={`flex min-w-0 items-center gap-1.5 text-[13px] font-bold leading-tight ${c.titulo}`}><Situacao size={15} className="shrink-0" aria-hidden="true" /><span className="min-w-0">{situacao}</span></p>
        {codigo && <p className="shrink-0 text-[12px] text-gray-600">{codigo}</p>}
      </div>
      <button type="button" onClick={onAbrir} disabled={!onAbrir} className="block w-full p-4 text-left active:opacity-70 transition-opacity">
        <span className="flex items-center gap-3">
          <Miniatura foto={foto} Icone={Icone} apagado={apagado} tamanho="h-[68px] w-[68px] rounded-xl" icone={26} />
          <span className="min-w-0 flex-1">
            {tipo && tipo !== titulo && <span className="block text-[12px] leading-tight text-gray-500">{tipo}</span>}
            <span className="mt-0.5 line-clamp-2 break-words text-[16px] font-bold leading-snug text-gray-900">{titulo}</span>
          </span>
          {onAbrir && <ChevronRight size={18} className="shrink-0 text-gray-400" />}
        </span>
        {campos.length > 0 && (
          <span className="mt-3 flex divide-x divide-gray-200 rounded-xl bg-gray-50 py-2.5">
            {campos.map(([rotulo, v]) => <span key={rotulo} className="min-w-0 flex-1 px-3">
              <span className="block text-[11px] leading-tight text-gray-500">{rotulo}</span>
              <span className="mt-0.5 block text-[14px] font-bold leading-tight text-gray-900">{v}</span>
            </span>)}
          </span>
        )}
      </button>
      {children && <div className="-mt-1 space-y-2 px-4 pb-4">{children}</div>}
      {(linhas.length > 0 || valor != null || botoes.length > 0) && (
        <div className="mt-auto border-t border-gray-200 px-4 py-3">
          {linhas.length > 0 && <dl className="mb-3 space-y-1.5 border-b border-gray-100 pb-3">
            {linhas.map(({ rotulo, valor: v, ok }) => <div key={rotulo} className="flex items-start justify-between gap-3 text-[13px] leading-snug">
              <dt className="flex min-w-0 items-start gap-1.5 text-gray-600">{ok ? <CheckCircle2 size={15} className="mt-px shrink-0 text-emerald-600" /> : <Clock size={15} className="mt-px shrink-0 text-amber-600" />}<span className="min-w-0">{rotulo}</span></dt>
              {v != null && <dd className="shrink-0 whitespace-nowrap font-semibold text-gray-900">{v}</dd>}
            </div>)}
          </dl>}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            {valor != null && <p className={aoLado ? 'min-w-0' : 'flex w-full items-baseline justify-between gap-3'}>
              <span className="block text-[13px] leading-tight text-gray-600">{rotuloValor}</span>
              <span className={`block whitespace-nowrap text-[18px] font-bold leading-tight ${apagado ? 'text-gray-600' : 'text-gray-900'}`}>{valor}</span>
            </p>}
            {botoes.length > 0 && <div className={`flex flex-wrap gap-2 ${aoLado ? 'ml-auto' : 'w-full [&>*]:flex-auto'}`}>{botoes}</div>}
          </div>
        </div>
      )}
    </article>
  )
}
