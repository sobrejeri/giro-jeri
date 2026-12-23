import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// O que os carrosséis do painel têm em comum:
//  - `rola`: false quando todos os cartões cabem na tela (computador): aí as
//    setas não têm o que fazer e somem;
//  - `ponta`: em que ponta da fileira a pessoa está, para apagar a seta que
//    não leva a lugar nenhum;
//  - `andar(1 | -1)`: anda o tanto de cartões que cabe na tela (um no celular,
//    três no computador);
//  - começa sempre no primeiro cartão. Os cartões chegam em partes (pedidos e
//    cotações) e o navegador segurava o que já estava na tela, abrindo no
//    último. Depois que a pessoa mexe, a posição é dela.
export function useCarrossel(trilho, chave) {
  const [rola, setRola] = useState(false)
  const [ponta, setPonta] = useState('inicio') // 'inicio' | 'meio' | 'fim'
  const mexeu = useRef(false)
  useLayoutEffect(() => {
    const el = trilho.current
    if (el && !mexeu.current) el.scrollLeft = 0
  }, [trilho, chave])
  useEffect(() => {
    const el = trilho.current
    if (!el) { setRola(false); return }
    const medir = () => {
      setRola(el.scrollWidth > el.clientWidth + 4)
      setPonta(el.scrollLeft <= 4 ? 'inicio' : el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 ? 'fim' : 'meio')
    }
    medir()
    window.addEventListener('resize', medir)
    el.addEventListener('scroll', medir, { passive: true })
    return () => { window.removeEventListener('resize', medir); el.removeEventListener('scroll', medir) }
  }, [trilho, chave])
  const marcar = () => { mexeu.current = true }
  const andar = (d) => {
    const el = trilho.current, [a, b] = el?.children || []
    if (!b) return
    marcar()
    const passo = b.offsetLeft - a.offsetLeft
    el.scrollBy({
      left: d * passo * Math.max(1, Math.floor((el.clientWidth + 14) / passo)),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }
  return { rola, ponta, andar, aoMexer: { onPointerDown: marcar, onTouchStart: marcar, onWheel: marcar, onKeyDown: marcar } }
}
