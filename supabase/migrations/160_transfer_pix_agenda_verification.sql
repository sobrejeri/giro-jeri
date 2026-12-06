-- Draft settlement bridge. Never issues a charge or marks the booking paid.
-- The adapter is internal, sandbox-only, and receives no request/webhook receipt.
CREATE TABLE public.transfer_fleet_pix_verifications (
  booking_id uuid PRIMARY KEY REFERENCES public.transfer_fleet_pix_windows(booking_id) ON DELETE RESTRICT,
  gateway_payment_id text UNIQUE CHECK (gateway_payment_id ~ '^[1-9][0-9]{0,19}$'),
  collector_id text NOT NULL CHECK (collector_id ~ '^[1-9][0-9]{0,19}$'),
  amount_cents bigint NOT NULL CHECK (amount_cents>0),
  state text NOT NULL DEFAULT 'checking' CHECK (state IN ('checking','review','verified_paid','verified_unpaid')),
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((state='verified_paid')=(paid_at IS NOT NULL))
);
ALTER TABLE public.transfer_fleet_pix_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transfer_fleet_pix_verifications FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.transfer_fleet_pix_verifications TO service_role;

-- Arm before any provider request, not after receiving a QR. Until a verified
-- terminal result, neither expiry nor cancellation can free an ambiguous slot.
CREATE FUNCTION public.arm_transfer_pix_agenda(p_booking uuid,p_buyer uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  w public.transfer_fleet_pix_windows%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  collector text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key='transfer_fleet_pix_window_test_enabled'
    AND setting_value='true') THEN RETURN 'disabled'; END IF;
  SELECT setting_value INTO collector FROM public.system_settings WHERE setting_key='transfer_fleet_pix_test_collector_id';
  IF collector IS NULL OR collector !~ '^[1-9][0-9]{0,19}$' THEN RETURN 'disabled'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking AND user_id=p_buyer FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  SELECT * INTO w FROM public.transfer_fleet_pix_windows WHERE booking_id=b.id;
  IF NOT FOUND OR b.service_type IS DISTINCT FROM 'transfer' OR b.status_commercial IS DISTINCT FROM 'awaiting_payment'
    OR b.payment_status IS DISTINCT FROM 'pending' OR b.total_amount IS NULL OR b.total_amount<=0
    OR b.total_amount::text='NaN' OR b.acceptance_expires_at IS DISTINCT FROM w.pix_expires_at
  THEN RETURN 'unavailable'; END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id FOR UPDATE;
  IF NOT FOUND OR a.released_at IS NOT NULL OR a.assignment_id IS NOT NULL
     OR a.hold_expires_at IS DISTINCT FROM w.reconcile_until
     OR w.pix_expires_at<=clock_timestamp()+interval '30 minutes'
  THEN RETURN 'unavailable'; END IF;
  INSERT INTO public.transfer_fleet_pix_verifications(booking_id,collector_id,amount_cents)
    VALUES(b.id,collector,(b.total_amount*100)::bigint) ON CONFLICT(booking_id) DO NOTHING;
  IF FOUND THEN RETURN 'armed'; END IF;
  RETURN 'already_armed';
END $$;

-- Resolve the provider identity once, from the issuing service, never the
-- client. If a response is lost, the unbound claim remains held for review.
CREATE FUNCTION public.bind_transfer_pix_agenda(p_booking uuid,p_key uuid,p_payment_id text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE prior public.transfer_fleet_pix_verifications%ROWTYPE;
BEGIN
  IF p_payment_id IS NULL OR p_payment_id !~ '^[1-9][0-9]{0,19}$' THEN RETURN 'invalid'; END IF;
  SELECT v.* INTO prior FROM public.transfer_fleet_pix_verifications v
  JOIN public.transfer_fleet_pix_windows w USING(booking_id)
  WHERE v.booking_id=p_booking AND w.request_key=p_key FOR UPDATE OF v;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF prior.gateway_payment_id=p_payment_id THEN RETURN 'already_bound'; END IF;
  IF prior.state<>'checking' OR prior.gateway_payment_id IS NOT NULL THEN RETURN 'manual_review'; END IF;
  UPDATE public.transfer_fleet_pix_verifications SET gateway_payment_id=p_payment_id,updated_at=clock_timestamp()
  WHERE booking_id=p_booking;
  RETURN 'bound';
EXCEPTION WHEN unique_violation THEN RETURN 'manual_review';
END $$;

CREATE FUNCTION public.protect_transfer_pix_agenda_release()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.transfer_fleet_pix_verifications
       WHERE booking_id=OLD.booking_id AND state<>'verified_unpaid')
  THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_protect_transfer_pix_agenda_release
