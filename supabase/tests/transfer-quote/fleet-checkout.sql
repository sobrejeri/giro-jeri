BEGIN;
DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  qid uuid;
  booking uuid;
  result jsonb;
  held_until timestamptz;
  expired uuid;
  legacy uuid;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  IF has_function_privilege('authenticated','public.read_transfer_fleet_checkout_gate(uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.read_transfer_fleet_checkout_gate(uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Incorrect checkout privileges'; END IF;

  SELECT id INTO legacy FROM public.bookings WHERE service_id='70000000-0000-4000-8000-000000000010';
  SELECT booking_id INTO expired FROM public.transfer_quotes WHERE id='81000000-0000-4000-8000-000000000181';
  IF public.read_transfer_fleet_checkout_gate(legacy,buyer)->>'state' IS DISTINCT FROM 'unmanaged'
     OR public.read_transfer_fleet_checkout_gate(legacy,'70000000-0000-4000-8000-000000000003')->>'state'
        IS DISTINCT FROM 'not_found'
     OR public.read_transfer_fleet_checkout_gate(expired,buyer)->>'state' IS DISTINCT FROM 'hold_expired'
  THEN RAISE EXCEPTION 'Ownership, legacy or expiration rule violated'; END IF;

  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
    quoted_price,people_count,quoted_by_user_id)
  VALUES('81000000-0000-4000-8000-000000000188',buyer,'81000000-0000-4000-8000-000000000011','quoted',
    clock_timestamp()+interval '1 day','2099-01-04','16:30',150,4,'81000000-0000-4000-8000-000000000001');
  qid := '81000000-0000-4000-8000-000000000188';
  INSERT INTO public.transfer_quote_fleet_candidates VALUES
    (qid,'81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000015');
  result := public.accept_transfer_quote_with_hold(qid,buyer,
    '81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000015');
  booking := (result->>'booking_id')::uuid;
  held_until := (result->>'hold_expires_at')::timestamptz;
  IF result->>'state' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Could not stage an active hold'; END IF;
  result := public.read_transfer_fleet_checkout_gate(booking,buyer);
  IF result->>'state' IS DISTINCT FROM 'hold_active'
     OR (result->>'hold_expires_at')::timestamptz IS DISTINCT FROM held_until
  THEN RAISE EXCEPTION 'Server-side deadline not returned'; END IF;
  UPDATE public.bookings SET acceptance_expires_at=held_until+interval '1 minute' WHERE id=booking;
  IF public.read_transfer_fleet_checkout_gate(booking,buyer)->>'state' IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Mismatched deadline must not expose an active window'; END IF;
END $$;
ROLLBACK;
