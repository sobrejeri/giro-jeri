// Online o cliente paga só o sinal (15%); o resto é presencial, no embarque.
// Mesmo arredondamento do servidor: metade do centavo sobe.
const centavos = (v) => Math.round(Number(v || 0) * 100)
export const sinalDe = (total) => Math.round((centavos(total) * 15) / 100) / 100
export const restanteDe = (total) => (centavos(total) - centavos(sinalDe(total))) / 100

/** Preço sem casas quando é inteiro (R$ 198) e com as duas quando não é (R$ 103,50). */
export const reais = (v) => {
  const c = centavos(v)
  return `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
}
