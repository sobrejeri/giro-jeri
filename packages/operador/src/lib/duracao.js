// Duração guardada em horas decimais (0.17 = 10 min) em texto curto: 10min, 4h30, 7h.
export function duracao(h) {
  const n = Number(h); if (!Number.isFinite(n) || n <= 0) return null
  if (n < 1) return `${Math.round(n * 60)}min`
  const hh = Math.floor(n), m = Math.round((n - hh) * 60)
  return m === 60 ? `${hh + 1}h` : m ? `${hh}h${String(m).padStart(2, '0')}` : `${hh}h`
}
