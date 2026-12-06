-- One real, assisted R$1 pilot per database, never a commercial payment.
-- No gateway call or change of reservation/payment state takes place here.
CREATE TABLE IF NOT EXISTS public.parking_private_pix_pilot (
  slot text PRIMARY KEY DEFAULT 'r1-v1' CHECK (slot = 'r1-v1'),
  reservation_id uuid NOT NULL UNIQUE REFERENCES public.parking_reservations(id) ON DELETE RESTRICT,
  collector_id text NOT NULL CHECK (collector_id ~ '^[1-9][0-9]{2,19}$'),
  amount_cents integer NOT NULL DEFAULT 100 CHECK (amount_cents = 100),
  currency text NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
  idempotency_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.parking_private_pix_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parking_private_pix_pilot FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.parking_private_pix_pilot TO service_role;

CREATE OR REPLACE FUNCTION public.parking_claim_private_pix(
  p_reservation_id uuid, p_buyer_id uuid, p_lot_id uuid, p_operator_id uuid, p_collector_id text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  r public.parking_reservations%ROWTYPE;
  lot public.parking_lots%ROWTYPE;
  claim_key uuid;
  qr_expiry timestamptz := clock_timestamp() + interval '35 minutes';
BEGIN
  IF p_reservation_id IS NULL OR p_lot_id IS NULL OR p_operator_id IS NULL OR p_buyer_id IS NULL
     OR p_buyer_id = p_operator_id OR p_collector_id IS NULL
     OR p_collector_id !~ '^[1-9][0-9]{2,19}$' THEN
    RETURN jsonb_build_object('result','unavailable');
  END IF;

  SELECT * INTO r FROM public.parking_reservations
    WHERE id=p_reservation_id AND user_id=p_buyer_id AND lot_id=p_lot_id FOR UPDATE;
  IF NOT FOUND OR r.policy_snapshot->>'turiva_private_pilot' IS DISTINCT FROM 'r1-v1'
     OR r.commission_pct<>0 OR r.vehicle_type<>'carro' OR r.units<>1
     OR r.total_amount<>1.00 OR r.unit_price<>1.00
     OR r.end_at - r.start_at <> interval '24 hours'
     OR r.start_at<=qr_expiry
     OR r.status<>'accepted_awaiting_payment' OR r.payment_status<>'none'
     OR r.payment_deadline_at IS NULL OR r.payment_deadline_at<=qr_expiry THEN
    RETURN jsonb_build_object('result','unavailable');
  END IF;

  SELECT * INTO lot FROM public.parking_lots WHERE id=r.lot_id FOR SHARE;
  IF NOT FOUND OR lot.is_active OR lot.capacity<>0 OR lot.name<>'[TESTE DOT] Unidade B'
     OR lot.owner_user_id<>p_operator_id
     OR EXISTS (SELECT 1 FROM public.parking_payments WHERE reservation_id=r.id) THEN
    RETURN jsonb_build_object('result','unavailable');
  END IF;

  -- A global one-shot slot prevents a retry even if the operator changes the
  -- configured reservation or the process loses the gateway response.
  INSERT INTO public.parking_private_pix_pilot (reservation_id,collector_id)
    VALUES (r.id,p_collector_id)
    ON CONFLICT (slot) DO NOTHING RETURNING idempotency_key INTO claim_key;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','already_claimed');
  END IF;
  RETURN jsonb_build_object('result','claimed','idempotency_key',claim_key,'expires_at',qr_expiry);
END $$;

REVOKE ALL ON FUNCTION public.parking_claim_private_pix(uuid,uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parking_claim_private_pix(uuid,uuid,uuid,uuid,text) TO service_role;
