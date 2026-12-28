// O catálogo de serviços da Turiva usa os estados das regiões ativas que a
// agência já salvou. Não cria preferências e não altera a cobertura.
export function regioesDoCatalogo(data) {
  const ids = new Set(Array.isArray(data?.minhas) ? data.minhas : [])
  const cidades = (Array.isArray(data?.regioes) ? data.regioes : []).filter(r => r.is_active === true && ids.has(r.id))
  const estados = [...new Set(cidades.map(r => r.state).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  return { cidades, estados }
}

// A entrada normal mostra o catálogo disponível. Links antigos de criação e
// capítulos do manual que usam #passeios/#rotas etc. continuam abrindo a aba própria.
export function modoInicialCatalogo(hash, abas) {
  const aba = String(hash || '').replace(/^#/, '')
  return abas.includes(aba) ? 'proprio' : 'disponiveis'
}
