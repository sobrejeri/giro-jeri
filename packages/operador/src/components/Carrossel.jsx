import { Children, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCarrossel } from '../lib/useCarrossel'

export function Setas({ ponta, andar, voltar, avancar }) {
  return [[-1, ChevronLeft, voltar, 'inicio'], [1, ChevronRight, avancar, 'fim']].map(([d, Ic, rot, limite]) => (
    <button key={d} type="button" aria-label={rot} disabled={ponta === limite} onClick={() => andar(d)}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-gray-700 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-35"><Ic size={16} aria-hidden="true" /></button>
  ))
}

// Fileira de cartões que rola de lado. No celular é só arrastar, como sempre;
// no computador quem usa mouse tem as setas, que somem quando tudo já cabe.
// `margem` e `trilha`: recuos da tela que usa (cabeçalho e fileira).
export default function Carrossel({ cabeca, nome, margem = '', trilha = '', children }) {
  const trilho = useRef(null)
  const { rola, ponta, andar, aoMexer } = useCarrossel(trilho, Children.count(children))
  return <>
    <div className={'mb-2 flex items-center justify-between gap-3 ' + margem}>
      <div className="flex min-w-0 items-baseline gap-2">{cabeca}</div>
      {rola && <div className="hidden gap-1.5 lg:flex"><Setas ponta={ponta} andar={andar} voltar={'Voltar em ' + nome} avancar={'Ver mais de ' + nome} /></div>}
    </div>
    <div ref={trilho} {...aoMexer} className={'flex snap-x gap-3 overflow-x-auto pb-2 [scrollbar-width:thin] lg:-mx-1 lg:scroll-px-1 lg:px-1 lg:pt-1 lg:[scrollbar-width:none] ' + trilha}>{children}</div>
  </>
}
