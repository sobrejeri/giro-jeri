// Online o cliente paga só o sinal; o resto é presencial, no embarque. É 15%,
// menos na loja da agência que escolheu outra porcentagem (o servidor manda
// `sinal_pct` na reserva). 100% = paga tudo e não sobra nada para o embarque.
// Mesmo arredondamento do servidor: metade do centavo sobe.
export const SINAL_PADRAO = 15
export const pctSinal = (x) => (x?.sinal_pct > 0 && x.sinal_pct <= 100 ? x.sinal_pct : SINAL_PADRAO)
export const pagaTudo = (x) => pctSinal(x) === 100
const centavos = (v) => Math.round(Number(v || 0) * 100)
export const sinalDe = (total, pct = SINAL_PADRAO) => Math.round((centavos(total) * pct) / 100) / 100
export const restanteDe = (total, pct = SINAL_PADRAO) => (centavos(total) - centavos(sinalDe(total, pct))) / 100

/** Preço sem casas quando é inteiro (R$ 198) e com as duas quando não é (R$ 103,50). */
export const reais = (v) => {
  const c = centavos(v)
  return `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
}
