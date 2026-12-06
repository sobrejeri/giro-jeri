import { isHomologationBooking } from './homologationBookings.js';

const outcomes = {
  capacity_exceeded: 'Sem vaga para este grupo nesta saída.',
  manual_review: 'Solicitação encaminhada para revisão.',
  unavailable: 'Esta saída está indisponível.',
};

export function canAcceptPrivateSharedTour(id, actor, config = process.env) {
  return isHomologationBooking(id, config) && isHomologationBooking(id, {
    TURIVA_HOMOLOGATION_BOOKING_IDS: config.TURIVA_SHARED_TOUR_HOMOLOGATION_BOOKING_IDS,
  }) && config.TURIVA_SHARED_TOUR_HOMOLOGATION === 'true'
    && actor?.user_type === 'operator' && actor.is_active === true
    && (config.TURIVA_SHARED_TOUR_HOMOLOGATION_PAIRS || '').split(',')
      .some(pair => pair.trim().toLowerCase() === `${id.toLowerCase()}:${actor.id.toLowerCase()}`);
}

export function createPrivateSharedTourAcceptance({ accept, env = () => process.env }) {
  return async (req, res, next) => {
    const config = env();
    const id = req.params.id?.toLowerCase();
    if (!isHomologationBooking(id, {
      TURIVA_HOMOLOGATION_BOOKING_IDS: config.TURIVA_SHARED_TOUR_HOMOLOGATION_BOOKING_IDS,
    })) return next();
    // A designated fixture never falls back to ordinary acceptance.
    res.set('Cache-Control', 'private, no-store');
    const actor = req.user;
    if (!canAcceptPrivateSharedTour(id, actor, config)) {
      return res.status(404).json({ error: 'Solicitação fora desta sessão.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length) {
      return res.status(400).json({ error: 'O aceite não recebe valores ou dados de pagamento.' });
    }
    try {
      const result = await accept(id, actor.id);
      if (['accepted','already_accepted'].includes(result?.state) && result?.booking?.id === id) {
        return res.json({ ok: true, booking: result.booking });
      }
      if (Object.hasOwn(outcomes, result?.state)) {
        return res.status(409).json({ error: outcomes[result.state] });
      }
    } catch {
      // A missing DB routine or ambiguous result must never invoke a legacy
      // write, issue a charge, or send a notification.
    }
    return res.status(503).json({ error: 'Aceite de homologação indisponível.' });
  };
}

export function createPrivateSharedTourRpcAcceptance({ db, env }) {
  return createPrivateSharedTourAcceptance({
    env,
    async accept(bookingId, operatorId) {
      const { data, error } = await db.rpc('accept_private_shared_tour_homologation', {
        p_booking_id: bookingId, p_operator_id: operatorId,
      });
      if (error) throw error;
      return data;
    },
  });
}
