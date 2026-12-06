BEGIN;
DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  op uuid:='81000000-0000-4000-8000-000000000001';
  d uuid:='81000000-0000-4000-8000-000000000013';
  v uuid:='81000000-0000-4000-8000-000000000015';
  q1 uuid:='81000000-0000-4000-8000-000000000194';
  q2 uuid:='81000000-0000-4000-8000-000000000195';
  b1 uuid;
  b2 uuid;
  key1 uuid;
  key2 uuid;
  old_time timestamptz;
  current_paid timestamptz;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  IF has_function_privilege('authenticated','public.settle_transfer_pix_agenda(uuid,text,text,timestamptz)','EXECUTE')
     OR has_function_privilege('authenticated','public.read_transfer_pix_agenda_attempt(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Excessive reconciliation privileges'; END IF;
  INSERT INTO public.system_settings VALUES('transfer_fleet_pix_test_collector_id','500000');
  INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
  SELECT id,tstzrange('2099-01-06 11:00:00+00','2099-01-06 22:00:00+00','[)') FROM (VALUES(d),(v)) ids(id);
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
    quoted_price,people_count,quoted_by_user_id)
  SELECT id,buyer,'81000000-0000-4000-8000-000000000011','quoted',clock_timestamp()+interval '1 day',
    '2099-01-06',slot,150,4,op FROM (VALUES(q1,'09:00'::time),(q2,'12:00'::time)) s(id,slot);
  INSERT INTO public.transfer_quote_fleet_candidates SELECT id,d,v FROM public.transfer_quotes WHERE id IN (q1,q2);
  b1 := (public.accept_transfer_quote_with_hold(q1,buyer,d,v)->>'booking_id')::uuid;
  b2 := (public.accept_transfer_quote_with_hold(q2,buyer,d,v)->>'booking_id')::uuid;
  key1 := (public.plan_transfer_fleet_pix_window(b1,buyer)->>'request_key')::uuid;
  key2 := (public.plan_transfer_fleet_pix_window(b2,buyer)->>'request_key')::uuid;
  IF public.arm_transfer_pix_agenda(b1,op) IS DISTINCT FROM 'not_found'
     OR public.arm_transfer_pix_agenda(b1,buyer) IS DISTINCT FROM 'armed'
     OR public.arm_transfer_pix_agenda(b2,buyer) IS DISTINCT FROM 'armed'
  THEN RAISE EXCEPTION 'Wrong owner or failed arm'; END IF;
  IF public.read_transfer_pix_test_issuance(b1,op) IS NOT NULL
     OR public.read_transfer_pix_test_issuance(b1,buyer)->>'requestKey' IS DISTINCT FROM key1::text
     OR public.read_transfer_pix_test_issuance(b1,buyer)->>'amountCents' IS DISTINCT FROM '15000'
     OR has_function_privilege('authenticated','public.read_transfer_pix_test_issuance(uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Invalid ownership, grants or amount in issuance fixture'; END IF;
  IF public.bind_transfer_pix_agenda(b1,key1,'500001') IS DISTINCT FROM 'bound'
     OR public.bind_transfer_pix_agenda(b2,key2,'500002') IS DISTINCT FROM 'bound'
     OR public.bind_transfer_pix_agenda(b2,key2,'500003') IS DISTINCT FROM 'manual_review'
     OR public.settle_transfer_pix_agenda(b1,'500002','verified_unpaid',NULL) IS DISTINCT FROM 'not_found'
  THEN RAISE EXCEPTION 'Provider link not unique'; END IF;
  IF public.read_transfer_pix_test_issuance(b1,buyer) IS NOT NULL
  THEN RAISE EXCEPTION 'A bound payment must not be issuable again'; END IF;
  IF public.read_transfer_pix_agenda_attempt(b1)->>'collectorId' IS DISTINCT FROM '500000'
     OR public.read_transfer_pix_agenda_attempt(b1)->>'amountCents' IS DISTINCT FROM '15000'
  THEN RAISE EXCEPTION 'Incorrect trusted attempt'; END IF;

  old_time:=clock_timestamp()-interval '37 minutes';
  UPDATE public.transfer_fleet_pix_windows SET planned_at=old_time,pix_expires_at=old_time+interval '31 minutes',
    reconcile_until=old_time+interval '36 minutes' WHERE booking_id=b1;
  UPDATE public.transfer_fleet_allocations SET hold_expires_at=old_time+interval '36 minutes' WHERE booking_id=b1;
  PERFORM public.expire_transfer_fleet_holds_for_pair(d,v);
  UPDATE public.bookings SET status_commercial='cancelled' WHERE id=b1;
  IF public.settle_transfer_pix_agenda(b1,'500001','unresolved',NULL) IS DISTINCT FROM 'unresolved'
     OR EXISTS (SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=b1 AND released_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Unresolved payment freed the slot'; END IF;
  IF public.settle_transfer_pix_agenda(b1,'500001','verified_unpaid',NULL) IS DISTINCT FROM 'verified_unpaid'
  THEN RAISE EXCEPTION 'Valid unpaid evidence not accepted'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=b1 AND released_at IS NOT NULL)
     OR public.settle_transfer_pix_agenda(b1,'500001','verified_unpaid',NULL) IS DISTINCT FROM 'already_recorded'
  THEN RAISE EXCEPTION 'Verified unpaid evidence did not release exactly once'; END IF;

  UPDATE public.bookings SET status_commercial='paid',payment_status='approved' WHERE id=b2;
  IF public.dispatch_paid_transfer_fleet(b2,op,d,v) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Booking flags alone bypassed Pix evidence'; END IF;
  current_paid:=clock_timestamp();
  IF public.settle_transfer_pix_agenda(b2,'500002','verified_paid',current_paid) IS DISTINCT FROM 'verified_paid'
  THEN RAISE EXCEPTION 'Timely test evidence not stored'; END IF;
  IF public.dispatch_paid_transfer_fleet(b2,op,d,v) IS DISTINCT FROM 'dispatched'
  THEN RAISE EXCEPTION 'Valid payment fixture could not dispatch'; END IF;
END $$;
ROLLBACK;
