DO $$
DECLARE
  op uuid:='81000000-0000-4000-8000-000000000001';
  buyer uuid:='81000000-0000-4000-8000-000000000005';
  first_booking uuid:='81000000-0000-4000-8000-000000000035';
  second_booking uuid:='81000000-0000-4000-8000-000000000036';
  second_quote uuid:='81000000-0000-4000-8000-000000000136';
  pin text;
  wrong_pin text;
  started text;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  INSERT INTO public.users VALUES(buyer,'tourist',true);
  UPDATE public.bookings SET user_id=buyer WHERE id=first_booking;
  started := public.dispatch_paid_transfer_fleet(first_booking,op,
    '81000000-0000-4000-8000-000000000014','81000000-0000-4000-8000-000000000016');
  IF started NOT IN ('dispatched','already_dispatched') THEN RAISE EXCEPTION 'could not stage paid fixture'; END IF;
  IF public.complete_managed_transfer_pin(first_booking,op,NULL) IS DISTINCT FROM 'not_started'
    OR public.read_managed_transfer_completion_pin(first_booking,buyer)->>'state' IS DISTINCT FROM 'unavailable'
    OR has_function_privilege('authenticated','public.read_managed_transfer_completion_pin(uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.complete_managed_transfer_pin(uuid,uuid,text)','EXECUTE')
  THEN RAISE EXCEPTION 'premature completion or PIN visibility'; END IF;

  UPDATE public.bookings SET status_operational='in_progress' WHERE id=first_booking;
  pin := public.read_managed_transfer_completion_pin(first_booking,buyer)->>'pin';
  wrong_pin := CASE WHEN pin='1000' THEN '1001' ELSE '1000' END;
  IF pin IS NULL OR pin !~ '^[0-9]{4}$'
    OR public.read_managed_transfer_completion_pin(first_booking,op)->>'state' IS DISTINCT FROM 'unavailable'
    OR (SELECT completion_pin FROM public.bookings WHERE id=first_booking) IS NOT NULL
  THEN RAISE EXCEPTION 'PIN not restricted to the owner'; END IF;

  IF public.complete_managed_transfer_pin(first_booking,op,NULL) IS DISTINCT FROM 'pin_required'
    OR public.complete_managed_transfer_pin(first_booking,op,wrong_pin) IS DISTINCT FROM 'pin_mismatch'
  THEN RAISE EXCEPTION 'incorrect PIN accepted'; END IF;
  started := public.complete_managed_transfer_pin(first_booking,op,pin);
  IF started IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION 'verified completion failed: %',started; END IF;
  started := public.complete_managed_transfer_pin(first_booking,op,pin);
  IF started IS DISTINCT FROM 'already_completed' THEN RAISE EXCEPTION 'completion retry failed: %',started; END IF;
  IF public.read_managed_transfer_completion_pin(first_booking,buyer)->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'completed service still has an active PIN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bookings b
    JOIN public.transfer_fleet_allocations a ON a.booking_id=b.id
    JOIN public.operational_assignments o ON o.id=a.assignment_id
    WHERE b.id=first_booking AND b.status_operational='completed' AND b.completion_confirmed_via='pin'
      AND o.assignment_status='completed' AND b.completed_at=a.completion_verified_at
      AND a.completion_secret IS NULL AND b.completion_pin IS NULL)
  THEN RAISE EXCEPTION 'completion did not commit atomically'; END IF;

  INSERT INTO public.bookings(id,booking_code,user_id,operator_id,service_type,booking_mode,service_id,service_date,service_time,people_count,status_commercial,status_operational,payment_status)
    VALUES(second_booking,'LOCKPIN36',buyer,op,'transfer','private',second_quote,'2099-01-02','12:00',4,'paid','awaiting_dispatch','approved');
  INSERT INTO public.transfer_quotes(id,booking_id,user_id,region_id,route_id,status)
    VALUES(second_quote,second_booking,buyer,'81000000-0000-4000-8000-000000000099','81000000-0000-4000-8000-000000000011','accepted');
  IF public.dispatch_paid_transfer_fleet(second_booking,op,
    '81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000015') IS DISTINCT FROM 'dispatched'
  THEN RAISE EXCEPTION 'could not stage lockout fixture'; END IF;
  UPDATE public.bookings SET status_operational='in_progress' WHERE id=second_booking;
  pin := public.read_managed_transfer_completion_pin(second_booking,buyer)->>'pin';
  wrong_pin := CASE WHEN pin='1000' THEN '1001' ELSE '1000' END;
  FOR i IN 1..4 LOOP
    IF public.complete_managed_transfer_pin(second_booking,op,wrong_pin) IS DISTINCT FROM 'pin_mismatch'
    THEN RAISE EXCEPTION 'unexpected PIN retry outcome'; END IF;
  END LOOP;
  IF public.complete_managed_transfer_pin(second_booking,op,wrong_pin) IS DISTINCT FROM 'pin_locked'
    OR public.complete_managed_transfer_pin(second_booking,op,pin) IS DISTINCT FROM 'pin_locked'
    OR (SELECT status_operational FROM public.bookings WHERE id=second_booking) IS DISTINCT FROM 'in_progress'
  THEN RAISE EXCEPTION 'lockout failed'; END IF;
END $$;
