-- Persist only the provider's payment ID in the private pilot slot. The
-- authenticated gateway response, payer information and QR are never stored.
ALTER TABLE public.parking_private_pix_pilot
  ADD COLUMN IF NOT EXISTS payment_id text CHECK (payment_id ~ '^[1-9][0-9]{0,19}$');

CREATE OR REPLACE FUNCTION public.parking_record_private_pix(
  p_reservation_id uuid, p_idempotency_key uuid, p_payment_id text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF p_payment_id IS NULL OR p_payment_id !~ '^[1-9][0-9]{0,19}$' THEN RETURN false; END IF;
  UPDATE public.parking_private_pix_pilot SET payment_id = p_payment_id
    WHERE slot = 'r1-v1' AND reservation_id = p_reservation_id AND idempotency_key = p_idempotency_key
      AND (payment_id IS NULL OR payment_id = p_payment_id);
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.parking_record_private_pix(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parking_record_private_pix(uuid,uuid,text) TO service_role;
