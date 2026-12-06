-- A managed hold is not yet chargeable. Report the server deadline without
-- making a payment or exposing fleet details. For the current Turiva Pix API
-- the minimum provider expiry (30 min) exceeds this trial hold (max 15 min).
CREATE FUNCTION public.read_transfer_fleet_checkout_gate(p_booking_id uuid,p_buyer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id AND user_id=p_buyer_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','not_found'); END IF;
  IF b.service_type IS DISTINCT FROM 'transfer' THEN RETURN jsonb_build_object('state','unmanaged'); END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','unmanaged'); END IF;
  IF a.released_at IS NOT NULL OR a.hold_expires_at<=statement_timestamp() THEN
    RETURN jsonb_build_object('state','hold_expired');
  END IF;
  IF a.hold_expires_at IS NULL OR b.acceptance_expires_at IS DISTINCT FROM a.hold_expires_at
     OR b.status_commercial IS DISTINCT FROM 'awaiting_payment'
  THEN RETURN jsonb_build_object('state','manual_review'); END IF;
  RETURN jsonb_build_object('state','hold_active','hold_expires_at',a.hold_expires_at);
END $$;
REVOKE ALL ON FUNCTION public.read_transfer_fleet_checkout_gate(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_transfer_fleet_checkout_gate(uuid,uuid) TO service_role;
