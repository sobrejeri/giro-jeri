DO $$
DECLARE
  op uuid:='81000000-0000-4000-8000-000000000001';
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  route uuid:='81000000-0000-4000-8000-000000000011';
  d uuid:='81000000-0000-4000-8000-000000000013';
  v uuid:='81000000-0000-4000-8000-000000000015';
  q1 uuid:='81000000-0000-4000-8000-000000000181';
  q2 uuid:='81000000-0000-4000-8000-000000000182';
  result jsonb;
  booking1 uuid;
  booking2 uuid;
  nb bigint;
  late_state text;
  paid_state text;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  IF has_function_privilege('authenticated','public.accept_transfer_quote_with_hold(uuid,uuid,uuid,uuid)','EXECUTE')

  THEN RAISE EXCEPTION 'Excessive grants'; END IF;
  INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
  SELECT resource_id,tstzrange((date '2099-01-04'+time '08:00') AT TIME ZONE 'America/Fortaleza',
     (date '2099-01-04'+time '19:00') AT TIME ZONE 'America/Fortaleza','[)')
  FROM (VALUES (d),(v)) r(resource_id);
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
    quoted_price,people_count,quoted_by_user_id)
  SELECT id,buyer,route,'quoted',clock_timestamp()+interval '1 day','2099-01-04',slot::time,150,4,op
  FROM (VALUES(q1,'09:00'),(q2,'09:00'),('81000000-0000-4000-8000-000000000183'::uuid,'12:00'),
        ('81000000-0000-4000-8000-000000000184'::uuid,'12:00')) q(id,slot);
  INSERT INTO public.transfer_quote_fleet_candidates
  SELECT id,d,v FROM public.transfer_quotes WHERE service_date='2099-01-04';
  IF public.accept_transfer_quote_with_hold(q1,buyer,d,v)->>'state' IS DISTINCT FROM 'disabled'
  THEN RAISE EXCEPTION 'Enabled by default'; END IF;
  INSERT INTO public.system_settings VALUES('transfer_quote_fleet_hold_enabled','true');
  IF public.accept_transfer_quote_with_hold(q1,op,d,v)->>'state' IS DISTINCT FROM 'not_found'
  THEN RAISE EXCEPTION 'Non-owner accepted'; END IF;

  result := public.accept_transfer_quote_with_hold(q1,buyer,d,v);
  booking1 := (result->>'booking_id')::uuid;
  IF result->>'state' IS DISTINCT FROM 'accepted' OR booking1 IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.bookings b JOIN public.transfer_fleet_allocations a ON a.booking_id=b.id
       WHERE b.id=booking1 AND b.acceptance_expires_at=a.hold_expires_at
       AND a.hold_expires_at<=clock_timestamp()+interval '15 minutes'
       AND a.hold_expires_at>clock_timestamp() AND a.released_at IS NULL
       AND b.payment_status='pending' AND b.status_commercial='awaiting_payment')
    OR public.accept_transfer_quote_with_hold(q1,buyer,d,v)->>'state' IS DISTINCT FROM 'already_accepted'
    OR public.reserve_paid_transfer_fleet(booking1,op,d,v) IS DISTINCT FROM 'payment_not_approved'
  THEN RAISE EXCEPTION 'Incorrect initial hold, payment gate or retry'; END IF;

  SELECT count(*) INTO nb FROM public.bookings;
  IF public.accept_transfer_quote_with_hold(q2,buyer,d,v)->>'state' IS DISTINCT FROM 'schedule_conflict'
    OR (SELECT count(*) FROM public.bookings)<>nb
    OR NOT EXISTS (SELECT 1 FROM public.transfer_quotes WHERE id=q2 AND status='quoted' AND booking_id IS NULL)
    OR NOT EXISTS (SELECT 1 FROM public.transfer_quote_fleet_candidates WHERE quote_id=q2)
  THEN RAISE EXCEPTION 'Overlapping hold did not roll back both writes'; END IF;
  UPDATE public.transfer_fleet_allocations SET hold_expires_at=clock_timestamp()-interval '1 second' WHERE booking_id=booking1;
  result := public.accept_transfer_quote_with_hold(q2,buyer,d,v);
  booking2 := (result->>'booking_id')::uuid;
  IF result->>'state' IS DISTINCT FROM 'accepted' OR booking2 IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=booking1 AND release_reason='hold_expired')
  THEN RAISE EXCEPTION 'Expired hold did not free fleet'; END IF;

  UPDATE public.bookings SET status_commercial='paid',payment_status='approved' WHERE id IN (booking1,booking2);
  BEGIN
    INSERT INTO public.operational_assignments(booking_id,assignment_status) VALUES(booking1,'assigned');
    RAISE EXCEPTION 'Manual assignment bypassed expired hold';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM IS DISTINCT FROM 'transfer_fleet_hold_requires_managed_dispatch' THEN RAISE; END IF;
  END;
  late_state := public.dispatch_paid_transfer_fleet(booking1,op,d,v);
  paid_state := public.dispatch_paid_transfer_fleet(booking2,op,d,v);
  IF late_state IS DISTINCT FROM 'manual_review' OR paid_state IS DISTINCT FROM 'dispatched'
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_allocations
      WHERE booking_id=booking2 AND released_at IS NULL AND hold_expires_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.operational_assignments WHERE booking_id=booking1)
  THEN RAISE EXCEPTION 'Unexpected dispatch states (late: %, valid: %) or hold not promoted',late_state,paid_state; END IF;
END $$;
