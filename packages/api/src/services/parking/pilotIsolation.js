// This marker belongs to the server's stored reservation, never to request
// input or a feature flag. It keeps working after the pilot has been paused.
export const PARKING_PILOT_MARKER = 'r1-v1'
export const PARKING_PILOT_FIELD = 'turiva_private_pilot'

export const isPrivateParkingReservation = (reservation) =>
  reservation?.policy_snapshot?.[PARKING_PILOT_FIELD] === PARKING_PILOT_MARKER

export function onlyCommercialParking(query) {
  // Preserve legacy rows that don't have this JSON field at all.
  const path = 'policy_snapshot->>' + PARKING_PILOT_FIELD
  return query.or(path + '.is.null,' + path + '.neq.' + PARKING_PILOT_MARKER)
}

export function requireCommercialParkingPayment(reservation) {
  if (isPrivateParkingReservation(reservation)) {
    throw Object.assign(new Error('Piloto privado: pagamento real ainda não liberado.'), { status: 409 })
  }
}
