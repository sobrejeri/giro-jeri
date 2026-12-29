import { api } from './api'
import { setAffiliate } from './affiliate'
import { lojaAtual } from './lojaAtual'

// Código de quem indicou digitado no campo de cupom: vale como abrir o link
// (/a/<código>). Devolve o nome de quem indicou, 'propria' quando o código é da
// própria pessoa, ou null quando não é um código de indicação.
export async function indicarPorCodigo(codigo) {
  if (lojaAtual()) return null
  try {
    const quem = await api.resolveAffiliate(codigo)
    if (!quem?.code) return null
    const eu = localStorage.getItem('giro_token') ? await api.affiliateMe().catch(() => null) : null
    if (eu?.code && eu.code.toUpperCase() === quem.code.toUpperCase()) return 'propria'
    setAffiliate(quem)
    return { nome: quem.name }
  } catch { return null }
}
