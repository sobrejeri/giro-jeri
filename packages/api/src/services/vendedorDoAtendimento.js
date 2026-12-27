/**
 * Quem assina o atendimento de uma reserva ou cotação, para as mensagens e a OS:
 * { id, nome, phone, agencia }, ou null quando é a própria agência (ou quando a
 * tabela dos vendedores ainda não existe). Lê só do `db` recebido.
 */
export async function vendedorDoAtendimento(db, { bookingId, tipo, quoteId }) {
  const { data: elo } = bookingId ? await db.from('reserva_vendedor').select('seller_id, operator_id').eq('booking_id', bookingId).maybeSingle()
    : await db.from('cotacao_vendedor').select('seller_id, operator_id').eq('tipo', tipo).eq('quote_id', quoteId).maybeSingle();
  if (!elo?.seller_id) return null;
  const { data: us } = await db.from('users').select('id, full_name, phone').in('id', [elo.seller_id, elo.operator_id]);
  const v = (us || []).find((u) => u.id === elo.seller_id), ag = (us || []).find((u) => u.id === elo.operator_id);
  return v && ag ? { id: v.id, nome: v.full_name, phone: v.phone || null, agencia: ag.full_name } : null;
}
