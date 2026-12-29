// O aviso do WhatsApp traz o link do próprio pedido (/reservas?pedido=ID). Aqui se
// decide o que o painel abre para quem tocou nele: a mesma pessoa pode chegar antes
// de responder, depois de responder ou quando o pedido já não está mais com ela.
import { horarioCotacao } from './cotacaoHorario.mjs'

const lista = (raw) => (Array.isArray(raw) ? raw : raw?.data || [])
// Cotação aceita vira reserva: a reserva guarda o id dela em service_id.
const eh = (b, id) => b?.id === id || b?.booking_id === id || b?.service_id === id

export function situacaoDoPedido(id, { bookings, translados, passeios, reservas = [], canceladas = [], agora = new Date() } = {}) {
  if (!id) return null
  if ((bookings?.pending || []).some((b) => b.id === id || b.booking_id === id)) return { tipo: 'aceitar' }
  const cotacao = [...lista(translados), ...lista(passeios)].find((q) => q.id === id)
  if (cotacao?.status === 'pending_quote' && !cotacao.proposta_whatsapp && horarioCotacao(cotacao, agora) === 'futuro') return { tipo: 'cotar' }
  const minha = [...(bookings?.mine || []), ...reservas].find((b) => eh(b, id))
  if (minha) return { tipo: 'minha', codigo: minha.booking_code, aba: minha.status_operational === 'completed' ? 'done' : 'active' }
  const cancelada = canceladas.find((b) => eh(b, id))
  if (cancelada) return { tipo: 'minha', codigo: cancelada.booking_code, aba: 'cancelled' }
  if (cotacao && (cotacao.status === 'quoted' || cotacao.proposta_whatsapp)) return { tipo: 'respondida' }
  const colega = (bookings?.colegas || []).find((b) => eh(b, id))
  if (colega) return { tipo: 'colega', nome: colega.vendedor?.nome || null }
  return { tipo: 'fora' }
}

export function avisoDoPedido(s) {
  if (s?.tipo === 'respondida') return { titulo: 'Valor já enviado', texto: 'O valor deste pedido já foi enviado. Agora é o cliente quem decide: você recebe um aviso quando ele aceitar e pagar.' }
  if (s?.tipo === 'colega') return { titulo: 'Já está sendo atendido', texto: `${s.nome || 'Outra pessoa da agência'} pegou este pedido primeiro e está cuidando dele.` }
  if (s?.tipo === 'fora') return { titulo: 'Este pedido não está mais disponível', texto: 'Alguém pode ter respondido antes, o cliente pode ter desistido ou o prazo terminou. Os próximos pedidos chegam aqui e no seu WhatsApp.' }
  return null
}
