// O catálogo de serviços da Turiva usa os estados das regiões ativas que a
// agência já salvou. Não cria preferências e não altera a cobertura.
export function regioesDoCatalogo(data) {
  const ids = new Set(Array.isArray(data?.minhas) ? data.minhas : [])
  const cidades = (Array.isArray(data?.regioes) ? data.regioes : []).filter(r => r.is_active === true && ids.has(r.id))
  const estados = [...new Set(cidades.map(r => r.state).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  return { cidades, estados }
}
