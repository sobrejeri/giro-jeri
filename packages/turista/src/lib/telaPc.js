import { useSyncExternalStore } from 'react'

// Mesma largura do `lg:` do Tailwind. Serve para quando o computador precisa de
// outra ESTRUTURA (não só outro estilo) — o que é só estilo fica nas classes.
const consulta = () => window.matchMedia('(min-width: 1024px)')

export function useTelaPc() {
  return useSyncExternalStore(
    (avisa) => { const m = consulta(); m.addEventListener?.('change', avisa); return () => m.removeEventListener?.('change', avisa) },
    () => consulta().matches,
  )
}
