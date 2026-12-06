-- Default off. No authorization rows, settings or operational records created.
BEGIN;
CREATE TABLE public.private_transfer_operation_scope (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE RESTRICT,
  operator_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  driver_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id) ON DELETE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id) ON DELETE RESTRICT,
  authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  enabled_until timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (operator_id <> buyer_id AND driver_id <> vehicle_id),
  CHECK (isfinite(authorized_at) AND isfinite(enabled_until) AND enabled_until > authorized_at
    AND enabled_until <= authorized_at+interval '2 hours')
);
ALTER TABLE public.private_transfer_operation_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_transfer_operation_scope FROM PUBLIC,anon,authenticated,service_role;

-- This helper is callable only by its owner. Sharing the setting and scope rows
-- serializes pause/revocation against operations already in flight.
CREATE FUNCTION public.active_private_transfer_operation(p_booking uuid, p_actor uuid, p_is_buyer boolean)
RETURNS public.private_transfer_operation_scope
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE x public.private_transfer_operation_scope%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.system_settings WHERE setting_key='private_transfer_operation_enabled'
    AND setting_value='true' FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT sc.* INTO x FROM public.private_transfer_operation_scope sc
    JOIN public.bookings b ON b.id=sc.booking_id
    JOIN public.users o ON o.id=sc.operator_id AND o.is_active AND o.user_type='operator'
    JOIN public.users t ON t.id=sc.buyer_id AND t.is_active AND t.user_type='tourist'
    WHERE sc.booking_id=p_booking
      AND CASE WHEN p_is_buyer THEN sc.buyer_id=p_actor ELSE sc.operator_id=p_actor END
      AND b.user_id=sc.buyer_id AND b.operator_id=sc.operator_id
      AND b.service_type='transfer' AND b.booking_mode='private' AND b.order_group_id IS NULL
      AND sc.revoked_at IS NULL AND sc.authorized_at<=clock_timestamp() AND sc.enabled_until>clock_timestamp()
      AND NOT EXISTS(SELECT 1 FROM public.transfer_private_pix_pilot p WHERE p.booking_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM public.transfer_fleet_pix_windows w WHERE w.booking_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM public.transfer_fleet_pix_verifications v WHERE v.booking_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM public.payments p WHERE p.booking_id=b.id)
    FOR SHARE OF sc;
  RETURN x;
END $$;
REVOKE ALL ON FUNCTION public.active_private_transfer_operation(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.start_private_transfer_operation(p_booking uuid, p_actor uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE x public.private_transfer_operation_scope%ROWTYPE;
BEGIN
  x:=public.active_private_transfer_operation(p_booking,p_actor,false);
  IF x.booking_id IS NULL THEN RETURN 'not_eligible'; END IF;
  UPDATE public.bookings b SET status_operational='in_progress'
    WHERE b.id=x.booking_id AND b.operator_id=x.operator_id AND b.user_id=x.buyer_id
      AND b.status_commercial='paid' AND b.payment_status='approved'
      AND b.status_operational IN ('assigned','en_route','in_progress')
      AND EXISTS (SELECT 1 FROM public.transfer_fleet_allocations a
        WHERE a.booking_id=b.id AND a.operator_id=x.operator_id AND a.driver_id=x.driver_id AND a.vehicle_id=x.vehicle_id
          AND a.assignment_id IS NOT NULL AND a.released_at IS NULL);
  IF NOT FOUND THEN RETURN 'not_ready'; END IF;
  RETURN 'started';
END $$;
REVOKE ALL ON FUNCTION public.start_private_transfer_operation(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.start_private_transfer_operation(uuid,uuid) TO service_role;

CREATE FUNCTION public.dispatch_private_transfer_operation(
  p_booking_id uuid, p_operator_id uuid, p_driver_id uuid, p_vehicle_id uuid
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp
AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  driver_user uuid;
  plate text;
  assigned uuid;
  state text;
  x public.private_transfer_operation_scope%ROWTYPE;
BEGIN
  x:=public.active_private_transfer_operation(p_booking_id,p_operator_id,false);
  IF x.booking_id IS NULL OR p_driver_id IS DISTINCT FROM x.driver_id OR p_vehicle_id IS DISTINCT FROM x.vehicle_id
  THEN RETURN 'not_eligible'; END IF;

  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR p_operator_id IS NULL OR b.operator_id IS DISTINCT FROM p_operator_id
    OR b.user_id IS DISTINCT FROM x.buyer_id
    OR b.service_type IS DISTINCT FROM 'transfer' OR b.booking_mode IS DISTINCT FROM 'private'
    OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_operator_id AND is_active IS TRUE AND user_type='operator')
  THEN RETURN 'not_eligible'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.payment_status IS DISTINCT FROM 'approved'
  THEN RETURN 'payment_not_approved'; END IF;

  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF; -- no freshly selected pair may be created here
  IF a.assignment_id IS NOT NULL THEN
    IF a.released_at IS NULL AND a.operator_id=p_operator_id AND a.driver_id=p_driver_id AND a.vehicle_id=p_vehicle_id
    THEN RETURN 'already_dispatched'; END IF;
    RETURN 'manual_review';
  END IF;
  IF b.status_operational IS NULL OR b.status_operational NOT IN ('awaiting_dispatch','assigned','confirmed')
    OR EXISTS(SELECT 1 FROM public.operational_assignments WHERE booking_id=b.id)
  THEN RETURN 'manual_review'; END IF;

  state := public.reserve_paid_transfer_fleet(b.id,p_operator_id,p_driver_id,p_vehicle_id);
  IF state IS NULL OR state NOT IN ('reserved','already_reserved') THEN RETURN COALESCE(state,'manual_review'); END IF;

  -- Previously held slots must still be current at the point of dispatch.
  -- reserve_paid_transfer_fleet serializes fresh allocations with resource locks.
  PERFORM id FROM public.transfer_fleet_resources WHERE id IN (p_driver_id,p_vehicle_id) ORDER BY id FOR UPDATE;
  SELECT driver_user_id INTO driver_user FROM public.transfer_fleet_resources
    WHERE id=p_driver_id AND kind='driver' AND active AND operator_id=p_operator_id;
  SELECT vehicle_plate INTO plate FROM public.transfer_fleet_resources
    WHERE id=p_vehicle_id AND kind='vehicle' AND active AND operator_id=p_operator_id;
  SELECT * INTO STRICT a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF driver_user IS NULL OR plate IS NULL OR a.released_at IS NOT NULL OR lower(a.booked_during)<=clock_timestamp()
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=driver_user AND is_active IS TRUE)
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_resources WHERE id=p_vehicle_id AND seats>=b.people_count)
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_availability WHERE resource_id=p_driver_id AND available_during @> a.booked_during)
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_availability WHERE resource_id=p_vehicle_id AND available_during @> a.booked_during)
  THEN
    -- An exception intentionally rolls back a just-created allocation as well.
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='transfer_fleet_recheck_required';
  END IF;

  INSERT INTO public.operational_assignments
    (booking_id,assigned_operator_user_id,assigned_driver_user_id,real_vehicle_text,assignment_status)
  VALUES (b.id,p_operator_id,driver_user,plate,'assigned') RETURNING id INTO assigned;
  UPDATE public.transfer_fleet_allocations SET assignment_id=assigned WHERE booking_id=b.id;
  UPDATE public.bookings SET status_operational='assigned' WHERE id=b.id;
  RETURN 'dispatched';
