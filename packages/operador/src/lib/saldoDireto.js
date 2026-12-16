// No sinal com saldo presencial, o cliente paga o motorista diretamente.
// Respeite repasses já cadastrados e o fluxo separado da frota gerenciada.
export function saldoDireto(booking, role) {
  if (booking?.fechamento_whatsapp) return true
  const assignment = booking?.operational_assignments?.[0]
  return booking?.payment_model === 'deposit' &&
    !booking.private_fleet_dispatch &&
    (role || assignment?.executor_role || 'driver') === 'driver' &&
    !(Number(assignment?.driver_payout_amount) > 0)
}
