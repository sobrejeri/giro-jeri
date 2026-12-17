// Este piloto já pago fica no histórico de Minhas Reservas, sem alterar
// o estado financeiro nem a classificação de estacionamentos reais.
export function pilotoEstacionamentoNoHistorico(reserva, agora = Date.now()) {
  if (reserva?.id !== '87b0f706-354a-4b4b-a768-2da56d60ddd9' ||
      reserva.code !== 'PKPILOTOR1' || reserva.status !== 'confirmed' ||
      reserva.payment_status !== 'paid') return false
  const fim = Date.parse(reserva.end_at || '')
  return Number.isFinite(fim) && fim <= agora
}

export function reservasEstacionamentoDaAba(reservas, tab, agora = Date.now()) {
  if (tab !== 'todos' && tab !== 'ativos') return []
  return reservas.filter(reserva =>
    !['completed', 'cancelled', 'rejected', 'expired_no_answer', 'expired_no_payment'].includes(reserva.status) &&
    (tab === 'todos' || !pilotoEstacionamentoNoHistorico(reserva, agora)))
}
