// Local de embarque do passeio, definido no cadastro (Admin ou agência). A regra é a
// mesma do servidor. Com ele, o cliente só vê onde ir; sem ele, escolhe no carrinho.
import { embarqueDe, linkDoMapa } from '../../../api/src/lib/embarque.js'

export { embarqueDe, linkDoMapa }
export const temEmbarqueFixo = (tour) => !!embarqueDe(tour)

const VAZIO = { origin_text: '', pickup_latitude: null, pickup_longitude: null, pickup_place_name: null }

/** Campos de embarque de um item do carrinho. `item`: o que já estava lá, para não apagar
    a escolha do cliente. O local do cadastro sempre vence, e some junto quando sai dele. */
export function embarqueNoItem(tour, item = null) {
  const e = embarqueDe(tour)
  if (e) return { embarque_fixo: true, embarque_orientacao: e.orientacao, origin_text: e.nome, pickup_latitude: e.lat, pickup_longitude: e.lon, pickup_place_name: e.nome }
  const dele = item && !item.embarque_fixo && item.origin_text
    ? { origin_text: item.origin_text, pickup_latitude: item.pickup_latitude ?? null, pickup_longitude: item.pickup_longitude ?? null, pickup_place_name: item.pickup_place_name || null } : VAZIO
  return { embarque_fixo: false, embarque_orientacao: null, ...dele }
}

/** Embarque definido guardado no item, no formato das telas. */
export const embarqueDoItem = (item) => (item?.embarque_fixo && item.origin_text
  ? { nome: item.origin_text, lat: item.pickup_latitude ?? null, lon: item.pickup_longitude ?? null, orientacao: item.embarque_orientacao || null } : null)

/** O item já no carrinho ficou diferente do cadastro? Devolve o item certo, ou null. */
export function itemComEmbarqueDoCadastro(item, tour) {
  if (item?.kind !== 'tour' || tour?.id !== item.id) return null
  if (!embarqueDe(tour) && !item.embarque_fixo) return null
  const certo = embarqueNoItem(tour, item)
  return Object.keys(certo).some((k) => (certo[k] ?? null) !== (item[k] ?? null)) ? { ...item, ...certo } : null
}
