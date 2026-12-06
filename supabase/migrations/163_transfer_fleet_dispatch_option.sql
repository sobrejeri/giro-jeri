-- Draft operator handoff. The read is advisory; the write rechecks under locks.
CREATE FUNCTION public.read_transfer_fleet_dispatch_option(p_booking uuid,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  role_name text;
  selected jsonb;
BEGIN
  SELECT user_type::text INTO role_name FROM public.users WHERE id=p_actor AND is_active IS TRUE;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking AND service_type='transfer';
  IF NOT FOUND OR role_name IS NULL OR role_name NOT IN ('admin','operator')
    OR (role_name='operator' AND b.operator_id IS DISTINCT FROM p_actor)
  THEN RETURN '{"state":"not_eligible"}'; END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF NOT FOUND THEN RETURN '{"state":"legacy"}'; END IF;
  IF role_name<>'operator' OR a.operator_id IS DISTINCT FROM p_actor THEN RETURN '{"state":"manual_review"}'; END IF;
  IF a.assignment_id IS NOT NULL THEN RETURN '{"state":"already_dispatched"}'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.system_settings WHERE setting_key='transfer_fleet_dispatch_enabled' AND setting_value='true')
  THEN RETURN '{"state":"disabled"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.payment_status IS DISTINCT FROM 'approved'
  THEN RETURN '{"state":"payment_not_approved"}'; END IF;
  IF a.released_at IS NOT NULL OR lower(a.booked_during)<=clock_timestamp()
    OR (a.hold_expires_at IS NOT NULL AND a.hold_expires_at<=clock_timestamp())
    OR lower(a.booked_during) IS DISTINCT FROM ((b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza')
    OR b.booking_mode IS DISTINCT FROM 'private' OR b.status_operational IS NULL
    OR b.status_operational NOT IN ('awaiting_dispatch','assigned','confirmed')
    OR EXISTS(SELECT 1 FROM public.operational_assignments WHERE booking_id=b.id)
    OR (EXISTS(SELECT 1 FROM public.transfer_fleet_pix_windows WHERE booking_id=b.id)
        AND NOT EXISTS(SELECT 1 FROM public.transfer_fleet_pix_verifications WHERE booking_id=b.id AND state='verified_paid'))
  THEN RETURN '{"state":"manual_review"}'; END IF;
  SELECT jsonb_build_object('state','ready','driver_resource_id',d.id,'vehicle_resource_id',v.id,
      'driver_name',NULLIF(trim(u.full_name),''),'vehicle_plate',v.vehicle_plate,'seats',v.seats)
    INTO selected
    FROM public.transfer_fleet_resources d
    JOIN public.users u ON u.id=d.driver_user_id AND u.is_active
    JOIN public.transfer_fleet_resources v ON v.id=a.vehicle_id AND v.kind='vehicle' AND v.active
    WHERE d.id=a.driver_id AND d.kind='driver' AND d.active
      AND d.operator_id=p_actor AND v.operator_id=p_actor AND v.seats>=b.people_count
      AND EXISTS(SELECT 1 FROM public.transfer_fleet_availability WHERE resource_id=d.id AND available_during @> a.booked_during)
      AND EXISTS(SELECT 1 FROM public.transfer_fleet_availability WHERE resource_id=v.id AND available_during @> a.booked_during);
  RETURN COALESCE(selected,'{"state":"resource_unavailable"}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.read_transfer_fleet_dispatch_option(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_transfer_fleet_dispatch_option(uuid,uuid) TO service_role;
