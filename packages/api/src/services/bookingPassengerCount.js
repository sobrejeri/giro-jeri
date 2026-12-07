// PostgreSQL bookings.people_count is integer. This bound is technical, not a fleet or sales cap.
export const MAX_STORED_PASSENGERS = 2_147_483_647;

export function enforceLegacyPassengerLimit(limit) {
  return (payload, ctx) => {
    const isSharedTour = payload.service_type === 'tour' && payload.booking_mode === 'shared';
    if (!isSharedTour && payload.people_count > limit) {
      ctx.addIssue({code:'custom', path:['people_count'], message:`Informe até ${limit} passageiros.`});
    }
  };
}
