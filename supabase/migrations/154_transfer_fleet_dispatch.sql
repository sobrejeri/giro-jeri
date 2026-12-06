-- Draft integration: activate only with an explicit backend AND database flag.
-- No charge, outbound order of service, notification, or finalization is sent.
-- The scoped private-Pix release added this column and both constraints
-- without enabling dispatch. Accept that exact schema, not arbitrary drift.
DO $$
DECLARE
  alloc regclass:='public.transfer_fleet_allocations'::regclass;
  assignments regclass:='public.operational_assignments'::regclass;
  column_number smallint;
  target_number smallint;
  nullable_uuid boolean;
BEGIN
  SELECT attnum,atttypid='uuid'::regtype AND NOT attnotnull
    INTO column_number,nullable_uuid FROM pg_attribute
    WHERE attrelid=alloc AND attname='assignment_id' AND NOT attisdropped;
  IF NOT FOUND THEN
    ALTER TABLE public.transfer_fleet_allocations
      ADD COLUMN assignment_id uuid UNIQUE REFERENCES public.operational_assignments(id) ON DELETE RESTRICT;
    RETURN;
  END IF;
  SELECT attnum INTO STRICT target_number FROM pg_attribute
    WHERE attrelid=assignments AND attname='id' AND NOT attisdropped;
  IF nullable_uuid IS DISTINCT FROM true
    OR NOT EXISTS(SELECT 1 FROM pg_constraint
      WHERE conrelid=alloc AND contype='u' AND convalidated AND NOT condeferrable
        AND conkey=ARRAY[column_number])
    OR NOT EXISTS(SELECT 1 FROM pg_constraint
      WHERE conrelid=alloc AND contype='f' AND convalidated AND NOT condeferrable
        AND confrelid=assignments AND confdeltype='r' AND conkey=ARRAY[column_number] AND confkey=ARRAY[target_number])
  THEN RAISE EXCEPTION 'Existing transfer assignment column does not match the private pilot schema'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.dispatch_paid_transfer_fleet(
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
  gate text;
BEGIN
  -- Order locks consistently with the allocation, dispatch and refund paths.
  SELECT setting_value INTO gate FROM public.system_settings
    WHERE setting_key='transfer_fleet_dispatch_enabled' FOR SHARE;
  IF gate IS DISTINCT FROM 'true' THEN RETURN 'disabled'; END IF;

  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR p_operator_id IS NULL OR b.operator_id IS DISTINCT FROM p_operator_id
    OR b.service_type IS DISTINCT FROM 'transfer' OR b.booking_mode IS DISTINCT FROM 'private'
    OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_operator_id AND is_active IS TRUE AND user_type='operator')
  THEN RETURN 'not_eligible'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.payment_status IS DISTINCT FROM 'approved'
  THEN RETURN 'payment_not_approved'; END IF;

  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF FOUND AND a.assignment_id IS NOT NULL THEN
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
REVOKE ALL ON FUNCTION public.dispatch_paid_transfer_fleet(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_paid_transfer_fleet(uuid,uuid,uuid,uuid) TO service_role;

-- Once fleet dispatch owns an assignment, the manual path may record progress
-- but cannot insert a second one, substitute the driver/vehicle, or move it.
CREATE OR REPLACE FUNCTION public.preserve_transfer_fleet_assignment()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp
AS $$
DECLARE
  managed uuid;
  driver_user uuid;
  plate text;
BEGIN
  IF TG_OP='UPDATE' AND NEW.booking_id IS DISTINCT FROM OLD.booking_id AND EXISTS (
    SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=OLD.booking_id AND assignment_id=OLD.id
  ) THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='transfer_fleet_assignment_locked'; END IF;

  -- Same booking lock as the fleet RPC, including when a legacy write does
  -- not trigger the paid guard (e.g. an automatically-created pending row).
  PERFORM 1 FROM public.bookings WHERE id=NEW.booking_id AND service_type='transfer' FOR SHARE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT a.assignment_id,d.driver_user_id,v.vehicle_plate INTO managed,driver_user,plate
    FROM public.transfer_fleet_allocations a
    JOIN public.transfer_fleet_resources d ON d.id=a.driver_id
    JOIN public.transfer_fleet_resources v ON v.id=a.vehicle_id
    WHERE a.booking_id=NEW.booking_id AND a.assignment_id IS NOT NULL;
  IF FOUND AND (NEW.id IS DISTINCT FROM managed OR NEW.assigned_driver_user_id IS DISTINCT FROM driver_user
     OR NEW.real_vehicle_text IS DISTINCT FROM plate)
  THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='transfer_fleet_assignment_locked'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.preserve_transfer_fleet_assignment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_preserve_transfer_fleet_assignment
BEFORE INSERT OR UPDATE ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION public.preserve_transfer_fleet_assignment();
