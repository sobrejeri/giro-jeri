const meios = new Set(['pix_externo', 'cartao_externo_1x'])
const idOk = value => typeof value === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)

export function temDivisaoExterna(row) {
  // A porcentagem é a da reserva, e quem confere é o servidor: aqui, só que a conta fecha.
  return [row?.total, row?.sinal, row?.saldo].every(Number.isSafeInteger)
    && row.sinal > 0 && row.saldo >= 0 && row.sinal + row.saldo === row.total
}

/** "15%", "7,5%": quanto cada parte é do total. */
export const pctDoTotal = (parte, total) => `${(Math.round(parte / total * 1000) / 10).toLocaleString('pt-BR')}%`

export function corpoSinalExterno(row, { meio, referencia, atestado } = {}) {
  if (!idOk(row?.id) || !temDivisaoExterna(row) || atestado !== true) return null
  if (['elegivel','disponivel'].includes(row.estado) && meios.has(meio)) {
    return { acao: 'preparar', meio, valor_centavos: row.sinal, conferido: true }
  }
  if (row.estado !== 'pendente' || !meios.has(row.meio)) return null
  const recebido = typeof referencia === 'string' ? referencia.trim() : ''
  const ref = row.meio === 'cartao_externo_1x' && /^\d{6,12}$/.test(recebido)
    ? 'NSU:' + recebido : recebido
  if (row.meio === 'pix_externo' ? !/^E[0-9A-Za-z]{31}$/.test(ref) : !/^NSU:\d{6,12}$/.test(ref)) return null
  return { acao: 'confirmar', meio: row.meio, valor_centavos: row.sinal, referencia: ref, conferido: true }
}
