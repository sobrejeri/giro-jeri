DO $$
DECLARE
  a uuid:='83000000-0000-4000-8000-000000000031';
  b uuid:='83000000-0000-4000-8000-000000000032';
  first_id uuid;
  next_id uuid;
  states text[];
  r1 text:='synthetic-shared-one';
  r2 text:='synthetic-shared-two';
  opened timestamptz:='2099-02-28 12:00:00-03';
  deadline timestamptz:='2099-02-28 12:30:00-03';
  later timestamptz:='2099-02-28 12:36:00-03';
  second_deadline timestamptz:=later+interval '30 minutes';
  second_checked timestamptz:=second_deadline+interval '2 minutes';
BEGIN
  IF public.rehearse_shared_tour_accept(a,r1,opened,deadline) IS DISTINCT FROM 'disabled'
    OR has_function_privilege('service_role','public.rehearse_shared_tour_accept(uuid,text,timestamptz,timestamptz)','EXECUTE')
    OR has_function_privilege('authenticated','public.rehearse_shared_tour_reconcile(uuid,text,timestamptz)','EXECUTE')
  THEN RAISE EXCEPTION 'Lifecycle escaped the fixture-only scope'; END IF;
  PERFORM set_config('turiva_shared_tour.fixture','on',true);
  SELECT booking_id INTO STRICT first_id FROM public.shared_tour_capacity_holds WHERE booking_id IN(a,b);
  next_id:=CASE WHEN first_id=a THEN b ELSE a END;
  states:=ARRAY[public.rehearse_shared_tour_accept(first_id,r1,opened,deadline)];
  states:=array_append(states,public.rehearse_shared_tour_accept(first_id,r1,opened,deadline));
  states:=array_append(states,public.rehearse_shared_tour_accept(next_id,r2,later,second_deadline));
  IF states IS DISTINCT FROM ARRAY['accepted','already_accepted','capacity_exceeded']
    OR NOT EXISTS(SELECT 1 FROM public.bookings WHERE id=first_id AND status_commercial='awaiting_payment' AND payment_status='pending')
  THEN RAISE EXCEPTION 'Checkout did not require a matching calendar hold exactly once: %',states; END IF;

  IF public.rehearse_shared_tour_reconcile(first_id,'synthetic-shared-wrong',later) IS DISTINCT FROM 'manual_review'
    OR public.rehearse_shared_tour_reconcile(first_id,r1,later) IS DISTINCT FROM 'still_pending'
  THEN RAISE EXCEPTION 'Missing or mismatched receipt changed booking'; END IF;
  INSERT INTO public.shared_tour_test_gateway_receipt VALUES(r1,7000,'pending',later,NULL);
  UPDATE public.bookings SET status_commercial='cancelled' WHERE id=first_id;
  IF public.rehearse_shared_tour_reconcile(first_id,r1,later) IS DISTINCT FROM 'still_pending'
    OR public.rehearse_shared_tour_accept(next_id,r2,later,second_deadline) IS DISTINCT FROM 'capacity_exceeded'
  THEN RAISE EXCEPTION 'Cancelled checkout freed a slot despite pending payment'; END IF;

  UPDATE public.shared_tour_test_gateway_receipt SET state='verified_unpaid',checked_at=deadline-interval '1 second' WHERE payment_reference=r1;
  IF public.rehearse_shared_tour_reconcile(first_id,r1,later) IS DISTINCT FROM 'still_pending'
  THEN RAISE EXCEPTION 'Unpaid reading from before the deadline released the slot'; END IF;
  UPDATE public.shared_tour_test_gateway_receipt SET checked_at=later WHERE payment_reference=r1;
  states:=ARRAY[public.rehearse_shared_tour_reconcile(first_id,r1,later)];
  states:=array_append(states,public.rehearse_shared_tour_reconcile(first_id,r1,later));
  states:=array_append(states,public.rehearse_shared_tour_accept(next_id,r2,later,second_deadline));
  IF states IS DISTINCT FROM ARRAY['released_unpaid','released_unpaid','accepted']
  THEN RAISE EXCEPTION 'Confirmed expiry did not safely release the last slot: %',states; END IF;

  INSERT INTO public.shared_tour_test_gateway_receipt VALUES(r2,7001,'verified_paid',second_checked,second_deadline-interval '1 minute');
  IF public.rehearse_shared_tour_reconcile(next_id,r2,second_checked) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Wrong amount was accepted'; END IF;
  UPDATE public.shared_tour_test_gateway_receipt SET amount_cents=7000,paid_at=second_deadline+interval '1 second' WHERE payment_reference=r2;
  IF public.rehearse_shared_tour_reconcile(next_id,r2,second_checked) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Late payment was automatically approved'; END IF;
  UPDATE public.shared_tour_test_gateway_receipt SET paid_at=second_deadline-interval '1 minute' WHERE payment_reference=r2;
  -- The deployed trigger omits the schedule hour and region in its key.
  -- Refuse conversion when it would also increment a different departure.
  INSERT INTO public.services_availability VALUES
    ('83000000-0000-4000-8000-000000000024','tour','82000000-0000-4000-8000-000000000011',
     '83000000-0000-4000-8000-000000000020','83000000-0000-4000-8000-000000000011','2099-03-01','10:00',10,0,false);
  IF public.rehearse_shared_tour_reconcile(next_id,r2,second_checked) IS DISTINCT FROM 'manual_review'
    OR (SELECT sum(used_capacity) FROM public.services_availability WHERE id IN
         ('83000000-0000-4000-8000-000000000021','83000000-0000-4000-8000-000000000024'))<>9
  THEN RAISE EXCEPTION 'Ambiguous trigger key changed occupancy'; END IF;
  DELETE FROM public.services_availability WHERE id='83000000-0000-4000-8000-000000000024';
  states:=ARRAY[public.rehearse_shared_tour_reconcile(next_id,r2,second_checked)];
  states:=array_append(states,public.rehearse_shared_tour_reconcile(next_id,r2,second_checked));
  IF states IS DISTINCT FROM ARRAY['confirmed_paid','confirmed_paid']
    OR NOT EXISTS(SELECT 1 FROM public.bookings WHERE id=next_id AND status_commercial='paid' AND payment_status='approved')
    OR (SELECT count(*) FROM public.shared_tour_capacity_holds WHERE booking_id IN(a,b) AND released_at IS NULL)<>0
    OR (SELECT used_capacity FROM public.services_availability WHERE id='83000000-0000-4000-8000-000000000021')<>10
    OR EXISTS(SELECT 1 FROM public.operational_assignments WHERE booking_id IN(a,b))
  THEN RAISE EXCEPTION 'Verified payment did not preserve one slot without dispatch: %',states; END IF;
END $$;
