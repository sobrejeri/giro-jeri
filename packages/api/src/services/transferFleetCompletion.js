const unavailable = new Set(['PGRST202', '42883']);

export async function managedTransferComplete(db, bookingId, operatorId, pin) {
  const { data, error } = await db.rpc('complete_private_transfer_operation', {
    p_booking_id: bookingId, p_operator_id: operatorId, p_pin: pin,
  });
  if (unavailable.has(error?.code)) return 'not_managed';
  if (error || typeof data !== 'string') throw new Error('Managed transfer completion could not be verified.');
  return data;
}

export async function managedTransferOwnerPin(db, bookingId, userId) {
  try {
    const { data, error } = await db.rpc('read_private_transfer_operation_pin', {
      p_booking_id: bookingId, p_buyer_id: userId,
    });
    if (unavailable.has(error?.code) || (!error && data?.state === 'not_managed')) return { legacy: true };
    if (!error && data?.state === 'active' && typeof data.pin === 'string' && /^\d{4}$/.test(data.pin)) {
      return { pin: data.pin };
    }
  } catch { /* Never reopen the PIN on an unresolved managed lookup. */ }
  return {};
}

export const fleetCompletionErrors = {
  pin_required: [422, 'Informe o PIN que aparece no app do cliente.'],
  pin_mismatch: [422, 'PIN incorreto. Confirme o código com o cliente.'],
  pin_locked: [409, 'A conferência do PIN foi bloqueada. Encaminhe à equipe operacional.'],
  not_started: [409, 'Inicie o transfer antes de confirmar a conclusão.'],
  not_eligible: [409, 'Esta reserva não está disponível para conclusão.'],
};
