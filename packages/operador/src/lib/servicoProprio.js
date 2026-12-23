// Serviço que a própria agência criou, pedido no site oficial: ela tem alguns
// minutos para aceitar antes de o pedido abrir para as outras (o servidor decide).
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
export function prioridade(ate, agora = Date.now()) {
  return new Date(ate) - agora > 0 ? `só você até ${hora(ate)}` : 'aberto para outras agências'
}
export const rotuloServicoProprio = (b) => (b.exclusivo ? 'Serviço seu · só você recebeu' : b.prioridade_ate && new Date(b.prioridade_ate) > new Date()
  ? `Serviço seu · só você recebeu até ${hora(b.prioridade_ate)}` : 'Serviço seu · já aberto para outras agências')
