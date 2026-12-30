// O servidor respondeu que nenhuma agência tem todos os veículos do pedido: as partes que
// ele propõe, e como mandar o mesmo pedido em partes depois que o cliente confirma.
import { DIVIDIR, pessoasPorParte } from '../../../api/src/lib/partes.js'

const chave = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()

export const divisaoDoErro = (err) => (err?.payload?.codigo === DIVIDIR && err.payload.divisao?.length ? err.payload.divisao : null)

export const rotuloDaParte = (parte) => parte.veiculos.map((v) => (v.servico ? v.nome : `${v.qty}× ${v.nome}`)).join(' + ')

/** Compra: a lista a enviar, com cada item dividido no lugar dele. `i`: a posição original. */
export function emPartes(itens, divisao = null) {
  return itens.flatMap((payload, i) => {
    const partes = divisao?.find((d) => d.item === i)?.partes
    if (!partes) return [{ i, payload }]
    return partes.map((p) => ({ i, rotulo: rotuloDaParte(p),
      payload: { ...payload, vehicles: p.vehicles, people_count: p.people_count, total_price: p.valor || payload.total_price } }))
  })
}

/** Cotação: o servidor devolve os nomes; aqui voltam a ser as escolhas do cliente. */
export function partesDaCotacao(divisao, escolhidos, pessoas) {
  const partes = divisao.map((d) => escolhidos.filter((v) => d.veiculos.some((n) => chave(n) === chave(v.name)))).filter((l) => l.length)
  if (partes.length < 2 || partes.flat().length !== escolhidos.length) return null // não reconheceu tudo: fica a mensagem
  const lugares = partes.map((l) => l.reduce((t, v) => t + (v.is_transport === false ? 0 : (Number(v.seat_capacity) || 0) * (v.qty || 1)), 0))
  const quantas = pessoasPorParte(Number(pessoas) || 1, lugares)
  return partes.map((l, i) => ({ escolhas: l, people_count: quantas[i], veiculos: l.map((v) => ({ nome: v.name, qty: v.qty || 1, servico: v.is_transport === false })) }))
}
