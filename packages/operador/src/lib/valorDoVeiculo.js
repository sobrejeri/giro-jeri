// Balcão: o valor que a agência definiu na tela Preços entra sozinho quando o veículo
// ou o serviço opcional é escolhido. `opcoes.precos` = { serviço: { veículo: preço } };
// servidor antigo não manda, e aí tudo segue por pessoa, como sempre foi.
export const temTabela = (opcoes) => !!opcoes?.precos

/** Valor do veículo (ou opcional) neste serviço: { preco, lugares } ou null. */
export function valorDoVeiculo(opcoes, servicoId, { veiculo, opcional } = {}) {
  const precos = opcoes?.precos?.[servicoId], nome = veiculo || opcional
  if (!precos || !nome) return null
  const achado = (veiculo ? opcoes.veiculos : opcoes.opcionais)?.find((v) => v.nome === nome && precos[v.id] > 0)
  return achado ? { preco: Number(precos[achado.id]), lugares: veiculo ? achado.lugares || null : null } : null
}

/** Quantos veículos a venda leva: o que a pessoa marcou ou os que cabem todos. */
export const quantosVeiculos = (i) => (i.modo === 'veiculo' ? i.nv || Math.max(1, i.lugares ? Math.ceil(i.qty / i.lugares) : 1) : 0)
/** Total do item, com `preco` já em número: por veículo não multiplica pelas pessoas. */
export const totalDoItem = (i, preco) => Math.round((i.modo === 'veiculo' ? quantosVeiculos(i) : i.qty) * (preco || 0) * 100) / 100
/** Como o item vai para o servidor. */
export const quantidadeDoItem = (i) => (i.modo === 'veiculo' ? { qty: quantosVeiculos(i), pessoas: i.qty } : { qty: i.qty })

/** Valor com que o serviço entra na cesta (null = escolher o veículo ou combinar). */
export const valorInicial = (s) => ('pessoa' in s ? s.pessoa ?? (s.a_partir ? null : s.price) : s.price) ?? null

/** O que muda no item quando o veículo é escolhido. Valor digitado à mão não é trocado. */
export function aoEscolherVeiculo(item, escolha, opcoes) {
  const t = valorDoVeiculo(opcoes, item.service_id, escolha), novo = { veiculo: '', opcional: '', ...escolha, lugares: t?.lugares ?? null, nv: null }
  if (item.manual) return novo
  if (t) return { ...novo, modo: 'veiculo', valor: t.preco }
  return item.modo === 'veiculo' ? { ...novo, modo: 'pessoa', valor: item.pessoa ?? null } : novo
}
/** Troca entre cobrar por pessoa e por veículo, com o valor de tabela de cada um. */
export function aoTrocarModo(item, modo, opcoes) {
  const t = valorDoVeiculo(opcoes, item.service_id, item)
  return { modo, nv: null, manual: false, lugares: t?.lugares ?? null, valor: modo === 'veiculo' ? t?.preco ?? null : item.pessoa ?? null }
}
