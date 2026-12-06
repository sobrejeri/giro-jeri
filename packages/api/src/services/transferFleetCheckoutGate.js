// Only use authenticated, persisted booking data (never the request's
// service_type). Legacy reservations keep their existing payment path.
export async function checkTransferFleetCheckout(db, bookings, buyerId) {
  for (const b of bookings) {
    if (b.service_type !== 'transfer') continue
    let result
    try {
      result = await db.rpc('read_transfer_fleet_checkout_gate', {
        p_booking_id: b.id, p_buyer_id: buyerId,
      })
    } catch {
      result = null
    }
    const state = !result?.error && result?.data?.state
    if (state === 'unmanaged') continue
    if (state === 'not_found') return { status: 404, body: { error: 'Reserva não encontrada nesta conta.' } }
    if (state === 'hold_expired') return { status: 409, body: {
      code: 'TRANSFER_FLEET_HOLD_EXPIRED', error: 'O prazo para segurar o veículo venceu. Solicite outra cotação.',
    } }
    if (state === 'hold_active' || state === 'manual_review') {
      return { status: 409, body: {
        code: 'TRANSFER_FLEET_PAYMENT_UNAVAILABLE', error: 'Pagamento indisponível para esta cotação. Fale com a Turiva.',
      } }
    }
    return { status: 503, body: {
      code: 'TRANSFER_FLEET_CHECKOUT_UNAVAILABLE', error: 'Não foi possível confirmar a disponibilidade. Tente novamente.',
    } }
  }
  return null
}
