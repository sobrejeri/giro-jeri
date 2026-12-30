// Textos curtos usados em várias telas, para saírem sempre iguais.
export const plural = (n, um, varios) => `${n} ${Number(n) === 1 ? um : varios}`
export const pessoas = (n) => plural(n, 'pessoa', 'pessoas')
/** 2026-12-29 → 29/12/2026 (sem o fuso trocar o dia). */
export const dataBR = (iso) => {
  const [a, m, d] = String(iso || '').slice(0, 10).split('-')
  return a && m && d ? `${d}/${m}/${a}` : ''
}
/** 29/12/2026 às 14:00 */
export const quandoBR = (dia, hora) => [dataBR(dia), hora ? String(hora).slice(0, 5) : ''].filter(Boolean).join(' às ')
/** Nome do passeio ou da rota; sem ele, só o tipo. */
// O nome do tipo nos selos e cartões.
export const tipoServico = (b) => (b?.service_type === 'tour' ? 'Passeio' : b?.service_type === 'rental' ? 'Aluguel' : 'Transfer')
export const nomeServico = (b) => b?.service_name || (b?.service_type === 'tour' ? 'Passeio' : b?.service_type === 'rental' ? 'Aluguel' : 'Transfer')
/** 88999990000 → (88) 99999-0000. Número de fora do Brasil fica como está. */
export const telefoneBR = (v) => {
  const d = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  return /^\d{10,11}$/.test(d) ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : String(v || '')
}
