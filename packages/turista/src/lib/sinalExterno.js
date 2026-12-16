export function resolverSinalExterno(query) {
  if (query?.isError) return 'erro'
  if (!query?.isSuccess) return 'consultando'
  const { estado, total, sinal, saldo } = query.data || {}
  if (estado === 'indisponivel') return 'interno'
  if (!['pendente', 'confirmado'].includes(estado)) return 'erro'
  if (![total, sinal, saldo].every(n => Number.isSafeInteger(n) && n >= 0)
    || total <= 0 || sinal <= 0 || sinal + saldo !== total) return 'erro'
  return estado
}
