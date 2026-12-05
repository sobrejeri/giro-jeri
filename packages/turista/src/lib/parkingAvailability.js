// A cotação pode usar uma cota do tipo ou o conjunto compartilhado da unidade.
// O servidor continua sendo a autoridade para efetivar a vaga.
export function parkingAvailability(quotes, selectedQuantities) {
  const selected = Object.entries(selectedQuantities).filter(([, qty]) => qty > 0)
  if (!quotes) return { state: 'unknown' }

  const count = (quote) => {
    const available = quote?.disponibilidade?.disponivel
    return Number.isInteger(available) && available >= 0 ? available : null
  }
  if (!selected.length) {
    const values = Object.values(quotes).map(count).filter((v) => v !== null)
    return { state: values.some(v => v > 0) ? 'available' : values.length ? 'sold_out' : 'unknown' }
  }

  let shared = Infinity
  const total = selected.reduce((sum, [, qty]) => sum + qty, 0)
  for (const [type, qty] of selected) {
    const quote = quotes[type]
    const available = count(quote)
    if (available === null) return { state: 'unknown' }
    if (quote.capacity_scope === 'vehicle_type') {
      if (qty > available) return { state: 'shortage', type, available }
    } else {
      // Legacy integrations do not send scope. Keep the conservative lot-wide limit.
      shared = Math.min(shared, available)
    }
  }
  if (total > shared) return { state: 'shortage', available: shared }
  return { state: 'available' }
}
