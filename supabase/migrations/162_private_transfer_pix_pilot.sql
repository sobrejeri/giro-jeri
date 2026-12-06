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
  SELECT * INTO w FROM public.transfer_fleet_pix_windows WHERE booking_id=b.id;
  IF NOT FOUND OR w.pix_expires_at<=t+interval '30 minutes'
     OR w.reconcile_until>p.authorized_until
     OR w.pix_expires_at IS DISTINCT FROM b.acceptance_expires_at
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id FOR UPDATE;
  IF NOT FOUND OR a.released_at IS NOT NULL OR a.assignment_id IS NOT NULL
     OR a.hold_expires_at IS DISTINCT FROM w.reconcile_until OR lower(a.booked_during)<=p.authorized_until
     OR w.pix_expires_at<=clock_timestamp()+interval '30 minutes'
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;

  -- Consumed before trying the external request. An ambiguous POST must not
  -- lead to another claim. Also create the existing calendar protection.
  UPDATE public.transfer_private_pix_pilot SET request_key=w.request_key,claimed_at=t WHERE slot=p.slot;
  INSERT INTO public.transfer_fleet_pix_verifications(booking_id,collector_id,amount_cents)
    VALUES(b.id,p.collector_id,100);
  RETURN jsonb_build_object('state','claimed','request_key',w.request_key,
    'pix_expires_at',w.pix_expires_at,'amount_cents',100);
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
