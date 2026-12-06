-- PIN for managed transfers lives in the private calendar, not in the
-- bookings row exposed to general operator views.
ALTER TABLE public.transfer_fleet_allocations
  ADD COLUMN completion_secret text CHECK (completion_secret ~ '^[0-9]{4}$'),
  ADD COLUMN completion_failures smallint NOT NULL DEFAULT 0 CHECK (completion_failures BETWEEN 0 AND 5),
  ADD COLUMN completion_verified_at timestamptz;

CREATE FUNCTION public.guard_managed_transfer_completion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp
AS $$
DECLARE
  a public.transfer_fleet_allocations%ROWTYPE;
  entropy bytea;
BEGIN
  IF NEW.service_type IS DISTINCT FROM 'transfer' THEN RETURN NEW; END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=NEW.id AND assignment_id IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;

  NEW.completion_pin := NULL; -- managed PIN is never stored in public bookings
  IF NEW.status_operational='in_progress' AND OLD.status_operational IS DISTINCT FROM 'in_progress' THEN
    IF OLD.status_operational NOT IN ('assigned','en_route','confirmed')
      OR NEW.status_commercial IS DISTINCT FROM 'paid' OR NEW.payment_status IS DISTINCT FROM 'approved'
      OR a.released_at IS NOT NULL OR a.completion_verified_at IS NOT NULL
    THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='managed_transfer_start_not_allowed'; END IF;
    IF a.completion_secret IS NULL THEN
      entropy := uuid_send(gen_random_uuid());
      UPDATE public.transfer_fleet_allocations SET completion_secret =
        (1000 + mod(get_byte(entropy,0)::bigint*16777216 + get_byte(entropy,1)*65536
          + get_byte(entropy,2)*256 + get_byte(entropy,3),9000))::text
      WHERE booking_id=NEW.id;
    END IF;
  END IF;

  IF NEW.status_operational='completed' AND OLD.status_operational IS DISTINCT FROM 'completed'
    AND (OLD.status_operational IS DISTINCT FROM 'in_progress' OR a.completion_verified_at IS NULL
         OR NEW.status_commercial IS DISTINCT FROM 'paid' OR NEW.payment_status IS DISTINCT FROM 'approved')
  THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='managed_transfer_pin_required'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_managed_transfer_completion() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_managed_transfer_completion
BEFORE UPDATE OF status_operational,completion_pin ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_managed_transfer_completion();

CREATE FUNCTION public.read_managed_transfer_completion_pin(p_booking_id uuid,p_buyer_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp
AS $$
DECLARE b public.bookings%ROWTYPE; a public.transfer_fleet_allocations%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id AND user_id=p_buyer_id AND service_type='transfer';
  IF NOT FOUND THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id AND assignment_id IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','not_managed'); END IF;
  IF b.status_operational='in_progress' AND b.status_commercial='paid' AND b.payment_status='approved'
    AND a.completion_secret IS NOT NULL AND a.completion_verified_at IS NULL AND a.completion_failures < 5
  THEN RETURN jsonb_build_object('state','active','pin',a.completion_secret); END IF;
  RETURN jsonb_build_object('state','unavailable');
END $$;
REVOKE ALL ON FUNCTION public.read_managed_transfer_completion_pin(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_managed_transfer_completion_pin(uuid,uuid) TO service_role;

CREATE FUNCTION public.complete_managed_transfer_pin(p_booking_id uuid,p_operator_id uuid,p_pin text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp
AS $$
DECLARE b public.bookings%ROWTYPE; a public.transfer_fleet_allocations%ROWTYPE; verified timestamptz;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id AND operator_id=p_operator_id AND service_type='transfer' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_managed'; END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id AND assignment_id IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_managed'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.payment_status IS DISTINCT FROM 'approved'
    OR a.released_at IS NOT NULL OR a.operator_id IS DISTINCT FROM p_operator_id
  THEN RETURN 'not_eligible'; END IF;
  IF b.status_operational='completed' AND a.completion_verified_at IS NOT NULL THEN RETURN 'already_completed'; END IF;
  IF b.status_operational IS DISTINCT FROM 'in_progress' OR a.completion_secret IS NULL
  THEN RETURN 'not_started'; END IF;
  IF a.completion_failures>=5 THEN RETURN 'pin_locked'; END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN RETURN 'pin_required'; END IF;
  IF p_pin IS DISTINCT FROM a.completion_secret THEN
    UPDATE public.transfer_fleet_allocations SET completion_failures=completion_failures+1 WHERE booking_id=b.id;
    RETURN CASE WHEN a.completion_failures=4 THEN 'pin_locked' ELSE 'pin_mismatch' END;
  END IF;

  verified := clock_timestamp();
  UPDATE public.transfer_fleet_allocations SET completion_secret=NULL,completion_verified_at=verified WHERE booking_id=b.id;
  UPDATE public.operational_assignments SET assignment_status='completed',completed_at=verified WHERE id=a.assignment_id;
  UPDATE public.bookings SET status_operational='completed',completed_at=verified,
    completion_confirmed_via='pin',completion_confirmed_by=p_operator_id WHERE id=b.id;
  RETURN 'completed';
END $$;
REVOKE ALL ON FUNCTION public.complete_managed_transfer_pin(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_managed_transfer_pin(uuid,uuid,text) TO service_role;
