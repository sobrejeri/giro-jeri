DO $$
DECLARE
  buyer uuid := '70000000-0000-4000-8000-000000000001';
  stranger uuid := '70000000-0000-4000-8000-000000000003';
  regular uuid := '70000000-0000-4000-8000-000000000010';
  found jsonb;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Only run in a disposable fixture';
  END IF;
  IF has_function_privilege('anon','public.accept_transfer_quote(uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.accept_transfer_quote(uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.accept_transfer_quote(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected function permissions';
  END IF;
  IF accept_transfer_quote(regular,stranger)->>'state' <> 'not_found'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000011',buyer)->>'state' <> 'expired'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000012',buyer)->>'state' <> 'too_late'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000013',buyer)->>'state' <> 'unavailable'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000014',buyer)->>'state' <> 'unavailable'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000015',buyer)->>'state' <> 'manual_review'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000016',buyer)->>'state' <> 'unavailable'
    OR accept_transfer_quote('70000000-0000-4000-8000-000000000017',buyer)->>'state' <> 'too_late' THEN
    RAISE EXCEPTION 'Ineligible quote was not blocked';
  END IF;
  IF EXISTS (SELECT FROM bookings) THEN RAISE EXCEPTION 'No invalid quote should reserve'; END IF;

  ALTER TABLE bookings ADD CONSTRAINT fixture_insertion_failure CHECK (total_amount<1);
  BEGIN
    PERFORM accept_transfer_quote(regular,buyer);
    RAISE EXCEPTION 'Expected the booking insert to fail';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF NOT EXISTS (SELECT FROM transfer_quotes WHERE id=regular AND status='quoted' AND booking_id IS NULL) THEN
    RAISE EXCEPTION 'Failed booking creation must not consume the quote';
  END IF;
  ALTER TABLE bookings DROP CONSTRAINT fixture_insertion_failure;
END $$;
