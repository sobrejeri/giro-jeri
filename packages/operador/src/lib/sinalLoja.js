// Como se divide uma venda da loja própria no plano Completo (sem comissão): o
// sinal entra pela Turiva, que repassa descontando só a taxa do Pix; o saldo o
// cliente paga à agência. Mesmo arredondamento do servidor, em centavos.
export function contaDoSinal(total, pct, taxaPix) {
  const t = Math.round(total * 100), sinal = Math.round(t * pct / 100), taxa = Math.round(sinal * (Number(taxaPix) || 0))
  return { sinal: sinal / 100, saldo: (t - sinal) / 100, taxa: taxa / 100, repasse: (sinal - taxa) / 100 }
}
