// Identificadores só das cidades de atendimento ativas da agência. O legado
// sem seleção herda todas na criação e não altera cidades em uma edição.
export function regioesSelecionadas(ativas, pedidas, principal = null) {
  const cadastro = [...new Set(ativas || [])];
  const ids = pedidas === undefined ? cadastro : [...new Set(pedidas)];
  if (!ids.length) throw Object.assign(new Error('Selecione ao menos uma cidade de atendimento.'), {status:400,cliente:true});
  if (ids.some(id => !cadastro.includes(id))) throw Object.assign(new Error('Selecione somente cidades ativas de atendimento da sua agência.'), {status:403,cliente:true});
  const ordenadas = cadastro.filter(id=>ids.includes(id));
  return {region_id: principal && ordenadas.includes(principal) ? principal : ordenadas[0], region_ids: ordenadas};
}
export function regioesDoCadastro(linha) {
  return [...new Set([linha?.region_id, ...(linha?.region_ids || [])].filter(Boolean))];
}