BEFORE UPDATE OF released_at ON public.transfer_fleet_allocations
FOR EACH ROW EXECUTE FUNCTION public.protect_transfer_pix_agenda_release();

-- Do not allow a generic "paid" flag to substitute for the verified Pix.
CREATE FUNCTION public.protect_transfer_pix_dispatch()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF OLD.hold_expires_at IS NOT NULL AND NEW.hold_expires_at IS NULL
    AND EXISTS (SELECT 1 FROM public.transfer_fleet_pix_windows WHERE booking_id=OLD.booking_id)
    AND NOT EXISTS (SELECT 1 FROM public.transfer_fleet_pix_verifications
      WHERE booking_id=OLD.booking_id AND state='verified_paid')
  THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_protect_transfer_pix_dispatch
BEFORE UPDATE OF hold_expires_at ON public.transfer_fleet_allocations
FOR EACH ROW EXECUTE FUNCTION public.protect_transfer_pix_dispatch();

CREATE FUNCTION public.settle_transfer_pix_agenda(p_booking uuid,p_payment_id text,p_outcome text,p_paid_at timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  v public.transfer_fleet_pix_verifications%ROWTYPE;
  w public.transfer_fleet_pix_windows%ROWTYPE;
  t timestamptz;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id=p_booking FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id FOR UPDATE;
  SELECT * INTO v FROM public.transfer_fleet_pix_verifications WHERE booking_id=b.id FOR UPDATE;
  IF NOT FOUND OR v.gateway_payment_id IS NULL OR v.gateway_payment_id IS DISTINCT FROM p_payment_id THEN
    RETURN 'not_found';
  END IF;
  IF v.state IN ('verified_paid','verified_unpaid') THEN
    IF p_outcome=v.state AND p_paid_at IS NOT DISTINCT FROM v.paid_at THEN RETURN 'already_recorded'; END IF;
    RETURN 'manual_review';
  END IF;
  SELECT * INTO STRICT w FROM public.transfer_fleet_pix_windows WHERE booking_id=b.id;
  t:=clock_timestamp();
  IF p_outcome='unresolved' AND p_paid_at IS NULL THEN RETURN 'unresolved'; END IF;
  IF p_outcome='verified_paid' AND p_paid_at>=w.planned_at AND p_paid_at<=w.pix_expires_at AND p_paid_at<=t
      AND t<w.reconcile_until AND a.released_at IS NULL AND a.assignment_id IS NULL
      AND b.status_commercial IN ('awaiting_payment','paid') AND b.total_amount*100=v.amount_cents
  THEN
    UPDATE public.transfer_fleet_pix_verifications SET state='verified_paid',paid_at=p_paid_at,updated_at=t WHERE booking_id=b.id;
    RETURN 'verified_paid';
  END IF;
  IF p_outcome='verified_unpaid' AND p_paid_at IS NULL AND t>=w.pix_expires_at AND a.assignment_id IS NULL
      AND b.status_commercial IN ('awaiting_payment','cancelled','expired') AND b.payment_status IN ('pending','failed','expired')
  THEN
    UPDATE public.transfer_fleet_pix_verifications SET state='verified_unpaid',updated_at=t WHERE booking_id=b.id;
    UPDATE public.transfer_fleet_allocations SET released_at=t,release_reason='hold_expired'
      WHERE booking_id=b.id AND released_at IS NULL;
    RETURN 'verified_unpaid';
  END IF;
  UPDATE public.transfer_fleet_pix_verifications SET state='review',updated_at=t WHERE booking_id=b.id;
  RETURN 'manual_review';
END $$;

REVOKE ALL ON FUNCTION public.protect_transfer_pix_agenda_release(),public.protect_transfer_pix_dispatch()
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.arm_transfer_pix_agenda(uuid,uuid),public.bind_transfer_pix_agenda(uuid,uuid,text),
 public.settle_transfer_pix_agenda(uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.arm_transfer_pix_agenda(uuid,uuid),public.bind_transfer_pix_agenda(uuid,uuid,text),
 public.settle_transfer_pix_agenda(uuid,text,text,timestamptz) TO service_role;

CREATE FUNCTION public.read_transfer_pix_agenda_attempt(p_booking uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object('bookingId',w.booking_id,'paymentId',v.gateway_payment_id,
    'provider','mercadopago','currency','BRL','collectorId',v.collector_id,'amountCents',v.amount_cents,
    'plannedAt',w.planned_at,'pixExpiresAt',w.pix_expires_at,'holdUntil',w.reconcile_until)
  FROM public.transfer_fleet_pix_windows w JOIN public.transfer_fleet_pix_verifications v USING(booking_id)
  WHERE w.booking_id=p_booking AND v.gateway_payment_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.read_transfer_pix_agenda_attempt(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_transfer_pix_agenda_attempt(uuid) TO service_role;
