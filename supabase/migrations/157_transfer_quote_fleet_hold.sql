-- Draft only: acceptance and calendar hold commit together. This RPC is
-- separate from legacy acceptance and remains disabled without a DB flag.
ALTER TABLE public.transfer_fleet_allocations
  ADD COLUMN hold_expires_at timestamptz,
  DROP CONSTRAINT transfer_fleet_allocations_release_reason_check,
  ADD CHECK (release_reason IN ('cancelled_before_dispatch','refunded_before_dispatch','hold_expired')),
  ADD CHECK (hold_expires_at IS NULL OR
    (isfinite(hold_expires_at) AND hold_expires_at<=lower(booked_during)));

-- Caller holds the canonical resource locks. Taking overlapping claims off
-- the exclusion index does not cancel their bookings or touch payments.
CREATE FUNCTION public.expire_transfer_fleet_holds_for_pair(p_driver uuid,p_vehicle uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.transfer_fleet_allocations
  SET released_at=clock_timestamp(),release_reason='hold_expired'
  WHERE released_at IS NULL AND hold_expires_at<=clock_timestamp()
    AND (driver_id=p_driver OR vehicle_id=p_vehicle)
$$;
REVOKE ALL ON FUNCTION public.expire_transfer_fleet_holds_for_pair(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.accept_transfer_quote_with_hold(p_quote_id uuid,p_buyer_id uuid,p_driver uuid,p_vehicle uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  q public.transfer_quotes%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  result jsonb;
  booking uuid;
  departure timestamptz;
  duration int;
  occupied tstzrange;
  deadline timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key='transfer_quote_fleet_hold_enabled'
                   AND setting_value='true') THEN
    RETURN jsonb_build_object('state','disabled');
  END IF;
  SELECT * INTO q FROM public.transfer_quotes WHERE id=p_quote_id AND user_id=p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','not_found'); END IF;
  IF q.status='accepted' THEN
    SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=q.booking_id;
    IF NOT FOUND OR a.released_at IS NOT NULL OR a.driver_id IS DISTINCT FROM p_driver
       OR a.vehicle_id IS DISTINCT FROM p_vehicle OR a.hold_expires_at<=clock_timestamp() THEN
      RETURN jsonb_build_object('state','manual_review');
    END IF;
    result := public.accept_transfer_quote(p_quote_id,p_buyer_id);
    IF result->>'state'='already_accepted' THEN
      result := result || jsonb_build_object('hold_expires_at',a.hold_expires_at);
    END IF;
    RETURN result;
  END IF;
  IF q.status IS DISTINCT FROM 'quoted' OR q.service_date IS NULL OR NOT isfinite(q.service_date)
     OR q.service_time IS NULL OR q.expires_at IS NULL OR q.expires_at<=clock_timestamp()
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=q.quoted_by_user_id AND is_active IS TRUE AND user_type='operator')
     OR NOT EXISTS (SELECT 1 FROM public.transfer_quote_fleet_candidates
                   WHERE quote_id=q.id AND driver_id=p_driver AND vehicle_id=p_vehicle)
  THEN RETURN jsonb_build_object('state','manual_review'); END IF;

  SELECT rules.duration_minutes+rules.turnaround_minutes INTO duration FROM public.transfer_fleet_route_rules rules
    JOIN public.transfer_routes r ON r.id=rules.route_id AND r.is_active
    JOIN public.transfers t ON t.id=r.transfer_id AND t.is_active
    WHERE rules.route_id=q.route_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','manual_review'); END IF;
  departure := (q.service_date+q.service_time) AT TIME ZONE 'America/Fortaleza';
  IF departure<=clock_timestamp() THEN RETURN jsonb_build_object('state','too_late'); END IF;
  occupied := tstzrange(departure, departure+make_interval(mins=>duration),'[)');

  PERFORM id FROM public.transfer_fleet_resources WHERE id IN (p_driver,p_vehicle) ORDER BY id FOR UPDATE;
  PERFORM public.expire_transfer_fleet_holds_for_pair(p_driver,p_vehicle);
  IF NOT EXISTS (
    SELECT 1 FROM public.transfer_fleet_resources d
    JOIN public.users u ON u.id=d.driver_user_id AND u.is_active IS TRUE
    JOIN public.transfer_fleet_resources v ON v.id=p_vehicle AND v.kind='vehicle' AND v.active
    WHERE d.id=p_driver AND d.kind='driver' AND d.active
      AND d.operator_id=q.quoted_by_user_id AND v.operator_id=q.quoted_by_user_id
      AND v.seats>=q.people_count
      AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability w WHERE w.resource_id=d.id AND w.available_during @> occupied)
      AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability w WHERE w.resource_id=v.id AND w.available_during @> occupied)
  ) THEN RETURN jsonb_build_object('state','manual_review'); END IF;

  -- PostgreSQL rolls back both writes on an exclusion conflict; identical
  -- driver OR vehicle cannot be held/allocated for overlapping service.
  BEGIN
    result := public.accept_transfer_quote(p_quote_id,p_buyer_id);
    IF result->>'state' IS DISTINCT FROM 'accepted' THEN RETURN result; END IF;
    booking := (result->>'booking_id')::uuid;
    deadline := least(q.expires_at,departure,clock_timestamp()+interval '15 minutes');
    IF deadline<=clock_timestamp() THEN RAISE SQLSTATE 'T1570'; END IF;
    UPDATE public.bookings SET acceptance_expires_at=deadline,status_operational='awaiting_dispatch' WHERE id=booking;
    INSERT INTO public.transfer_fleet_allocations(booking_id,operator_id,driver_id,vehicle_id,booked_during,hold_expires_at)
    VALUES (booking,q.quoted_by_user_id,p_driver,p_vehicle,occupied,deadline);
    RETURN result || jsonb_build_object('hold_expires_at',deadline);
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object('state','schedule_conflict');
  WHEN SQLSTATE 'T1570' THEN
    RETURN jsonb_build_object('state','manual_review');
  END;
