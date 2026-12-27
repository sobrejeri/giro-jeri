// Chat "turivabrasil" no painel: o que é igual ao do cliente mora em shared/chat.js.
import { TELAS } from '../../../api/src/lib/manualAgencia.js'
import { lerResposta as ler } from '../../../shared/chat.js'
export { lerFluxo } from '../../../shared/chat.js'

const PERMITIDAS = new Set(TELAS)
/** Só abre telas que existem no manual; qualquer outro endereço vira texto. */
export function destinoSeguro(href) {
  const h = String(href || '').trim().replace(/^https?:\/\/(www\.)?turivabrasil\.com\/operador/, '').replace(/^\/operador(?=\/)/, '')
  return h === 'whatsapp' ? h : PERMITIDAS.has(h) ? h : null
}
export const lerResposta = (texto, chegando = false) => ler(texto, chegando, destinoSeguro)
