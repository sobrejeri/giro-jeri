// Serviço que a própria agência criou, ou que ela vende pelo menor valor, pedido no site
// oficial: ela tem alguns minutos para aceitar antes de o pedido abrir para as outras (o
// servidor decide). No empate de menor valor, as empatadas recebem juntas.
export const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
export function prioridade(ate, agora = Date.now(), empate = false) {
  if (!(new Date(ate) - agora > 0)) return 'aberto para outras agências'
  return empate ? 'preço empatado: quem aceitar primeiro atende' : `só a sua agência até ${hora(ate)}`
}
export const temPrioridade = (b) => !!(b?.servico_proprio || b?.menor_valor)
export function rotuloServicoProprio(b) {
  const motivo = b.menor_valor && !b.servico_proprio ? 'Você tem o menor preço' : 'Serviço da sua agência'
  if (b.exclusivo) return motivo + ' · só ela recebeu'
  if (b.empate && b.prioridade_ate && new Date(b.prioridade_ate) > new Date()) return 'Menor preço, empatado com outra agência · quem aceitar primeiro atende'
  return b.prioridade_ate && new Date(b.prioridade_ate) > new Date() ? `${motivo} · só ${b.menor_valor && !b.servico_proprio ? 'você' : 'ela'} recebeu até ${hora(b.prioridade_ate)}` : motivo + ' · já aberto para outras'
}