END $$;
REVOKE ALL ON FUNCTION public.accept_transfer_quote_with_hold(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accept_transfer_quote_with_hold(uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_paid_transfer_fleet(
  p_booking_id uuid, p_operator_id uuid, p_driver_id uuid, p_vehicle_id uuid
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  b public.bookings%ROWTYPE;
  d public.transfer_fleet_resources%ROWTYPE;
  v public.transfer_fleet_resources%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  occupied tstzrange;
  starts_at timestamptz;
  remaining_minutes integer;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR p_operator_id IS NULL OR b.operator_id IS DISTINCT FROM p_operator_id
    OR b.service_type IS DISTINCT FROM 'transfer' OR b.booking_mode IS DISTINCT FROM 'private'
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_operator_id
                   AND is_active IS TRUE AND user_type IN ('operator','admin'))
  THEN RETURN 'not_eligible'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.payment_status IS DISTINCT FROM 'approved'
  THEN RETURN 'payment_not_approved'; END IF;

  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF FOUND THEN
    IF a.hold_expires_at IS NOT NULL THEN
      IF a.driver_id IS DISTINCT FROM p_driver_id OR a.vehicle_id IS DISTINCT FROM p_vehicle_id
         OR a.operator_id IS DISTINCT FROM p_operator_id OR a.released_at IS NOT NULL
      THEN RETURN 'manual_review'; END IF;
      PERFORM id FROM public.transfer_fleet_resources WHERE id IN (p_driver_id,p_vehicle_id) ORDER BY id FOR UPDATE;
      PERFORM public.expire_transfer_fleet_holds_for_pair(p_driver_id,p_vehicle_id);
      UPDATE public.transfer_fleet_allocations SET hold_expires_at=NULL
      WHERE booking_id=b.id AND released_at IS NULL AND hold_expires_at>clock_timestamp()
        AND lower(booked_during)=(b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza'
        AND EXISTS (
          SELECT 1 FROM public.transfer_fleet_resources dr
          JOIN public.users u ON u.id=dr.driver_user_id AND u.is_active IS TRUE
          JOIN public.transfer_fleet_resources vh ON vh.id=p_vehicle_id AND vh.kind='vehicle' AND vh.active
          WHERE dr.id=p_driver_id AND dr.kind='driver' AND dr.active
           AND dr.operator_id=p_operator_id AND vh.operator_id=p_operator_id AND vh.seats>=b.people_count
           AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability w WHERE w.resource_id=dr.id AND w.available_during @> a.booked_during)
           AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability w WHERE w.resource_id=vh.id AND w.available_during @> a.booked_during)
        );
      IF FOUND THEN RETURN 'already_reserved'; END IF;
      RETURN 'manual_review';
    END IF;
    IF a.released_at IS NOT NULL THEN RETURN 'manual_review'; END IF;
    IF a.operator_id=p_operator_id AND a.driver_id=p_driver_id AND a.vehicle_id=p_vehicle_id
    THEN RETURN 'already_reserved'; END IF;
    RETURN 'manual_review';
  END IF;

  -- Duration comes from a route checked by operations, never from the request.
  SELECT rules.duration_minutes+rules.turnaround_minutes INTO remaining_minutes
  FROM public.transfer_quotes q
  JOIN public.transfer_routes r ON r.id=q.route_id AND r.is_active
  JOIN public.transfers t ON t.id=r.transfer_id AND t.is_active
  JOIN public.transfer_fleet_route_rules rules ON rules.route_id=r.id
  WHERE q.id=b.service_id AND q.booking_id=b.id AND q.status='accepted';
  IF NOT FOUND OR b.service_date IS NULL OR b.service_time IS NULL THEN RETURN 'manual_review'; END IF;
  starts_at := (b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza';
  IF starts_at<=clock_timestamp() THEN RETURN 'manual_review'; END IF;
  occupied := tstzrange(starts_at,starts_at+make_interval(mins=>remaining_minutes),'[)');

  -- Lock in the same order when resources are shared, and recheck current availability.
  PERFORM id FROM public.transfer_fleet_resources
    WHERE id IN (p_driver_id,p_vehicle_id) ORDER BY id FOR UPDATE;
  PERFORM public.expire_transfer_fleet_holds_for_pair(p_driver_id,p_vehicle_id);
  SELECT * INTO d FROM public.transfer_fleet_resources WHERE id=p_driver_id;
  SELECT * INTO v FROM public.transfer_fleet_resources WHERE id=p_vehicle_id;
  IF d.kind IS DISTINCT FROM 'driver' OR v.kind IS DISTINCT FROM 'vehicle'
    OR d.operator_id IS DISTINCT FROM p_operator_id OR v.operator_id IS DISTINCT FROM p_operator_id
    OR d.active IS DISTINCT FROM true OR v.active IS DISTINCT FROM true
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=d.driver_user_id AND is_active IS TRUE)
  THEN RETURN 'resource_unavailable'; END IF;
  IF b.people_count IS NULL OR b.people_count<1 OR b.people_count>v.seats
  THEN RETURN 'capacity_exceeded'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.transfer_fleet_availability
                 WHERE resource_id=d.id AND available_during @> occupied)
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_availability
                   WHERE resource_id=v.id AND available_during @> occupied)
  THEN RETURN 'resource_unavailable'; END IF;

  BEGIN
    INSERT INTO public.transfer_fleet_allocations
      (booking_id,operator_id,driver_id,vehicle_id,booked_during)
    VALUES (b.id,p_operator_id,d.id,v.id,occupied);
  EXCEPTION WHEN exclusion_violation THEN
    RETURN 'schedule_conflict';
  END;
  RETURN 'reserved';
END $$;

REVOKE ALL ON FUNCTION public.reserve_paid_transfer_fleet(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_paid_transfer_fleet(uuid,uuid,uuid,uuid) TO service_role;

-- Do not let the legacy/manual assignment route bypass a held or expired slot.
-- The fleet RPC clears the marker within the same transaction before assigning.
CREATE FUNCTION public.guard_held_transfer_assignment()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.bookings WHERE id=NEW.booking_id AND service_type='transfer' FOR SHARE;
  IF FOUND AND EXISTS (SELECT 1 FROM public.transfer_fleet_allocations
      WHERE booking_id=NEW.booking_id AND hold_expires_at IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='transfer_fleet_hold_requires_managed_dispatch';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_held_transfer_assignment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_held_transfer_assignment
BEFORE INSERT OR UPDATE ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_held_transfer_assignment();
