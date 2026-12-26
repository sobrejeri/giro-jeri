// Projeção somente de leitura. Chamar APÓS autorizar cada reserva.
// Nunca entrega comprovante, operador, meio ou referência bancária ao turista.
export async function anexarDevolucaoCliente(db, reservas) {
  const canceladas = new Map(reservas.filter(b =>
    b.status_commercial === 'cancelled' || b.status_operational === 'cancelled'
  ).map(b => [b.id, b]))
  if (!canceladas.size) return
  const { data, error } = await db.from('turiva_reembolsos_manuais')
    .select('booking_id,valor_centavos,teto_centavos,data_reembolso')
    .in('booking_id', [...canceladas.keys()])
    .order('data_reembolso', { ascending: true })
  if (error) throw error
  const porReserva = new Map()
  for (const r of data || []) {
    if (!canceladas.has(r.booking_id)) continue
    const valor = Number(r.valor_centavos), teto = Number(r.teto_centavos)
    if (!Number.isSafeInteger(valor) || valor <= 0 || !Number.isSafeInteger(teto) || teto < valor) continue
    const total = porReserva.get(r.booking_id) || { valor: 0, teto: 0, registros: [] }
    total.valor += valor
    total.teto = Math.max(total.teto, teto)
    total.registros.push({ valor_centavos: valor, data: r.data_reembolso })
    porReserva.set(r.booking_id, total)
  }
  for (const [id, b] of canceladas) {
    const r = porReserva.get(id)
    if (r) {
      b.devolucao = {
        estado: r.valor === r.teto ? 'integral' : 'parcial',
        valor_centavos: r.valor,
        registros: r.registros,
      }
    } else if (b.payment_status === 'approved' ||
      (b.payments || []).some(p => p.status === 'approved' && p.paid_at)) {
      // A reserva foi cancelada após receber dinheiro; isso NÃO garante devolução.
      b.devolucao = { estado: 'em_analise' }
    }
  }
}
