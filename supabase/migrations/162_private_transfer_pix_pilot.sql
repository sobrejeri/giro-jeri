-- Private R$1 transfer pilot. This migration creates no authorization and
-- registers no gateway caller. It never touches parking or live checkout.
CREATE TABLE public.transfer_private_pix_pilot (
  slot text PRIMARY KEY CHECK (slot='r1-transfer-v1'),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operator_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  collector_id text NOT NULL CHECK (collector_id ~ '^[1-9][0-9]{2,19}$'),
  authorized_at timestamptz NOT NULL,
  authorized_until timestamptz NOT NULL,
  request_key uuid UNIQUE,
  claimed_at timestamptz,
  CHECK (buyer_id<>operator_id AND isfinite(authorized_at) AND isfinite(authorized_until)
    AND authorized_until>authorized_at AND authorized_until<=authorized_at+interval '2 hours'),
  CHECK ((request_key IS NULL)=(claimed_at IS NULL)),
  CHECK (claimed_at IS NULL OR (claimed_at>=authorized_at AND claimed_at<authorized_until))
);
ALTER TABLE public.transfer_private_pix_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transfer_private_pix_pilot FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.claim_private_transfer_pix_pilot(p_booking uuid,p_buyer uuid,p_verified_collector text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  p public.transfer_private_pix_pilot%ROWTYPE;
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  w public.transfer_fleet_pix_windows%ROWTYPE;
  t timestamptz;
  quote_limit timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key='private_transfer_pix_pilot_enabled'
                 AND setting_value='true') THEN RETURN jsonb_build_object('state','disabled'); END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking AND user_id=p_buyer FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  SELECT * INTO p FROM public.transfer_private_pix_pilot WHERE slot='r1-transfer-v1'
    AND booking_id=b.id AND buyer_id=b.user_id AND operator_id=b.operator_id FOR UPDATE;
  IF NOT FOUND OR p.collector_id IS DISTINCT FROM p_verified_collector
    THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  IF p.claimed_at IS NOT NULL THEN RETURN jsonb_build_object('state','already_claimed'); END IF;
  t:=clock_timestamp();
  IF p.authorized_at>t OR p.authorized_until<=t
     OR b.service_type IS DISTINCT FROM 'transfer' OR b.booking_mode IS DISTINCT FROM 'private'
     OR b.status_commercial IS DISTINCT FROM 'awaiting_payment' OR b.payment_status IS DISTINCT FROM 'pending'
     OR b.total_amount IS DISTINCT FROM 1.00 OR b.people_count IS DISTINCT FROM 1
     OR to_jsonb(b)->>'order_group_id' IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_buyer AND is_active IS TRUE AND user_type='tourist')
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=p.operator_id AND is_active IS TRUE AND user_type='operator')
     OR NOT EXISTS (SELECT 1 FROM public.transfer_quotes q WHERE q.id=b.service_id AND q.booking_id=b.id
        AND q.user_id=p_buyer AND q.status='accepted' AND q.quoted_price=1.00)
     OR EXISTS (SELECT 1 FROM public.payments WHERE booking_id=b.id)
     OR EXISTS (SELECT 1 FROM public.operational_assignments WHERE booking_id=b.id)
     OR EXISTS (SELECT 1 FROM public.transfer_fleet_pix_verifications WHERE booking_id=b.id)
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id FOR UPDATE;
  IF NOT FOUND OR a.released_at IS NOT NULL OR a.assignment_id IS NOT NULL OR a.hold_expires_at IS NULL
     OR a.hold_expires_at IS DISTINCT FROM b.acceptance_expires_at
     OR EXISTS (SELECT 1 FROM public.transfer_fleet_pix_windows WHERE booking_id=b.id)
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  SELECT q.expires_at INTO quote_limit FROM public.transfer_quotes q
    JOIN public.transfer_routes r ON r.id=q.route_id AND r.is_active
    JOIN public.transfers s ON s.id=r.transfer_id AND s.is_active
    JOIN public.transfer_fleet_route_rules rules ON rules.route_id=r.id
    WHERE q.id=b.service_id AND q.booking_id=b.id AND q.status='accepted'
      AND ((b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza')=lower(a.booked_during)
      AND upper(a.booked_during)=lower(a.booked_during)+make_interval(mins=>rules.duration_minutes+rules.turnaround_minutes);
  t:=clock_timestamp();
  IF NOT FOUND OR quote_limit IS NULL OR a.hold_expires_at<=t
     OR t+interval '36 minutes'>p.authorized_until OR t+interval '36 minutes'>quote_limit
     OR lower(a.booked_during)<=p.authorized_until
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  -- This path never enables or borrows the sandbox issuance switch.
  INSERT INTO public.transfer_fleet_pix_windows(booking_id,planned_at,pix_expires_at,reconcile_until)
    VALUES(b.id,t,t+interval '31 minutes',t+interval '36 minutes') RETURNING * INTO w;
  UPDATE public.transfer_fleet_allocations SET hold_expires_at=w.reconcile_until WHERE booking_id=b.id;
  UPDATE public.bookings SET acceptance_expires_at=w.pix_expires_at WHERE id=b.id;

  -- Consumed before trying the external request. An ambiguous POST must not
  -- lead to another claim. Also create the existing calendar protection.
  UPDATE public.transfer_private_pix_pilot SET request_key=w.request_key,claimed_at=t WHERE slot=p.slot;
  INSERT INTO public.transfer_fleet_pix_verifications(booking_id,collector_id,amount_cents)
    VALUES(b.id,p.collector_id,100);
  RETURN jsonb_build_object('state','claimed','request_key',w.request_key,
    'planned_at',w.planned_at,'pix_expires_at',w.pix_expires_at,'hold_until',w.reconcile_until,'amount_cents',100);
END $$;
REVOKE ALL ON FUNCTION public.claim_private_transfer_pix_pilot(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_private_transfer_pix_pilot(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.block_private_transfer_pilot_dispatch()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.transfer_private_pix_pilot WHERE booking_id=NEW.booking_id) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='private_transfer_pix_pilot_has_no_physical_dispatch';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_block_private_transfer_pilot_dispatch
BEFORE INSERT OR UPDATE OF booking_id ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION public.block_private_transfer_pilot_dispatch();
REVOKE ALL ON FUNCTION public.block_private_transfer_pilot_dispatch() FROM PUBLIC,anon,authenticated,service_role;

-- Can be checked privately even after the issuance window closes. Disabling
-- new issuance must not stop verification of an existing pilot transaction.
CREATE FUNCTION public.read_private_transfer_pix_pilot_attempt(p_booking uuid,p_buyer uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object('bookingId',p.booking_id,'paymentId',v.gateway_payment_id,
    'provider','mercadopago','currency','BRL','collectorId',p.collector_id,'amountCents',100,
    'plannedAt',w.planned_at,'pixExpiresAt',w.pix_expires_at,'holdUntil',w.reconcile_until)
  FROM public.transfer_private_pix_pilot p
  JOIN public.bookings b ON b.id=p.booking_id AND b.user_id=p.buyer_id
  JOIN public.transfer_fleet_pix_windows w ON w.booking_id=b.id AND w.request_key=p.request_key
  JOIN public.transfer_fleet_pix_verifications v ON v.booking_id=b.id AND v.collector_id=p.collector_id AND v.amount_cents=100
  WHERE p.booking_id=p_booking AND p.buyer_id=p_buyer AND p.claimed_at IS NOT NULL
    AND v.gateway_payment_id IS NOT NULL AND b.service_type='transfer' AND b.total_amount=1.00
$$;
REVOKE ALL ON FUNCTION public.read_private_transfer_pix_pilot_attempt(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_private_transfer_pix_pilot_attempt(uuid,uuid) TO service_role;

-- Safe preview before the buyer clicks. Returns no account or payer data.
CREATE FUNCTION public.read_private_transfer_pix_pilot_preview(p_booking uuid,p_buyer uuid,p_collector text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object('claimed',p.claimed_at IS NOT NULL,'can_issue',
    p.claimed_at IS NULL AND p.authorized_at<=statement_timestamp()
    AND p.authorized_until>statement_timestamp()+interval '36 minutes'
    AND b.status_commercial='awaiting_payment' AND b.payment_status='pending'
    AND EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key='private_transfer_pix_pilot_enabled' AND setting_value='true'))
  FROM public.transfer_private_pix_pilot p JOIN public.bookings b ON b.id=p.booking_id AND b.user_id=p.buyer_id
  WHERE p.booking_id=p_booking AND p.buyer_id=p_buyer AND p.collector_id=p_collector
    AND b.service_type='transfer' AND b.total_amount=1.00
$$;
REVOKE ALL ON FUNCTION public.read_private_transfer_pix_pilot_preview(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_private_transfer_pix_pilot_preview(uuid,uuid,text) TO service_role;
