// O catálogo de serviços da Turiva usa os estados das regiões ativas que a
// agência já salvou. Não cria preferências e não altera a cobertura.
export function regioesDoCatalogo(data) {
  const ids = new Set(Array.isArray(data?.minhas) ? data.minhas : [])
  const cidades = (Array.isArray(data?.regioes) ? data.regioes : []).filter(r => r.is_active === true && ids.has(r.id))
  const estados = [...new Set(cidades.map(r => r.state).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  return { cidades, estados }
}

// Filtro visual, nunca altera a cobertura nem as preferências de atendimento.
// A lista efetiva do servidor já considera locais personalizados pela agência.
const textoBusca = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
export function filtrarCatalogoPorCidade(lista, cidade = '', busca = '') {
  const termo = textoBusca(busca)
  return (lista || []).filter(s => (!cidade || (Array.isArray(s.regioes_exibicao) && s.regioes_exibicao.includes(cidade))) &&
    (!termo || textoBusca([s.name, s.origin_name, s.destination_name, s.categories?.name, s.transfers?.name, s.transfer?.name].filter(Boolean).join(' ')).includes(termo)))
}
