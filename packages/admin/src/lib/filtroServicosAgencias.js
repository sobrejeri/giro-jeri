// A autoria é identificada pelo ID da agência, nunca pelo nome exibido.
export const SEM_AGENCIA = 'sem-agencia-identificada'
export const idAgenciaCriadora = servico => servico.agency?.id || SEM_AGENCIA

export function agenciasCriadoras(servicos) {
  const porId = new Map()
  for (const s of servicos) {
    const id = idAgenciaCriadora(s)
    porId.set(id, { id, nome: s.agency?.full_name?.trim() || (id === SEM_AGENCIA ? 'Agência não identificada' : 'Agência') })
  }
  const lista = [...porId.values()]
  const contagem = new Map()
  for (const { nome } of lista) contagem.set(nome, (contagem.get(nome) || 0) + 1)
  return lista.map(a => ({ ...a, rotulo: contagem.get(a.nome) > 1 ? a.nome + ' · ' + a.id.slice(0, 8) : a.nome }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
}

export const filtrarPorAgencia = (servicos, agenciaId) => agenciaId
  ? servicos.filter(s => idAgenciaCriadora(s) === agenciaId)
  : servicos
