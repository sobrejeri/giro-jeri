-- Apply only to the local fixture with one claimed slot and two reservations.
BEGIN;
DO $$
DECLARE
  attempt public.parking_private_pix_pilot%ROWTYPE;
  lot uuid := '30000000-0000-4000-8000-0000000000b1';
  operator uuid := '30000000-0000-4000-8000-000000000001';
  buyer uuid := '30000000-0000-4000-8000-000000000002';
  other_booking uuid;
  first_confirmation timestamptz;
BEGIN
  IF current_database() <> 'turiva_park_pay_fixture_bootstrap' THEN
    RAISE EXCEPTION 'Only run in the private Pix fixture';
  END IF;
  SELECT * INTO STRICT attempt FROM public.parking_private_pix_pilot;
  SELECT id INTO STRICT other_booking FROM parking_reservations
    WHERE code IN ('PILOT-VALID-A','PILOT-VALID-B') AND id<>attempt.reservation_id;
  IF has_function_privilege('anon','public.parking_confirm_private_pix(uuid,uuid,uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.parking_confirm_private_pix(uuid,uuid,uuid,uuid,text,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.parking_confirm_private_pix(uuid,uuid,uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected confirmation permissions';
  END IF;
  IF NOT parking_record_private_pix(attempt.reservation_id,attempt.idempotency_key,'10001') THEN
    RAISE EXCEPTION 'Could not seed the official charge ID';
  END IF;
  IF parking_confirm_private_pix(other_booking,buyer,lot,operator,'123456','10001') <> 'manual_review'
    OR parking_confirm_private_pix(attempt.reservation_id,buyer,lot,operator,'999888','10001') <> 'manual_review'
    OR parking_confirm_private_pix(attempt.reservation_id,buyer,lot,operator,'123456','10002') <> 'manual_review' THEN
    RAISE EXCEPTION 'Unrelated reservation or mismatched receipt was accepted';
  END IF;
  IF parking_confirm_private_pix(attempt.reservation_id,buyer,lot,operator,'123456','10001') <> 'confirmed' THEN
    RAISE EXCEPTION 'Original reservation could not be confirmed';
  END IF;
  SELECT confirmed_at INTO STRICT first_confirmation FROM public.parking_private_pix_pilot;
  IF first_confirmation IS NULL OR parking_confirm_private_pix(attempt.reservation_id,buyer,lot,operator,'123456','10001') <> 'already_confirmed' THEN
    RAISE EXCEPTION 'Verified payment could not be checked again';
  END IF;
  IF (SELECT confirmed_at FROM public.parking_private_pix_pilot) IS DISTINCT FROM first_confirmation
    OR (SELECT count(*) FROM parking_reservations WHERE payment_status='paid') <> 1
    OR NOT EXISTS (SELECT 1 FROM parking_reservations
      WHERE id=attempt.reservation_id AND payment_status='paid' AND status='confirmed' AND entry_code IS NULL)
    OR EXISTS (SELECT 1 FROM parking_payments)
    OR EXISTS (SELECT 1 FROM parking_capacity_blocks)
    OR EXISTS (SELECT 1 FROM parking_stays) THEN
    RAISE EXCEPTION 'Confirmation changed a non-pilot reservation or created operational effects';
  END IF;
END $$;
ROLLBACK;
