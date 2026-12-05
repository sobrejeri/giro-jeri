import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../lib/api'

// ── Carrinho persistido ────────────────────────────────────────
// Guarda no aparelho (localStorage) os rascunhos de combinação que o turista
// monta — passeio + veículos + data + pessoas. Sobrevive a navegação, refresh
// e fechar o app: nada se perde. Cada item é um rascunho por serviço (a chave
// é o id do passeio); o envio da solicitação continua um por serviço, como o
// backend espera hoje (e como o motor de pernas aceita separadamente).
const STORAGE_KEY = 'turiva_cart_v1'

const CartContext = createContext(null)

// A chave acompanha este rascunho até o envio, mesmo após recarregar a página.
function withParkingRequestId(item) {
  if (item?.kind !== 'parking' || item.parkingRequestId) return item
  const crypto = globalThis.crypto
  const newId = () => {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 15) | 64
    bytes[8] = (bytes[8] & 63) | 128
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  }
  return { ...item, parkingRequestId: newId() }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.map(withParkingRequestId) : []
  } catch { return [] }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(load)

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)) } catch {}
  }, [items])

  // Sincroniza um resumo leve do carrinho com o servidor (só logado), para o
  // lembrete automático de "carrinho não finalizado". Debounce para não bater a
  // cada tecla; best-effort, nunca atrapalha a navegação. A primeira montagem
  // também sincroniza — inclusive o carrinho vazio, o que limpa um lembrete
  // pendente de quem já solicitou/esvaziou.
  const primeiraSync = useRef(true)
  useEffect(() => {
    if (!localStorage.getItem('giro_token')) return // só clientes logados
    const t = setTimeout(() => {
      const summary = items.slice(0, 5).map((i) => i.name).filter(Boolean).join(', ')
      api.cartSnapshot({ item_count: items.length, summary }).catch(() => {})
    }, primeiraSync.current ? 1500 : 2500)
    primeiraSync.current = false
    return () => clearTimeout(t)
  }, [items])

  // Cria/atualiza o rascunho de um serviço (upsert pela chave id)
  const upsertItem = useCallback((item) => {
    if (!item?.id) return
    const draft = withParkingRequestId(item)
    setItems((prev) => {
      const prior = prev.find((i) => i.id === item.id)
      const rest = prev.filter((i) => i.id !== item.id)
      const identity = prior?.parkingRequestId ? { parkingRequestId: prior.parkingRequestId } : {}
      return [...rest, { ...draft, ...identity, savedAt: Date.now() }]
    })
  }, [])

  const removeItem = useCallback((id) => {
    setItems((prev) => prev.filter((i) => i.id !== id))
  }, [])

  const clearCart = useCallback(() => setItems([]), [])

  // Badge do FAB: número de SERVIÇOS (itens/reservas) no carrinho — cada
  // reserva pode ter vários veículos, mas conta como 1 no badge.
  const count = items.length
  const total = items.reduce((s, i) => s + (Number(i.total) || 0), 0)

  return (
    <CartContext.Provider value={{ items, count, total, upsertItem, removeItem, clearCart }}>
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used inside CartProvider')
  return ctx
}
