// Do botão "Cotar" até o pedido de cotação, com o que a pessoa já tinha escolhido.
import { linkCotacaoDoPasseio } from './sobCotacao.js'
import { ehServicoAdicional, ehTransporte } from './transporte.js'

/** O que vai marcado no pedido quando a pessoa toca em "Cotar".
 *  Veículo: ele, em quantidade que leve o grupo, e os serviços já escolhidos.
 *  Serviço (guia, fotógrafo): ele, e tudo o que já estava escolhido.
 *  `escolhidos`: [{ id, qty, servico }] */
export function marcadosParaCotar(item, escolhidos = [], pessoas = 1) {
  const servico = ehServicoAdicional(item)
  const lugares = Number(item.seat_capacity) || 0
  const qty = !servico && lugares > 0 ? Math.min(20, Math.max(1, Math.ceil((Number(pessoas) || 1) / lugares))) : 1
  const juntos = escolhidos.filter((v) => v.qty > 0 && v.id !== item.id && (v.servico || servico))
  return [...juntos.map((v) => ({ id: v.id, qty: v.servico ? 1 : v.qty })), { id: item.id, qty }]
}

/** Abre o pedido de cotação do passeio ou da rota já preenchido.
 *  `dados`: { marcados, data, hora, pessoas, origem: { nome, lat, lon }, observacao, carrinho } */
export function abrirCotacao(navigate, tipo, id, dados) {
  if (tipo === 'tour') navigate(linkCotacaoDoPasseio({ id }), { state: { cotacao: dados } })
  else navigate('/transfers', { state: { cotacaoRotaId: id, cotacao: dados } })
}

/** Passeio com valor: os sem valor primeiro, depois os que já têm. Passeio sob
 *  cotação: só a lista dele; sem veículo nela, vale o catálogo inteiro (null). */
export function listaDaCotacao(passeio, semValor, comValor) {
  if (passeio?.quote_only !== true) return [...semValor, ...comValor.filter((v) => !semValor.some((s) => s.id === v.id))]
  return semValor.some(ehTransporte) ? semValor : null
}
