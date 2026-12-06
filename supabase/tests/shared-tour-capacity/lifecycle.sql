-- Owner-only, disposable rehearsal. There is no integration with any gateway.
CREATE TABLE public.shared_tour_test_checkout (
  booking_id uuid PRIMARY KEY REFERENCES public.shared_tour_capacity_holds(booking_id),
  payment_reference text NOT NULL UNIQUE,
  amount_cents bigint NOT NULL CHECK (amount_cents>0),
  opened_at timestamptz NOT NULL,
  deadline timestamptz NOT NULL CHECK (deadline>opened_at),
  settled_state text CHECK (settled_state IN ('confirmed_paid','released_unpaid'))
);
CREATE TABLE public.shared_tour_test_gateway_receipt (
  payment_reference text PRIMARY KEY,
  amount_cents bigint NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','verified_paid','verified_unpaid')),
  checked_at timestamptz NOT NULL,
  paid_at timestamptz,
  CHECK ((state='verified_paid')=(paid_at IS NOT NULL))
);
ALTER TABLE public.shared_tour_test_checkout ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_tour_test_gateway_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_tour_test_checkout,public.shared_tour_test_gateway_receipt FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.rehearse_shared_tour_accept(p_booking uuid,p_ref text,p_open timestamptz,p_deadline timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  c public.shared_tour_test_checkout%ROWTYPE;
  held text;
BEGIN
  IF current_setting('turiva_shared_tour.fixture',true) IS DISTINCT FROM 'on' OR NOT EXISTS(
    SELECT 1 FROM public.system_settings WHERE setting_key='shared_tour_capacity_rehearsal_enabled' AND setting_value='true')
  THEN RETURN 'disabled'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking FOR UPDATE;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF;
  SELECT * INTO c FROM public.shared_tour_test_checkout WHERE booking_id=p_booking;
  IF FOUND THEN
    IF c.payment_reference=p_ref AND c.opened_at=p_open AND c.deadline=p_deadline
      AND c.settled_state IS NULL AND b.status_commercial='awaiting_payment'
    THEN RETURN 'already_accepted'; END IF;
    RETURN 'manual_review';
  END IF;
  IF p_ref IS NULL OR p_ref NOT LIKE 'synthetic-shared-%' OR p_open IS NULL OR p_deadline IS NULL
    OR NOT isfinite(p_open) OR NOT isfinite(p_deadline) OR p_deadline<=p_open
    OR p_deadline>=(b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza'
    OR b.total_amount IS NULL OR b.total_amount<=0 OR b.total_amount::text='NaN'
  THEN RETURN 'manual_review'; END IF;
  held:=public.rehearse_shared_tour_capacity_hold(p_booking);
  IF held NOT IN ('held','already_held') THEN RETURN held; END IF;

  INSERT INTO public.shared_tour_test_checkout(booking_id,payment_reference,amount_cents,opened_at,deadline)
    VALUES(p_booking,p_ref,(b.total_amount*100)::bigint,p_open,p_deadline);
  UPDATE public.bookings SET status_commercial='awaiting_payment',status_operational='assigned' WHERE id=p_booking;
  RETURN 'accepted';
END $$;

CREATE FUNCTION public.rehearse_shared_tour_reconcile(p_booking uuid,p_reference text,p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  h public.shared_tour_capacity_holds%ROWTYPE;
  a public.services_availability%ROWTYPE;
  c public.shared_tour_test_checkout%ROWTYPE;
  r public.shared_tour_test_gateway_receipt%ROWTYPE;
BEGIN
  IF current_setting('turiva_shared_tour.fixture',true) IS DISTINCT FROM 'on' OR NOT EXISTS(
    SELECT 1 FROM public.system_settings WHERE setting_key='shared_tour_capacity_rehearsal_enabled' AND setting_value='true')
  THEN RETURN 'disabled'; END IF;
  IF p_now IS NULL OR NOT isfinite(p_now) THEN RETURN 'manual_review'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking FOR UPDATE;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF;
  SELECT * INTO c FROM public.shared_tour_test_checkout WHERE booking_id=p_booking;
  IF NOT FOUND OR c.payment_reference IS DISTINCT FROM p_reference THEN RETURN 'manual_review'; END IF;
  SELECT * INTO h FROM public.shared_tour_capacity_holds WHERE booking_id=p_booking;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF;
  IF c.settled_state IS NOT NULL THEN RETURN c.settled_state; END IF;
  IF h.released_at IS NOT NULL OR b.status_commercial::text NOT IN ('awaiting_payment','cancelled')
    OR b.payment_status::text IS DISTINCT FROM 'pending' OR b.total_amount*100 IS DISTINCT FROM c.amount_cents::numeric
  THEN RETURN 'manual_review'; END IF;
  SELECT * INTO r FROM public.shared_tour_test_gateway_receipt WHERE payment_reference=p_reference FOR SHARE;
  IF NOT FOUND OR r.state='pending' THEN RETURN 'still_pending'; END IF;
  IF r.amount_cents IS DISTINCT FROM c.amount_cents OR r.checked_at<c.opened_at OR r.checked_at>p_now
  THEN RETURN 'manual_review'; END IF;

  IF r.state='verified_paid' THEN
    IF r.paid_at<c.opened_at OR r.paid_at>c.deadline OR r.paid_at>r.checked_at OR b.status_commercial<>'awaiting_payment'
    THEN RETURN 'manual_review'; END IF;
    -- Serialize conversion with a competing hold on this departure. The
    -- legacy trigger books paid occupancy; retire the pending hold in the
    -- same transaction, so the seat is never counted twice or freed early.
    SELECT * INTO a FROM public.services_availability WHERE id=h.availability_id FOR UPDATE;
    IF NOT FOUND OR a.service_type IS DISTINCT FROM b.service_type OR a.service_id IS DISTINCT FROM b.service_id
      OR a.region_id IS DISTINCT FROM b.region_id OR a.schedule_id IS DISTINCT FROM b.schedule_id
      OR a.avail_date IS DISTINCT FROM b.service_date OR a.avail_time IS DISTINCT FROM b.service_time
      OR a.is_blocked OR a.used_capacity<0 OR a.used_capacity+h.people_count>a.total_capacity
      OR h.people_count IS DISTINCT FROM b.people_count
      OR (SELECT count(*) FROM public.services_availability
          WHERE service_type=b.service_type AND service_id=b.service_id
          AND avail_date=b.service_date AND schedule_id=b.schedule_id)<>1
    THEN RETURN 'manual_review'; END IF;
    UPDATE public.bookings SET status_commercial='paid',payment_status='approved' WHERE id=p_booking;
    IF (SELECT used_capacity FROM public.services_availability WHERE id=a.id)
       IS DISTINCT FROM a.used_capacity+h.people_count THEN
      RAISE EXCEPTION 'Fixture: paid occupancy changed by an unexpected amount';
    END IF;
    UPDATE public.shared_tour_capacity_holds SET released_at=p_now WHERE booking_id=p_booking;
    UPDATE public.shared_tour_test_checkout SET settled_state='confirmed_paid' WHERE booking_id=p_booking;
    RETURN 'confirmed_paid';
  END IF;
  IF r.checked_at<c.deadline THEN RETURN 'still_pending'; END IF;
  -- Serialize release with claims for the same departure. No release when the
  -- clock alone crossed the deadline or when receipt approval is inconclusive.
  PERFORM 1 FROM public.services_availability WHERE id=h.availability_id FOR UPDATE;
  UPDATE public.shared_tour_capacity_holds SET released_at=p_now WHERE booking_id=p_booking;
  UPDATE public.bookings SET status_commercial='cancelled',status_operational='cancelled',payment_status='expired' WHERE id=p_booking;
  UPDATE public.shared_tour_test_checkout SET settled_state='released_unpaid' WHERE booking_id=p_booking;
  RETURN 'released_unpaid';
END $$;
REVOKE ALL ON FUNCTION public.rehearse_shared_tour_accept(uuid,text,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.rehearse_shared_tour_reconcile(uuid,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
