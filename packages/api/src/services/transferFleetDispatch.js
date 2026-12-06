const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const conflicts = {
  payment_not_approved: 'Aguardando pagamento aprovado para despachar.',
  resource_unavailable: 'Motorista ou veículo indisponível.',
  capacity_exceeded: 'Veículo sem capacidade para este grupo.',
  schedule_conflict: 'O motorista ou o veículo já está ocupado nesse horário.',
  manual_review: 'Este despacho exige revisão da operação.',
};
const disabled = { error: 'Despacho pela agenda indisponível.' };
const unavailable = { error: 'Não foi possível despachar pela agenda agora.' };

export function createTransferFleetDispatch({ db, env = () => process.env }) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (env().TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED !== 'true') return res.status(404).json(disabled);
    if (req.user?.user_type !== 'operator' || !idPattern.test(req.user.id || '')) {
      return res.status(403).json({ error: 'Despacho reservado ao operador da reserva.' });
    }
    const body = req.body;
    const driver = body?.driver_resource_id;
    const vehicle = body?.vehicle_resource_id;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2
      || ![req.params.id, driver, vehicle].every(x => typeof x === 'string' && idPattern.test(x)) || driver === vehicle
    ) return res.status(400).json({ error: 'Selecione motorista e veículo cadastrados.' });
    try {
      const { data, error } = await db.rpc('dispatch_private_transfer_operation', {
        p_booking_id: req.params.id, p_operator_id: req.user.id, p_driver_id: driver, p_vehicle_id: vehicle,
      });
      if (error?.code === 'P0001' && error.message === 'transfer_fleet_recheck_required')
        return res.status(409).json({ state: 'manual_review', error: conflicts.manual_review });
      if (error) return res.status(503).json(unavailable);
      if (data === 'disabled') return res.status(404).json(disabled);
      if (data === 'not_eligible') return res.status(404).json({ error: 'Reserva não encontrada para este operador.' });
      if (data === 'dispatched' || data === 'already_dispatched')
        return res.json({ state: data, service_order_sent: false });
      if (typeof data === 'string' && Object.hasOwn(conflicts, data))
        return res.status(409).json({ state: data, error: conflicts[data] });
      return res.status(503).json(unavailable);
    } catch {
      return res.status(503).json(unavailable);
    }
  };
}

const optionStates = new Set(['legacy', 'already_dispatched', 'disabled', 'payment_not_approved', 'manual_review', 'resource_unavailable']);

export function createTransferFleetDispatchOption({ db, env = () => process.env }) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!['operator', 'admin'].includes(req.user?.user_type) || !idPattern.test(req.user.id || '')) {
      return res.status(403).json({ error: 'Consulta reservada à operação da reserva.' });
    }
    if (!idPattern.test(req.params.id || '')) return res.status(400).json({ error: 'Reserva inválida.' });
    try {
      const { data, error } = await db.rpc('read_private_transfer_operation_option', {
        p_booking: req.params.id, p_actor: req.user.id,
      });
      if (error || !data) return res.status(503).json(unavailable);
      if (data.state === 'not_eligible') return res.status(404).json({ error: 'Reserva não encontrada para esta operação.' });
      if (optionStates.has(data.state)) return res.json({ state: data.state });
      if (data.state !== 'ready' || ![data.driver_resource_id, data.vehicle_resource_id].every(x => typeof x === 'string' && idPattern.test(x)))
        return res.status(503).json(unavailable);
      if (env().TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED !== 'true') return res.json({ state: 'disabled' });
      return res.json({
        state: 'ready', driver_resource_id: data.driver_resource_id, vehicle_resource_id: data.vehicle_resource_id,
        driver_name: data.driver_name, vehicle_plate: data.vehicle_plate, seats: data.seats,
      });
    } catch {
      return res.status(503).json(unavailable);
    }
  };
}
