// ── Status da reserva, para o cliente ───────────────────────────────────────
//
// UMA fonte de verdade, usada pela lista (Bookings.jsx) e pelo detalhe
// (BookingDetail.jsx). Antes eram duas cópias da mesma regra, e elas
// divergiram: a lista não tratava `payment_failed` e caía numa regra que
// declara "Confirmado" olhando só o estado OPERACIONAL.
//
// O resultado apareceu em produção: uma reserva com pagamento RECUSADO
// aparecia como "Confirmado · Total pago" na lista e "Aguardando pagamento"
// no detalhe. A tela mais visível era a que mentia — e um cliente que acredita
// nela aparece para o passeio sem ter pago.
//
// A regra que não pode ser quebrada: nada é "confirmado" sem que o comercial
// diga 'paid'. O estado operacional descreve o que o operador está fazendo,
// não se o dinheiro entrou.

const CUIDANDO = ['assigned', 'awaiting_dispatch', 'confirmed', 'en_route', 'dispatched']

// Estados comerciais em que o dinheiro AINDA NÃO entrou. Enquanto a reserva
// estiver num deles, nenhum estado operacional pode promovê-la a confirmada.
const SEM_PAGAMENTO = ['awaiting_acceptance', 'awaiting_payment', 'payment_failed']

export function resolveStatusReserva(b) {
  if (!b) return 'waiting_acceptance'
  const c = b.status_commercial
  const o = b.status_operational

  if (c === 'cancelled' || o === 'cancelled') return 'cancelled'
  if (c === 'expired'   || o === 'expired')   return 'expired'
  if (o === 'completed')                      return 'completed'
  if (o === 'in_progress')                    return 'in_progress'

  // Fluxo solicitar → aceitar → pagar.
  if (c === 'awaiting_acceptance') return 'waiting_acceptance'
  // `payment_failed` ANDA JUNTO com `awaiting_payment`: nos dois o cliente
  // ainda precisa pagar. Deixá-lo de fora foi o que produziu o "Confirmado"
  // numa reserva recusada.
  if (c === 'awaiting_payment' || c === 'payment_failed') return 'waiting_payment'

  // Pago: confirmado quando o operador já está cuidando; senão, ainda espera
  // alguém aceitar (fluxo antigo, em que o pagamento vinha primeiro).
  if (c === 'paid') return CUIDANDO.includes(o) ? 'confirmed' : 'waiting_acceptance'

  // Fluxo antigo sem estado comercial reconhecido: o operacional pode indicar
  // que a reserva está andando — mas NUNCA quando o comercial diz que falta
  // pagar. Sem esta guarda, "o operador aceitou" virava "está confirmado".
  if (CUIDANDO.includes(o) && !SEM_PAGAMENTO.includes(c)) return 'confirmed'

  return 'waiting_payment'
}

// Pagou o sinal e ainda falta o saldo presencial: dizer "Total pago" fazia o
// cliente chegar ao embarque achando que não devia nada. A corrida só é concluída
// depois do saldo registrado, então na concluída o total está pago mesmo.
export function sinalEmAberto(booking) {
  if (booking?.status_commercial !== 'paid' || booking.payment_model !== 'deposit') return false
  if (booking.saldo_whatsapp?.saldo_recebido) return false
  // Loja que pede o valor completo: não sobra saldo para o embarque.
  if (booking.sinal?.saldo_centavos === 0) return false
  return booking.status_operational !== 'completed'
}

// O rótulo do valor só pode dizer "pago" quando de fato foi pago.
//
// Decidir isso pelo status DERIVADO não bastava: `in_progress` e `completed`
// vêm do estado OPERACIONAL e passam na frente de qualquer verificação de
// dinheiro. Uma reserva com pagamento recusado que o operador já tivesse
// iniciado aparecia como "Total pago" — a mesma mentira que a correção
// anterior tirou do "Confirmado", sobrevivendo nestes dois estados.
//
// Quem responde "entrou dinheiro?" é o comercial, e só ele. Sem a reserva em
// mãos, o rótulo neutro: melhor não afirmar do que afirmar errado.
export function rotuloDoTotal(status, booking) {
  if (!booking) return 'Total'
  if (booking.saldo_whatsapp?.saldo_centavos > 0 && !booking.saldo_whatsapp.saldo_recebido) return 'Total da reserva'
  if (sinalEmAberto(booking)) return 'Total da reserva'
  return booking.status_commercial === 'paid' ? 'Total pago' : 'Total'
}

const hojeFortaleza = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(new Date())
/**
 * Já dá para avaliar? Reserva paga e serviço realizado: concluído pelo operador,
 * ou com o dia já passado (nem todo operador marca "concluir"). O próprio dia não
 * conta — o convite aparecia de manhã para um passeio da tarde — e "hoje" é o de
 * Fortaleza: em UTC, às 21h, o passeio de amanhã já valia como realizado.
 */
export function podeAvaliarServico(b, hoje = hojeFortaleza()) {
  if (b?.status_commercial !== 'paid') return false
  return b.status_operational === 'completed' || (!!b.service_date && b.service_date < hoje)
}
