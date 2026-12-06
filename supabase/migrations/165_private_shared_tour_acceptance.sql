-- Private, default-off rehearsal only. No fixture, setting, payment,
-- notification, or public catalog entry is created by this migration.
BEGIN;
CREATE TABLE public.private_shared_tour_acceptance_scope (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE RESTRICT,
  operator_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  availability_id uuid NOT NULL REFERENCES public.services_availability(id) ON DELETE RESTRICT,
  enabled_until timestamptz NOT NULL,
  held_people integer CHECK (held_people BETWEEN 1 AND 200),
  accepted_at timestamptz,
  CHECK ((held_people IS NULL) = (accepted_at IS NULL))
);
CREATE INDEX private_shared_tour_acceptance_departure_idx
  ON public.private_shared_tour_acceptance_scope(availability_id) WHERE accepted_at IS NOT NULL;
ALTER TABLE public.private_shared_tour_acceptance_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_shared_tour_acceptance_scope FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.accept_private_shared_tour_homologation(p_booking_id uuid,p_operator_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  x public.private_shared_tour_acceptance_scope%ROWTYPE;
  b public.bookings%ROWTYPE;
  a public.services_availability%ROWTYPE;
  held bigint;
BEGIN
  PERFORM 1 FROM public.system_settings WHERE setting_key='private_shared_tour_acceptance_enabled'
    AND setting_value='true' FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','disabled'); END IF;

  SELECT * INTO x FROM public.private_shared_tour_acceptance_scope
    WHERE booking_id=p_booking_id AND operator_id=p_operator_id FOR UPDATE;
  IF NOT FOUND OR NOT isfinite(x.enabled_until) OR x.enabled_until<=clock_timestamp() THEN
    RETURN jsonb_build_object('state','manual_review');
  END IF;
  PERFORM 1 FROM public.users WHERE id=p_operator_id AND user_type='operator' AND is_active IS TRUE FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','manual_review'); END IF;
  SELECT * INTO b FROM public.bookings WHERE id=x.booking_id FOR UPDATE;
  IF NOT FOUND OR b.service_type::text IS DISTINCT FROM 'tour' OR b.booking_mode::text IS DISTINCT FROM 'shared'
    OR b.order_group_id IS NOT NULL OR b.payment_status::text IS DISTINCT FROM 'pending'
    OR b.people_count IS NULL OR b.people_count NOT BETWEEN 1 AND 200
  THEN RETURN jsonb_build_object('state','manual_review'); END IF;

  -- Only an inactive (unpublished) tour, with the exact real-shaped schedule.
  PERFORM 1 FROM public.tours t JOIN public.tour_schedules s ON s.tour_id=t.id
    WHERE t.id=b.service_id AND t.is_active IS FALSE AND s.id=b.schedule_id AND s.is_active IS TRUE
      AND s.departure_time=b.service_time AND (s.region_id IS NULL OR s.region_id=b.region_id)
      AND extract(dow FROM b.service_date)::int=ANY(s.active_weekdays)
    FOR SHARE OF t,s;
  IF NOT FOUND OR (b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza'<=clock_timestamp() THEN
    RETURN jsonb_build_object('state','manual_review');
  END IF;

  SELECT * INTO a FROM public.services_availability WHERE id=x.availability_id
    AND service_type='tour' AND service_id=b.service_id AND region_id=b.region_id
    AND schedule_id=b.schedule_id AND avail_date=b.service_date AND avail_time=b.service_time FOR UPDATE;
  IF NOT FOUND OR a.is_blocked IS DISTINCT FROM false OR a.total_capacity IS NULL OR a.used_capacity IS NULL
    OR a.used_capacity<0 OR a.total_capacity<=0 OR a.used_capacity>a.total_capacity
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;

  IF x.accepted_at IS NOT NULL THEN
    IF b.operator_id=p_operator_id AND b.status_commercial='awaiting_payment' AND x.held_people=b.people_count THEN
      RETURN jsonb_build_object('state','already_accepted','booking',jsonb_build_object('id',b.id,'booking_code',b.booking_code,'status_commercial',b.status_commercial));
    END IF;
    RETURN jsonb_build_object('state','manual_review');
  END IF;
  IF b.operator_id IS NOT NULL OR b.status_commercial::text IS DISTINCT FROM 'awaiting_acceptance'
    OR b.acceptance_expires_at IS NULL OR b.acceptance_expires_at<=clock_timestamp()
  THEN RETURN jsonb_build_object('state','manual_review'); END IF;

  -- Never auto-release on the time limit. This narrowly scoped fixture
  -- has no payment adapter; the test cleanup is separately controlled.
  SELECT coalesce(sum(held_people),0) INTO held FROM public.private_shared_tour_acceptance_scope
    WHERE availability_id=a.id AND accepted_at IS NOT NULL;
  IF a.used_capacity::bigint+held+b.people_count>a.total_capacity THEN
    RETURN jsonb_build_object('state','capacity_exceeded');
  END IF;
  UPDATE public.private_shared_tour_acceptance_scope
    SET held_people=b.people_count,accepted_at=clock_timestamp() WHERE booking_id=b.id;
  UPDATE public.bookings SET operator_id=p_operator_id,status_commercial='awaiting_payment',status_operational='assigned' WHERE id=b.id;
  RETURN jsonb_build_object('state','accepted','booking',jsonb_build_object('id',b.id,'booking_code',b.booking_code,'status_commercial','awaiting_payment'));
END
$$;
REVOKE ALL ON FUNCTION public.accept_private_shared_tour_homologation(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.accept_private_shared_tour_homologation(uuid,uuid) TO service_role;
COMMIT;
