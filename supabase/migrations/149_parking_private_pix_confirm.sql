-- Confirm only the isolated pilot after the backend verified the official
-- provider record. This never creates a physical hold, visit, PIN or payout.
ALTER TABLE public.parking_private_pix_pilot
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

CREATE OR REPLACE FUNCTION public.parking_confirm_private_pix(
  p_reservation_id uuid, p_buyer_id uuid, p_lot_id uuid, p_operator_id uuid,
  p_collector_id text, p_payment_id text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  r public.parking_reservations%ROWTYPE;
  lot public.parking_lots%ROWTYPE;
  claim public.parking_private_pix_pilot%ROWTYPE;
  verified_at timestamptz;
BEGIN
  SELECT * INTO r FROM public.parking_reservations WHERE id=p_reservation_id
    AND user_id=p_buyer_id AND lot_id=p_lot_id FOR UPDATE;
  IF NOT FOUND OR r.policy_snapshot->>'turiva_private_pilot' IS DISTINCT FROM 'r1-v1'
    OR r.commission_pct<>0 OR r.vehicle_type<>'carro' OR r.units<>1
    OR r.total_amount<>1.00 OR r.unit_price<>1.00 OR r.end_at-r.start_at<>interval '24 hours'
    OR r.entry_code IS NOT NULL OR r.entered_at IS NOT NULL THEN RETURN 'manual_review';
  END IF;

  SELECT * INTO lot FROM public.parking_lots WHERE id=r.lot_id FOR SHARE;
  IF NOT FOUND OR lot.is_active OR lot.capacity<>0 OR lot.name<>'[TESTE DOT] Unidade B'
    OR lot.owner_user_id IS DISTINCT FROM p_operator_id
    OR EXISTS (SELECT 1 FROM public.parking_payments WHERE reservation_id=r.id)
    OR EXISTS (SELECT 1 FROM public.parking_capacity_blocks WHERE reservation_id=r.id AND status='active')
    OR EXISTS (SELECT 1 FROM public.parking_stays WHERE reservation_id=r.id) THEN RETURN 'manual_review';
  END IF;

  SELECT * INTO claim FROM public.parking_private_pix_pilot WHERE slot='r1-v1' AND reservation_id=r.id
    AND collector_id=p_collector_id AND payment_id=p_payment_id AND amount_cents=100 AND currency='BRL'
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'manual_review'; END IF;
  IF claim.confirmed_at IS NOT NULL THEN
    IF r.status='confirmed' AND r.payment_status='paid' THEN RETURN 'already_confirmed'; END IF;
    RETURN 'manual_review';
  END IF;
  IF r.status<>'accepted_awaiting_payment' OR r.payment_status<>'none'
    OR r.start_at<=clock_timestamp() THEN RETURN 'manual_review'; END IF;

  verified_at := clock_timestamp();
  UPDATE public.parking_reservations SET status='confirmed', payment_status='paid', updated_at=verified_at
    WHERE id=r.id;
  UPDATE public.parking_private_pix_pilot SET confirmed_at=verified_at WHERE slot=claim.slot;
  RETURN 'confirmed';
END $$;

REVOKE ALL ON FUNCTION public.parking_confirm_private_pix(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parking_confirm_private_pix(uuid,uuid,uuid,uuid,text,text) TO service_role;
