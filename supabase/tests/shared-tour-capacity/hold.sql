-- Keep this file outside production migrations: rehearsal only.
-- Draft-only inventory rehearsal. Doesn't accept a booking, start a payment,
-- notify anyone, or schedule dispatch. No public route calls this function.
-- The eventual booking integration must reconcile payment and capacity release
-- before using the hold ledger outside a disposable database.
CREATE TABLE public.shared_tour_capacity_holds (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE RESTRICT,
  availability_id uuid NOT NULL REFERENCES public.services_availability(id) ON DELETE RESTRICT,
  people_count int NOT NULL CHECK (people_count BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz
);
CREATE INDEX shared_tour_capacity_holds_departure ON public.shared_tour_capacity_holds(availability_id);
ALTER TABLE public.shared_tour_capacity_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_tour_capacity_holds FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.rehearse_shared_tour_capacity_hold(p_booking_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.services_availability%ROWTYPE;
  h public.shared_tour_capacity_holds%ROWTYPE;
  enabled text;
  held_people bigint;
BEGIN
  SELECT setting_value INTO enabled FROM public.system_settings
    WHERE setting_key='shared_tour_capacity_rehearsal_enabled' FOR SHARE;
  IF enabled IS DISTINCT FROM 'true' OR current_setting('turiva_shared_tour.fixture',true) IS DISTINCT FROM 'on'
  THEN RETURN 'disabled'; END IF;

  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR b.service_type IS DISTINCT FROM 'tour' OR b.booking_mode IS DISTINCT FROM 'shared'
    OR b.status_commercial::text IS DISTINCT FROM 'awaiting_acceptance'
    OR b.payment_status::text IS DISTINCT FROM 'pending'
    OR b.region_id IS NULL OR b.schedule_id IS NULL OR b.service_date IS NULL OR NOT isfinite(b.service_date)
    OR b.service_time IS NULL OR b.people_count IS NULL OR b.people_count NOT BETWEEN 1 AND 200
    OR (b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza'<=clock_timestamp()
  THEN RETURN 'manual_review'; END IF;

  PERFORM 1 FROM public.tour_schedules s JOIN public.tours t ON t.id=s.tour_id
    WHERE s.id=b.schedule_id AND t.id=b.service_id AND t.is_active IS TRUE AND s.is_active IS TRUE
      AND (s.region_id IS NULL OR s.region_id=b.region_id)
      AND b.service_time=s.departure_time
      AND extract(dow FROM b.service_date)::int=ANY(s.active_weekdays)
    FOR SHARE OF s,t;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF;

  -- Exact date, schedule and time required. Lock the registered departure,
  -- not a generic schedule; two separate requests serialize on that row.
  SELECT * INTO a FROM public.services_availability
    WHERE service_type='tour' AND service_id=b.service_id AND region_id=b.region_id
      AND schedule_id=b.schedule_id AND avail_date=b.service_date AND avail_time=b.service_time
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF;
  IF a.is_blocked IS DISTINCT FROM false OR a.total_capacity<=0 OR a.used_capacity<0
    OR a.used_capacity>a.total_capacity
  THEN RETURN 'unavailable'; END IF;

  SELECT * INTO h FROM public.shared_tour_capacity_holds WHERE booking_id=b.id;
  IF FOUND THEN
    IF h.released_at IS NULL AND h.availability_id=a.id AND h.people_count=b.people_count THEN RETURN 'already_held'; END IF;
    RETURN 'manual_review';
  END IF;
  SELECT COALESCE(sum(people_count),0) INTO held_people
    FROM public.shared_tour_capacity_holds WHERE availability_id=a.id AND released_at IS NULL;
  IF (a.used_capacity::bigint + held_people + b.people_count)>a.total_capacity THEN RETURN 'capacity_exceeded'; END IF;

  INSERT INTO public.shared_tour_capacity_holds(booking_id,availability_id,people_count)
    VALUES(b.id,a.id,b.people_count);
  RETURN 'held';
END $$;
REVOKE ALL ON FUNCTION public.rehearse_shared_tour_capacity_hold(uuid) FROM PUBLIC,anon,authenticated,service_role;
