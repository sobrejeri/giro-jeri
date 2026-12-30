// Comissão de quem indica: paga nos dias 5 e 20, só de serviço concluído.
// O que foi concluído até a véspera entra no pagamento; no próprio dia, vai para o seguinte.
export const DIAS_PAGAMENTO = [5, 20]

const FUSO = 'America/Fortaleza'
export const diaLocal = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(d)
const soma = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
export const ehDiaDePagamento = (dia) => DIAS_PAGAMENTO.includes(Number(String(dia).slice(8, 10)))

/** Primeiro dia 5 ou 20 a partir de `dia` (AAAA-MM-DD), contando o próprio dia. */
export function pagamentoAPartirDe(dia) {
  let d = String(dia).slice(0, 10)
  while (!ehDiaDePagamento(d)) d = soma(d, 1)
  return d
}
/** Pagamento em que entra um serviço concluído neste dia. */
export const pagamentoDoConcluido = (dia) => pagamentoAPartirDe(soma(String(dia).slice(0, 10), 1))

const CAIU = ['cancelled', 'refunded', 'expired']
/**
 * Situação da comissão: 'paid' | 'cancelled' | 'aguardando' (serviço não concluído) |
 * 'liberada' (tem data) | 'pagar' (a data chegou).
 * `dia` é a data do pagamento; em 'aguardando', a previsão pela data do serviço.
 */
export function situacaoDaComissao(c, hoje = diaLocal()) {
  if (c.payout_status === 'paid' || c.payout_status === 'cancelled') return { situacao: c.payout_status, dia: null }
  const b = c.bookings || c.booking || {}
  if (b.status_operational === 'completed' && !CAIU.includes(b.status_commercial)) {
    const fim = b.completed_at ? diaLocal(new Date(b.completed_at)) : String(b.service_date || c.created_at || hoje).slice(0, 10)
    const dia = pagamentoDoConcluido(fim)
    return { situacao: dia <= hoje ? 'pagar' : 'liberada', dia }
  }
  const servico = String(b.service_date || '').slice(0, 10)
  return { situacao: 'aguardando', dia: servico >= hoje ? pagamentoDoConcluido(servico) : null }
}
