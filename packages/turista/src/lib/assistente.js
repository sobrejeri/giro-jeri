// Assistente do cliente: as telas que ele pode abrir. O servidor usa a mesma lista.
import { guidePlaces, placePath } from './guidePlaces.mjs'

const semBarra = (p) => p.replace(/\/$/, '')
export const TELAS = [
  '/passeios', '/transfers', '/passeio-personalizado', '/estacionamento', '/carrinho', '/minhas-reservas',
  '/jericoacoara', '/prea', '/eventos', '/cancelamento', ...guidePlaces.map((p) => semBarra(placePath(p.slug))),
]

const PERMITIDAS = new Set(TELAS)
/** Só abre telas da lista; qualquer outro endereço vira texto. */
export function destinoSeguro(href) {
  const h = semBarra(String(href || '').trim().replace(/^https?:\/\/(www\.)?turivabrasil\.com(?=\/)/, ''))
  return h === 'whatsapp' || PERMITIDAS.has(h) ? h : null
}

const GERAIS = new Set(['/', '/passeios', '/transfers', '/estacionamento', '/minhas-reservas', '/perfil', '/favoritos', '/avaliacoes', '/cancelamento', '/jericoacoara', '/prea'])
/** Telas com a bolinha: onde a pessoa escolhe ou consulta. Fora de carrinho, pagamento, login e publicações. */
export const mostraBolinha = (pathname) => { const p = semBarra(pathname) || '/'; return GERAIS.has(p) || /^\/(passeios|destinos)\/[^/]+$/.test(p) }

/** O cartão abre a página do serviço; a própria página leva à cotação quando é o caso. */
export const linkDoCartao = (c) => (c.tipo === 'translado' ? `/transfers?rota=${encodeURIComponent(c.id)}` : `/passeios/${encodeURIComponent(c.id)}`)