END $$;
REVOKE ALL ON FUNCTION public.dispatch_private_transfer_operation(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_private_transfer_operation(uuid,uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.read_private_transfer_operation_option(p_booking uuid,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  x public.private_transfer_operation_scope%ROWTYPE;
  selected jsonb;
BEGIN
  x:=public.active_private_transfer_operation(p_booking,p_actor,false);
  IF x.booking_id IS NULL THEN RETURN '{"state":"not_eligible"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id=x.booking_id AND user_id=x.buyer_id AND operator_id=x.operator_id;
  IF NOT FOUND THEN RETURN '{"state":"not_eligible"}'; END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF NOT FOUND OR a.operator_id IS DISTINCT FROM x.operator_id OR a.driver_id IS DISTINCT FROM x.driver_id
    OR a.vehicle_id IS DISTINCT FROM x.vehicle_id THEN RETURN '{"state":"manual_review"}'; END IF;
  IF a.assignment_id IS NOT NULL THEN RETURN '{"state":"already_dispatched"}'; END IF;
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
REVOKE ALL ON FUNCTION public.read_private_transfer_operation_option(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_private_transfer_operation_option(uuid,uuid) TO service_role;

CREATE FUNCTION public.read_private_transfer_operation_pin(p_booking_id uuid,p_buyer_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE x public.private_transfer_operation_scope%ROWTYPE;
BEGIN
  x:=public.active_private_transfer_operation(p_booking_id,p_buyer_id,true);
  IF x.booking_id IS NULL THEN RETURN '{"state":"unavailable"}'; END IF;
  RETURN public.read_managed_transfer_completion_pin(p_booking_id,p_buyer_id);
END $$;
REVOKE ALL ON FUNCTION public.read_private_transfer_operation_pin(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_private_transfer_operation_pin(uuid,uuid) TO service_role;

CREATE FUNCTION public.complete_private_transfer_operation(p_booking_id uuid,p_operator_id uuid,p_pin text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE x public.private_transfer_operation_scope%ROWTYPE;
BEGIN
  x:=public.active_private_transfer_operation(p_booking_id,p_operator_id,false);
  IF x.booking_id IS NULL THEN RETURN 'not_eligible'; END IF;
  RETURN public.complete_managed_transfer_pin(p_booking_id,p_operator_id,p_pin);
END $$;
REVOKE ALL ON FUNCTION public.complete_private_transfer_operation(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_private_transfer_operation(uuid,uuid,text) TO service_role;

-- Defense in depth for records already registered in either private pilot.
-- Normal financial entries bypass this check without any status changes.
CREATE FUNCTION public.prevent_private_operation_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.private_transfer_operation_scope s WHERE s.booking_id=NEW.booking_id)
     OR EXISTS(SELECT 1 FROM public.private_shared_tour_acceptance_scope s WHERE s.booking_id=NEW.booking_id)
  THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='private_operation_payment_forbidden'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.prevent_private_operation_payment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_prevent_private_operation_payment
BEFORE INSERT OR UPDATE OF booking_id ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.prevent_private_operation_payment();

-- The API may only call the scoped operations. The completion primitives can
-- still be used inside the owner-only wrappers, never directly by the API.
REVOKE EXECUTE ON FUNCTION public.dispatch_paid_transfer_fleet(uuid,uuid,uuid,uuid),
  public.read_transfer_fleet_dispatch_option(uuid,uuid),
  public.read_managed_transfer_completion_pin(uuid,uuid),
  public.complete_managed_transfer_pin(uuid,uuid,text) FROM service_role;
COMMIT;
