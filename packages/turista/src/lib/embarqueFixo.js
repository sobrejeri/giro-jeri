// Local de embarque do passeio, definido no cadastro (Admin ou agência). A regra é a
// mesma do servidor. Com um só, o cliente apenas vê onde ir; com vários, escolhe um
// deles; sem nenhum, informa de onde sai no carrinho.
import { embarquesDe, escolherEmbarque, linkDoMapa } from '../../../api/src/lib/embarque.js'

export { embarquesDe, linkDoMapa }
/** O único local do passeio. Com vários, null: quem decide é o cliente. */
export const embarqueUnico = (tour) => { const locais = embarquesDe(tour); return locais.length === 1 ? locais[0] : null }
/** O local escolhido entre os cadastrados, no formato das telas. */
export const embarqueEscolhido = (opcoes, nome) => {
  const e = opcoes?.length > 1 ? escolherEmbarque(opcoes, nome) : null
  return e ? { ...e, escolhido: true } : null
}

const VAZIO = { origin_text: '', pickup_latitude: null, pickup_longitude: null, pickup_place_name: null }
const doLocal = (e) => (e ? { embarque_orientacao: e.orientacao || null, origin_text: e.nome, pickup_latitude: e.lat, pickup_longitude: e.lon, pickup_place_name: e.nome } : { embarque_orientacao: null, ...VAZIO })

/** Campos do item quando há vários locais: as opções e a que o cliente escolheu (se já escolheu). */
export const camposDaEscolha = (opcoes, nome) => ({ embarque_fixo: false, embarque_opcoes: opcoes, ...doLocal(embarqueEscolhido(opcoes, nome)) })

/** Campos de embarque de um item do carrinho. `item`: o que já estava lá, para não apagar
    a escolha do cliente. O local do cadastro sempre vence, e some junto quando sai dele. */
export function embarqueNoItem(tour, item = null) {
  const locais = embarquesDe(tour)
  // O local que veio pronto quando era o único não é uma escolha do cliente.
  if (locais.length > 1) return camposDaEscolha(locais, item?.embarque_fixo ? null : item?.origin_text)
  if (locais.length) return { embarque_fixo: true, embarque_opcoes: null, ...doLocal(locais[0]) }
  const dele = item && !item.embarque_fixo && !item.embarque_opcoes && item.origin_text
    ? { origin_text: item.origin_text, pickup_latitude: item.pickup_latitude ?? null, pickup_longitude: item.pickup_longitude ?? null, pickup_place_name: item.pickup_place_name || null } : VAZIO
  return { embarque_fixo: false, embarque_opcoes: null, embarque_orientacao: null, ...dele }
}

/** Embarque definido ou escolhido, guardado no item, no formato das telas. */
export const embarqueDoItem = (item) => ((item?.embarque_fixo || item?.embarque_opcoes) && item.origin_text
  ? { nome: item.origin_text, lat: item.pickup_latitude ?? null, lon: item.pickup_longitude ?? null, orientacao: item.embarque_orientacao || null, ...(item.embarque_fixo ? {} : { escolhido: true }) } : null)

/** O item já no carrinho ficou diferente do cadastro? Devolve o item certo, ou null. */
export function itemComEmbarqueDoCadastro(item, tour) {
  if (item?.kind !== 'tour' || tour?.id !== item.id) return null
  if (!embarquesDe(tour).length && !item.embarque_fixo && !item.embarque_opcoes) return null
  const certo = embarqueNoItem(tour, item)
  return Object.keys(certo).some((k) => JSON.stringify(certo[k] ?? null) !== JSON.stringify(item[k] ?? null)) ? { ...item, ...certo } : null
}
