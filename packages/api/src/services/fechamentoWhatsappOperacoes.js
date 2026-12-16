// Lê só o vínculo e o saldo, depois do filtro de acesso da reserva.
export async function fecharWhatsappOperacoes(db, bookings) {
  const ids = [...new Set(bookings.filter((b) => b.source_channel === 'whatsapp').map((b) => b.id))]
  const byId = new Map()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from('turiva_fechamentos_whatsapp')
      .select('booking_id, saldo_centavos, saldo_recebido_em').in('booking_id', ids.slice(i, i + 100))
    if (error && ['42P01', 'PGRST205'].includes(error.code)) return new Map()
    if (error) throw error
    for (const row of data || []) byId.set(row.booking_id, {
      saldo_centavos: row.saldo_centavos, saldo_recebido: Boolean(row.saldo_recebido_em),
    })
  }
  return byId
}

export function dadosDespachoWhatsapp(body, papel) {
  const nome = typeof body.driver_name === 'string' ? body.driver_name.trim() : ''
  const fone = typeof body.driver_phone === 'string' ? body.driver_phone.trim() : ''
  const veiculo = typeof body.real_vehicle_text === 'string' ? body.real_vehicle_text.trim() : ''
  const n = fone.replace(/\D/g, '').length
  if (nome.length < 3 || nome.length > 160 || n < 10 || n > 15 || fone.length > 40 ||
      (papel !== 'guide' && !veiculo) || veiculo.length > 200) return null
  return { driver_name: nome, driver_phone: fone, real_vehicle_text: veiculo || null,
    driver_document: null, driver_pix_key: null, driver_pix_key_type: null, driver_payout_amount: null }
}
