import { useRef } from 'react'
import { ChevronLeft, ChevronRight, Copy } from 'lucide-react'

// Fotos e vídeos da mesma publicação, passando com o dedo como no Instagram:
// contador em cima, bolinhas embaixo e setas no computador. Todas aparecem no
// mesmo tamanho, em quadrado e preenchendo tudo: sem bordas nem fundos.
export function Bolinhas({ total, atual, className = '' }) {
  return (
    <div aria-hidden="true" className={`flex justify-center gap-1 ${className}`}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full transition-colors ${i === atual ? 'bg-brand' : 'bg-gray-300'}`} />)}
    </div>
  )
}

export function IconeCarrossel({ className = 'absolute right-1.5 top-1.5' }) {
  return <Copy size={15} aria-label="Várias fotos e vídeos" className={`${className} -scale-x-100 fill-white/40 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.7)]`} />
}

/** `video(item)` desenha o vídeo do jeito de cada tela. */
export default function CarrosselMidias({ itens, titulo, atual, onAtual, video }) {
  const trilho = useRef(null)
  const ir = (i) => { const el = trilho.current; el?.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' }) }
  const seta = 'absolute top-1/2 z-30 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-gray-900 shadow [@media(hover:hover)]:grid'
  return (
    <div role="group" aria-roledescription="carrossel" aria-label={`${titulo}: ${itens.length} fotos e vídeos`} className="absolute inset-0">
      <div ref={trilho} tabIndex={0} aria-label="Arraste para o lado para ver mais"
        onScroll={(e) => { const { scrollLeft, clientWidth } = e.currentTarget; if (clientWidth) onAtual(Math.max(0, Math.min(itens.length - 1, Math.round(scrollLeft / clientWidth)))) }}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-hide focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand">
        {itens.map((m, i) => (
          <div key={m.url + i} className="relative h-full w-full shrink-0 snap-center snap-always overflow-hidden bg-black/5">
            {/* Só carrega o vídeo da vez e os vizinhos, para poupar internet. */}
            {m.type === 'image' ? <img src={m.url} alt={`${titulo} — ${i + 1} de ${itens.length}`} loading={i ? 'lazy' : 'eager'} draggable={false} className="absolute inset-0 h-full w-full object-cover" />
              : Math.abs(i - atual) <= 1 ? video(m)
                : m.poster ? <img src={m.poster} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0 bg-black" />}
          </div>
        ))}
      </div>
      <span role="status" className="pointer-events-none absolute right-3 top-3 z-30 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-semibold text-white">{atual + 1}/{itens.length}</span>
      {atual > 0 && <button type="button" onClick={() => ir(atual - 1)} aria-label="Anterior" className={`${seta} left-2`}><ChevronLeft size={20} /></button>}
      {atual < itens.length - 1 && <button type="button" onClick={() => ir(atual + 1)} aria-label="Próxima" className={`${seta} right-2`}><ChevronRight size={20} /></button>}
    </div>
  )
}
