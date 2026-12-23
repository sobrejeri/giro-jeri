import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Dois ajustes comuns aos carrosséis de Operações:
//  - `rola`: false quando todos os cartões cabem na tela (computador): aí as
//    setas não têm o que fazer e somem;
//  - começa sempre no primeiro cartão. Os cartões chegam em partes (pedidos e
//    cotações) e o navegador segurava o que já estava na tela, abrindo no
//    último. Depois que a pessoa mexe, a posição é dela.
export function useCarrossel(trilho, chave) {
  const [rola, setRola] = useState(false)
  const mexeu = useRef(false)
  useLayoutEffect(() => {
    const el = trilho.current
    if (el && !mexeu.current) el.scrollLeft = 0
  }, [trilho, chave])
  useEffect(() => {
    const el = trilho.current
    if (!el) { setRola(false); return }
    const medir = () => setRola(el.scrollWidth > el.clientWidth + 4)
    medir()
    window.addEventListener('resize', medir)
    return () => window.removeEventListener('resize', medir)
  }, [trilho, chave])
  const marcar = () => { mexeu.current = true }
  return { rola, marcar, aoMexer: { onPointerDown: marcar, onTouchStart: marcar, onWheel: marcar, onKeyDown: marcar } }
}
