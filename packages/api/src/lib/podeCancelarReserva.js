// Quem pode cancelar uma reserva: o Admin, o cliente dono e a agência que atende.
// Reserva ainda sem agência (na fila de aceite) não é de nenhuma delas.
export function podeCancelarReserva(usuario, reserva) {
  if (!usuario?.id || !reserva) return false
  if (usuario.user_type === 'admin' || reserva.user_id === usuario.id) return true
  return ['operator', 'agency'].includes(usuario.user_type) && reserva.operator_id === usuario.id
}
