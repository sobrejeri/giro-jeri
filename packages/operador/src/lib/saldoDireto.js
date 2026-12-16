// No sinal com saldo presencial, o cliente paga o motorista diretamente.
// Respeite repasses já cadastrados e o fluxo separado da frota gerenciada.
export function saldoDireto(booking, role) {
  const assignment = booking?.operational_assignments?.[0]
  if (booking?.fechamento_whatsapp === true) return true
  return booking?.payment_model === 'deposit' &&
    !booking.private_fleet_dispatch &&
    (role || assignment?.executor_role || 'driver') === 'driver' &&
    !(Number(assignment?.driver_payout_amount) > 0)
}
