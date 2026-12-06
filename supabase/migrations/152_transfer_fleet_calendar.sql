-- Draft fleet calendar for paid, single-route transfer quotes. This migration
-- does not turn on dispatch, send notifications, or change booking status.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE public.transfer_fleet_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES public.users(id),
  kind text NOT NULL CHECK (kind IN ('driver','vehicle')),
  driver_user_id uuid UNIQUE REFERENCES public.users(id),
  vehicle_plate text UNIQUE,
  seats integer,
  active boolean NOT NULL DEFAULT true,
  CHECK (
    (kind='driver' AND driver_user_id IS NOT NULL AND vehicle_plate IS NULL AND seats IS NULL)
    OR (kind='vehicle' AND driver_user_id IS NULL AND vehicle_plate IS NOT NULL
        AND vehicle_plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$' AND seats IS NOT NULL AND seats BETWEEN 1 AND 80)
  )
);

CREATE TABLE public.transfer_fleet_route_rules (
  route_id uuid PRIMARY KEY REFERENCES public.transfer_routes(id),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  turnaround_minutes integer NOT NULL CHECK (turnaround_minutes BETWEEN 0 AND 720)
);

CREATE TABLE public.transfer_fleet_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id),
  available_during tstzrange NOT NULL,
  CHECK (NOT isempty(available_during) AND lower_inc(available_during) AND NOT upper_inc(available_during)
         AND isfinite(lower(available_during)) AND isfinite(upper(available_during))
         AND NOT lower_inf(available_during) AND NOT upper_inf(available_during))
);
CREATE INDEX transfer_fleet_availability_resource ON public.transfer_fleet_availability(resource_id);

CREATE TABLE public.transfer_fleet_allocations (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id),
  operator_id uuid NOT NULL REFERENCES public.users(id),
  driver_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id),
  vehicle_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id),
  booked_during tstzrange NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  release_reason text CHECK (release_reason IN ('cancelled_before_dispatch','refunded_before_dispatch')),
  CHECK ((released_at IS NULL) = (release_reason IS NULL)),
  CHECK (driver_id <> vehicle_id),
  CHECK (NOT isempty(booked_during) AND lower_inc(booked_during) AND NOT upper_inc(booked_during)
         AND isfinite(lower(booked_during)) AND isfinite(upper(booked_during))
         AND NOT lower_inf(booked_during) AND NOT upper_inf(booked_during)),
  EXCLUDE USING gist (driver_id WITH =, booked_during WITH &&) WHERE (released_at IS NULL),
  EXCLUDE USING gist (vehicle_id WITH =, booked_during WITH &&) WHERE (released_at IS NULL)
);

ALTER TABLE public.transfer_fleet_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_fleet_route_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_fleet_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_fleet_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transfer_fleet_resources,public.transfer_fleet_route_rules,
  public.transfer_fleet_availability,public.transfer_fleet_allocations FROM PUBLIC,anon,authenticated,service_role;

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

-- Release an unused future allocation on cancellation or full refund only.
-- Dispatch and allocation lock the booking row before proceeding, so neither
-- can cross a terminal booking change unnoticed. Already-dispatched work is
-- kept on the calendar until operations confirms the real-world outcome.
CREATE OR REPLACE FUNCTION public.release_unused_transfer_fleet()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.service_type IS DISTINCT FROM 'transfer'
    OR NOT COALESCE(NEW.status_commercial IN ('cancelled','refunded') OR NEW.payment_status='refunded', false)
    OR OLD.status_operational IN ('en_route','in_progress','completed','occurrence')
    OR NEW.status_operational IN ('en_route','in_progress','completed','occurrence')
    OR EXISTS (SELECT 1 FROM public.operational_assignments
       WHERE booking_id=NEW.id AND assignment_status IS DISTINCT FROM 'pending')
  THEN RETURN NEW; END IF;

  UPDATE public.transfer_fleet_allocations SET
    released_at=clock_timestamp(),
    release_reason=CASE WHEN NEW.status_commercial='cancelled' THEN 'cancelled_before_dispatch'
                        ELSE 'refunded_before_dispatch' END
  WHERE booking_id=NEW.id AND released_at IS NULL AND lower(booked_during)>clock_timestamp();
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.release_unused_transfer_fleet() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_release_unused_transfer_fleet
AFTER UPDATE OF status_commercial, payment_status ON public.bookings
FOR EACH ROW WHEN (
  OLD.status_commercial IS DISTINCT FROM NEW.status_commercial
  OR OLD.payment_status IS DISTINCT FROM NEW.payment_status
)
EXECUTE FUNCTION public.release_unused_transfer_fleet();
