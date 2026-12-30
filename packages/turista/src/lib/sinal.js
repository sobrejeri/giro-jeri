// Online o cliente paga só o sinal; o resto é presencial, no embarque. A porcentagem
// vem do servidor em cada reserva (`sinal_pct`) e pode ser qualquer uma, até com casas
// (7,5%). 100% = paga tudo e não sobra nada para o embarque. SINAL_PADRAO só vale quando
// o servidor não informa. Mesmo arredondamento dele: metade do centavo sobe.
export const SINAL_PADRAO = 15
export const pctSinal = (x) => (x?.sinal_pct > 0 && x.sinal_pct <= 100 ? x.sinal_pct : SINAL_PADRAO)
export const pagaTudo = (x) => pctSinal(x) === 100
const centavos = (v) => Math.round(Number(v || 0) * 100)
export const sinalDe = (total, pct = SINAL_PADRAO) => Math.round((centavos(total) * Math.round(pct * 100)) / 10000) / 100
export const restanteDe = (total, pct = SINAL_PADRAO) => (centavos(total) - centavos(sinalDe(total, pct))) / 100

/** Preço sem casas quando é inteiro (R$ 198) e com as duas quando não é (R$ 103,50). */
export const reais = (v) => {
  const c = centavos(v)
  return `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
}

/** Vários sinais numa faixa só: do menor ao maior. */
export const faixaDe = (faixas) => (faixas.length ? { min: Math.min(...faixas.map((f) => f.min)), max: Math.max(...faixas.map((f) => f.max)) } : null)

/** 7.5 → "7,5%". */
export const textoPct = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
