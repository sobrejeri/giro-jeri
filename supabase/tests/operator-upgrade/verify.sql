DO $$
DECLARE
  f public.fixture_operator_upgrade%ROWTYPE;
  reading jsonb;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'Disposable fixture only'; END IF;
  SELECT * INTO STRICT f FROM public.fixture_operator_upgrade;
  IF NOT EXISTS(
    SELECT 1 FROM public.bookings b JOIN public.transfer_private_pix_pilot p ON p.booking_id=b.id
    JOIN public.transfer_fleet_pix_verifications v ON v.booking_id=b.id
    JOIN public.transfer_fleet_allocations a ON a.booking_id=b.id
    WHERE b.id=f.booking_id AND to_jsonb(p)=f.pilot AND to_jsonb(v)=f.receipt
      AND jsonb_build_object('commercial',b.status_commercial,'operational',b.status_operational,'payment',b.payment_status)=f.booking_status
      AND a.assignment_id IS NULL AND a.released_at IS NULL
  ) THEN RAISE EXCEPTION 'Installation changed the reconciled pilot or its protected slot'; END IF;
  IF EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key IN
    ('private_transfer_pix_pilot_enabled','transfer_quote_fleet_hold_enabled','transfer_fleet_dispatch_enabled','transfer_fleet_pix_window_test_enabled')
    AND setting_value='true')
    OR public.claim_private_transfer_pix_pilot(f.booking_id,f.buyer_id,'500000')->>'state' IS DISTINCT FROM 'disabled'
    OR public.dispatch_paid_transfer_fleet(f.booking_id,f.operator_id,f.driver_id,f.vehicle_id) IS DISTINCT FROM 'disabled'
    OR public.read_managed_transfer_completion_pin(f.booking_id,f.buyer_id)?'pin'
  THEN RAISE EXCEPTION 'Installation enabled a commercial control or exposed a PIN'; END IF;
  reading:=public.read_private_transfer_pix_pilot_attempt(f.booking_id,f.buyer_id);
  IF reading->>'paymentId' IS DISTINCT FROM '599932' OR reading->>'amountCents' IS DISTINCT FROM '100'
    OR public.read_private_transfer_pix_pilot_attempt(f.booking_id,f.operator_id) IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.payments WHERE booking_id=f.booking_id)
    OR EXISTS(SELECT 1 FROM public.operational_assignments WHERE booking_id=f.booking_id)
  THEN RAISE EXCEPTION 'Existing private payment lookup no longer compatible or side effects detected'; END IF;
END $$;
