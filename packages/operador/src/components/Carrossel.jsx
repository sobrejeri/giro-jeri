import { Children, useRef, useState } from 'react'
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
// `verTodos`: no computador, abre a fileira inteira de uma vez.
export default function Carrossel({ cabeca, nome, margem = '', trilha = '', verTodos = false, children }) {
  const trilho = useRef(null)
  const [aberta, setAberta] = useState(false)
  const { rola, ponta, andar, aoMexer } = useCarrossel(trilho, Children.count(children) + (aberta ? ':aberta' : ''))
  return <>
    <div className={'mb-2 flex items-center justify-between gap-3 ' + margem}>
      <div className="flex min-w-0 items-baseline gap-2">{cabeca}</div>
      {(rola || aberta) && <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
        {verTodos && <button type="button" aria-expanded={aberta} aria-label={(aberta ? 'Mostrar em fileira: ' : 'Ver todos de ') + nome} onClick={() => setAberta(!aberta)}
          className="mr-1 h-9 rounded-full px-3 text-[13px] font-bold text-brand hover:bg-orange-50">{aberta ? 'Mostrar menos' : `Ver todos (${Children.count(children)})`}</button>}
        {!aberta && <Setas ponta={ponta} andar={andar} voltar={'Voltar em ' + nome} avancar={'Ver mais de ' + nome} />}</div>}
    </div>
    <div ref={trilho} {...aoMexer} className={'flex snap-x gap-3 overflow-x-auto pb-2 [scrollbar-width:thin] lg:-mx-1 lg:scroll-px-1 lg:px-1 lg:pt-1 lg:[scrollbar-width:none] ' + (aberta ? 'lg:flex-wrap ' : '') + trilha}>{children}</div>
  </>
}
