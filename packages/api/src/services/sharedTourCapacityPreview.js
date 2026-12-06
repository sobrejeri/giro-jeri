const id = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notice = { error: 'Consulta de lotação indisponível.' };
const invisible = { error: 'Solicitação não encontrada para esta operação.' };

export const sharedCapacityPreviewEnabled = (env = process.env) => env.TURIVA_SHARED_TOUR_CAPACITY_PREVIEW === 'true';

// Preview only: never holds a seat, accepts a booking, changes payment or sends a message.
export function createSharedTourCapacityPreview({ db, mayAccept, env = () => process.env, now = Date.now }) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!sharedCapacityPreviewEnabled(env())) return res.status(404).json(notice);
    const actor = req.user;
    if (!actor || !actor.is_active || !['operator','admin'].includes(actor.user_type) || !id.test(actor.id || ''))
      return res.status(403).json(invisible);
    if (!id.test(req.params.id || '')) return res.status(404).json(invisible);
    const review = reason => res.json({ state:'manual_review', reason });
    const stamp = now();
    try {
      const { data:b, error } = await db.from('bookings').select(
        'id, region_id, service_type, service_id, booking_mode, schedule_id, service_date, service_time, people_count, operator_id, status_commercial, payment_status, acceptance_expires_at, preferred_operator_id, priority_until'
      ).eq('id',req.params.id).eq('service_type','tour').eq('booking_mode','shared').maybeSingle();
      if (error) return res.status(503).json(notice);
      if (!b || b.status_commercial!=='awaiting_acceptance' || b.payment_status!=='pending'
        || (b.operator_id && b.operator_id!==actor.id && actor.user_type!=='admin')
        || (b.preferred_operator_id && b.preferred_operator_id!==actor.id && Date.parse(b.priority_until)>stamp)
        || (actor.user_type!=='admin' && (!Number.isFinite(Date.parse(b.acceptance_expires_at))
          || Date.parse(b.acceptance_expires_at)<=stamp || !(await mayAccept(db,actor.id,[b])))))
        return res.status(404).json(invisible);
      if (!b.region_id || !b.schedule_id || !b.service_date || !b.service_time
        || !Number.isInteger(b.people_count) || b.people_count<1 || b.people_count>200) return review('unregistered_departure');

      const departure = Date.parse(b.service_date+'T'+b.service_time.slice(0,8)+'-03:00');
      if (!Number.isFinite(departure) || departure<=stamp) return review('unregistered_departure');
      const { data:s, error:sError } = await db.from('tour_schedules')
        .select('tour_id, region_id, departure_time, active_weekdays, is_active, tours!inner(is_active)')
        .eq('id',b.schedule_id).eq('tour_id',b.service_id).maybeSingle();
      if (sError) return res.status(503).json(notice);
      if (!s || s.is_active!==true || s.tours?.is_active!==true || (s.region_id && s.region_id!==b.region_id)
        || s.departure_time!==b.service_time || !Array.isArray(s.active_weekdays) || !s.active_weekdays.includes(new Date(b.service_date+'T12:00:00Z').getUTCDay()))
        return review('unregistered_departure');

      const { data:a, error:aError } = await db.from('services_availability')
        .select('total_capacity, used_capacity, is_blocked').eq('service_type','tour').eq('service_id',b.service_id)
        .eq('region_id',b.region_id).eq('schedule_id',b.schedule_id).eq('avail_date',b.service_date)
        .eq('avail_time',b.service_time).maybeSingle();
      if (aError) return res.status(503).json(notice);
      if (!a) return review('unregistered_departure');
      if (a.is_blocked===true) return res.json({ state:'unavailable', reason:'blocked' });
      if (a.is_blocked!==false || !Number.isInteger(a.total_capacity) || !Number.isInteger(a.used_capacity)
        || a.total_capacity<0 || a.used_capacity<0 || a.used_capacity>a.total_capacity) return review('invalid_capacity');
      if (a.total_capacity-a.used_capacity < b.people_count) return res.json({ state:'unavailable', reason:'insufficient_capacity' });
      return res.json({ state:'registered_capacity' });
    } catch {
      return res.status(503).json(notice);
    }
  };
}
