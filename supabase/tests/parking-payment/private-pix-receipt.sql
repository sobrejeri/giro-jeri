-- Only use the disposable fixture after the single atomic claim.
BEGIN;
DO $$
DECLARE
  attempt public.parking_private_pix_pilot%ROWTYPE;
BEGIN
  IF current_database() <> 'turiva_park_pay_fixture_bootstrap' THEN
    RAISE EXCEPTION 'Only run in the private Pix fixture';
  END IF;
  SELECT * INTO STRICT attempt FROM public.parking_private_pix_pilot;
  IF has_function_privilege('anon','public.parking_record_private_pix(uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.parking_record_private_pix(uuid,uuid,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.parking_record_private_pix(uuid,uuid,text)','EXECUTE')
    OR has_table_privilege('service_role','public.parking_private_pix_pilot','UPDATE') THEN
    RAISE EXCEPTION 'Unexpected receipt permissions';
  END IF;
  IF parking_record_private_pix(attempt.reservation_id,gen_random_uuid(),'10001')
    OR parking_record_private_pix(attempt.reservation_id,attempt.idempotency_key,'invalid') THEN
    RAISE EXCEPTION 'Invalid receipt was accepted';
  END IF;
  IF NOT parking_record_private_pix(attempt.reservation_id,attempt.idempotency_key,'10001') THEN
    RAISE EXCEPTION 'Valid receipt was not attached';
  END IF;
  IF NOT parking_record_private_pix(attempt.reservation_id,attempt.idempotency_key,'10001') THEN
    RAISE EXCEPTION 'Same receipt should be idempotent';
  END IF;
  IF parking_record_private_pix(attempt.reservation_id,attempt.idempotency_key,'10002') THEN
    RAISE EXCEPTION 'Receipt was replaced';
  END IF;
  IF (SELECT payment_id FROM public.parking_private_pix_pilot) IS DISTINCT FROM '10001'
    OR EXISTS (SELECT 1 FROM parking_payments)
    OR EXISTS (SELECT 1 FROM parking_reservations WHERE payment_status<>'none') THEN
    RAISE EXCEPTION 'Receipt not bound to one claim or leaked to the commercial flow';
  END IF;
END $$;
ROLLBACK;
