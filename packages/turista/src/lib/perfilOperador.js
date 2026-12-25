// Vitrine do perfil da agência no app. A API do perfil diz QUAIS serviços ela
// atende; o cartão e o carrinho precisam do cadastro completo (modo vendido,
// preço, sob cotação, horários), que vem da lista de passeios do app.

/** Troca o resumo do perfil pelo cadastro completo, mantendo a ordem dele. */
export function comCadastro(services, catalogo) {
  const lista = Array.isArray(catalogo) ? catalogo : (catalogo?.data || catalogo?.tours || [])
  const porId = new Map(lista.map((t) => [t.id, t]))
  return (services || []).map((s) => (porId.has(s.id) ? { ...porId.get(s.id), featured: s.featured, completo: true } : { ...s, completo: false }))
}

/** Seções da vitrine: destaques, os criados pela agência e um carrossel por
    categoria. Cada serviço aparece uma vez só. */
export function secoesDoPerfil(servicos, nome) {
  const destaques = servicos.filter((s) => s.featured)
  const dela = servicos.filter((s) => !s.featured && (s.agencia || s.own))
  const categorias = new Map()
  for (const s of servicos) {
    if (s.featured || s.agencia || s.own) continue
    const c = s.categories || s.categorias?.[0]
    const chave = c?.id || ''
    if (!categorias.has(chave)) categorias.set(chave, { id: chave || 'outros', titulo: c?.name || 'Outros passeios', ordem: chave ? (c.sort_order ?? 999) : Infinity, itens: [] })
    categorias.get(chave).itens.push(s)
  }
  return [
    { id: 'destaques', titulo: 'Destaques', itens: destaques },
    { id: 'da-agencia', titulo: `Só com ${nome}`, itens: dela },
    ...[...categorias.values()].sort((a, b) => (a.ordem === b.ordem ? 0 : a.ordem - b.ordem)),
  ].filter((s) => s.itens.length)
}
