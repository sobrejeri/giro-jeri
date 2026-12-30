import { lerPct, textoPct } from '../../../api/src/lib/taxas.js'

// Como se divide uma venda da loja própria no plano Completo (sem comissão): o
// sinal entra pela Turiva, que repassa descontando só a taxa do Pix; o saldo o
// cliente paga à agência. Mesmo arredondamento do servidor, em centavos.
export function contaDoSinal(total, pct, taxaPix) {
  const t = Math.round(total * 100), sinal = Math.round(t * pct / 100), taxa = Math.round(sinal * (Number(taxaPix) || 0))
  return { sinal: sinal / 100, saldo: (t - sinal) / 100, taxa: taxa / 100, repasse: (sinal - taxa) / 100 }
}

export { textoPct }
export const paraCampo = (v) => (v == null ? '' : String(v).replace('.', ','))
export const soNumero = (t) => t.replace(/[^\d.,]/g, '')
/** O que a agência digitou: em branco = seguir o padrão (pct null); fora do limite = erro. */
export function lerSinal(texto) {
  if (!String(texto ?? '').trim()) return { pct: null }
  const pct = lerPct(texto)
  return pct == null || pct < 1 || pct > 100 ? { erro: 'O sinal vai de 1% a 100%, com até duas casas.' } : { pct }
}
