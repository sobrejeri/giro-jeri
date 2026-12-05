-- Claim exactly one initial parking charge at a time, across web processes
-- and payment methods. A pending/approved older attempt also blocks a claim.
CREATE OR REPLACE FUNCTION public.parking_claim_initial_payment(
  p_reservation_id uuid, p_buyer_id uuid, p_gateway text, p_amount numeric
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  r public.parking_reservations%ROWTYPE;
  a public.parking_payments%ROWTYPE;
BEGIN
  IF p_gateway IS NULL OR p_gateway NOT IN ('pagarme','mercadopago')
     OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 99999999.99 THEN
    RETURN jsonb_build_object('result','invalid');
  END IF;
  SELECT * INTO r FROM public.parking_reservations WHERE id=p_reservation_id FOR UPDATE;
  IF NOT FOUND OR p_buyer_id IS DISTINCT FROM r.user_id THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF r.payment_status='paid' OR r.status IN ('confirmed','in_lot','completed') THEN
    RETURN jsonb_build_object('result','already');
  END IF;
  IF r.status<>'accepted_awaiting_payment' OR (r.payment_deadline_at IS NOT NULL AND r.payment_deadline_at <= clock_timestamp()) THEN
    RETURN jsonb_build_object('result','unavailable');
  END IF;

  SELECT * INTO a FROM public.parking_payments
    WHERE reservation_id=r.id AND status IN ('approved','pending')
    ORDER BY (status='approved') DESC, created_at DESC, id
    LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('result',CASE WHEN a.status='approved' THEN 'review' ELSE 'pending' END,
      'id',a.id,'gateway',a.gateway,'external_ref',a.external_ref,
      'raw_response',CASE WHEN a.gateway='mercadopago' AND p_gateway='mercadopago' AND a.status='pending' THEN a.raw_response END);
  END IF;

  INSERT INTO public.parking_payments(reservation_id,gateway,amount,idempotency_key,status)
    VALUES (r.id,p_gateway,p_amount,'parking-initial-'||gen_random_uuid()::text,'pending') RETURNING * INTO a;
  RETURN jsonb_build_object('result','claimed','id',a.id);
END $$;

REVOKE ALL ON FUNCTION public.parking_claim_initial_payment(uuid,uuid,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parking_claim_initial_payment(uuid,uuid,text,numeric) TO service_role;
