DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  op uuid:='81000000-0000-4000-8000-000000000001';
  d uuid:='81000000-0000-4000-8000-000000000013';
  v uuid:='81000000-0000-4000-8000-000000000015';
  q1 uuid:='81000000-0000-4000-8000-000000000191';
  q2 uuid:='81000000-0000-4000-8000-000000000192';
  q3 uuid:='81000000-0000-4000-8000-000000000193';
  b1 uuid;
  b2 uuid;
  b3 uuid;
  past timestamptz;
  first jsonb;
  retry jsonb;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  IF has_function_privilege('authenticated','public.plan_transfer_fleet_pix_window(uuid,uuid)','EXECUTE')
     OR has_table_privilege('service_role','public.transfer_fleet_pix_windows','INSERT')
  THEN RAISE EXCEPTION 'Excessive Pix window grants'; END IF;

  INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
  SELECT id,tstzrange('2099-01-05 11:00:00+00','2099-01-05 22:00:00+00','[)')
  FROM (VALUES(d),(v)) ids(id);
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,quoted_price,people_count,quoted_by_user_id)
  SELECT id,buyer,'81000000-0000-4000-8000-000000000011','quoted',clock_timestamp()+ttl,
    '2099-01-05',slot,150,4,op
  FROM (VALUES(q1,'09:00'::time,interval '1 day'),(q2,'12:00'::time,interval '20 minutes'),
    (q3,'15:00'::time,interval '1 day')) s(id,slot,ttl);
  INSERT INTO public.transfer_quote_fleet_candidates SELECT id,d,v FROM public.transfer_quotes WHERE id IN (q1,q2,q3);
  b1 := (public.accept_transfer_quote_with_hold(q1,buyer,d,v)->>'booking_id')::uuid;
  b2 := (public.accept_transfer_quote_with_hold(q2,buyer,d,v)->>'booking_id')::uuid;
  b3 := (public.accept_transfer_quote_with_hold(q3,buyer,d,v)->>'booking_id')::uuid;
  IF b1 IS NULL OR b2 IS NULL OR b3 IS NULL THEN RAISE EXCEPTION 'Missing hold fixture'; END IF;
  IF public.plan_transfer_fleet_pix_window(b1,buyer)->>'state' IS DISTINCT FROM 'disabled'
  THEN RAISE EXCEPTION 'Enabled by default'; END IF;
  INSERT INTO public.system_settings VALUES('transfer_fleet_pix_window_test_enabled','true');
  IF public.plan_transfer_fleet_pix_window(b1,op)->>'state' IS DISTINCT FROM 'not_found'
     OR public.plan_transfer_fleet_pix_window(b2,buyer)->>'state' IS DISTINCT FROM 'insufficient_window'
     OR EXISTS (SELECT 1 FROM public.transfer_fleet_pix_windows WHERE booking_id=b2)
  THEN RAISE EXCEPTION 'Wrong owner or short quote accepted'; END IF;

  first := public.plan_transfer_fleet_pix_window(b1,buyer);
  retry := public.plan_transfer_fleet_pix_window(b1,buyer);
  IF first->>'state' IS DISTINCT FROM 'planned' OR retry->>'state' IS DISTINCT FROM 'already_planned'
     OR retry-'state' IS DISTINCT FROM first-'state'
     OR NOT EXISTS (
       SELECT 1 FROM public.transfer_fleet_pix_windows w JOIN public.transfer_fleet_allocations a USING(booking_id)
       JOIN public.bookings b ON b.id=a.booking_id
       WHERE b.id=b1 AND w.pix_expires_at-w.planned_at=interval '31 minutes'
         AND a.hold_expires_at-w.pix_expires_at=interval '5 minutes'
         AND b.acceptance_expires_at=w.pix_expires_at AND a.released_at IS NULL
         AND b.payment_status='pending' AND b.status_commercial='awaiting_payment'
     )
  THEN RAISE EXCEPTION 'Incorrect Pix deadline, hold or retry'; END IF;

  past := clock_timestamp()-interval '32 minutes';
  UPDATE public.transfer_fleet_pix_windows SET planned_at=past,
    pix_expires_at=past+interval '31 minutes', reconcile_until=past+interval '36 minutes'
    WHERE booking_id=b1;
  IF public.plan_transfer_fleet_pix_window(b1,buyer)->>'state' IS DISTINCT FROM 'pix_window_expired'
  THEN RAISE EXCEPTION 'Expired QR deadline was recreated'; END IF;
END $$;
