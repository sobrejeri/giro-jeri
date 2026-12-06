const bookingFields = 'id, user_id, booking_code, service_type, origin_text, destination_text, service_date, total_amount';

// A partial checkout may keep accepted legs after the customer cancels the
// others. An all-cancelled combo must not become payable.
export async function advanceBookingIfComboComplete(db, bookingId) {
  const { data: legs, error } = await db.from('booking_legs')
    .select('status_leg').eq('booking_id', bookingId);
  if (error) throw error;
  const relevant = (legs || []).filter(leg => leg.status_leg !== 'cancelled');
  if (!relevant.length || relevant.some(leg => leg.status_leg !== 'accepted')) return { advanced: false };

  // The DB trigger rechecks the legs on transition. Compare the current status
  // in the write itself so simultaneous acceptances cannot both notify and a
  // late acceptance cannot overwrite a cancelled/paid order.
  const { data: booking, error: updateError } = await db.from('bookings')
    .update({ status_commercial: 'awaiting_payment' })
    .eq('id', bookingId)
    .eq('status_commercial', 'awaiting_acceptance')
    .select(bookingFields)
    .maybeSingle();
  if (updateError) throw updateError;
  return booking ? { advanced: true, booking } : { advanced: false };
}
