DO $$ BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
END $$;

INSERT INTO public.bookings(id,booking_code,operator_id,service_type,booking_mode,service_id,service_date,service_time,people_count,status_commercial,status_operational,payment_status)
SELECT ('81000000-0000-4000-8000-0000000000'||s.n)::uuid,'DISPATCH'||s.n,'81000000-0000-4000-8000-000000000001','transfer','private',
       ('81000000-0000-4000-8000-0000000001'||s.n)::uuid,'2099-01-02',s.t::time,4,
       CASE WHEN s.n=32 THEN 'awaiting_payment' ELSE 'paid' END,'awaiting_dispatch',
       CASE WHEN s.n=32 THEN 'pending' ELSE 'approved' END
FROM (VALUES (31,'17:00'),(32,'17:00'),(33,'17:00'),(34,'17:00'),(35,'13:00')) s(n,t);
INSERT INTO public.transfer_quotes(id,booking_id,user_id,region_id,route_id,status)
SELECT service_id,id,'81000000-0000-4000-8000-000000000003','81000000-0000-4000-8000-000000000099','81000000-0000-4000-8000-000000000011', 'accepted'
FROM public.bookings WHERE booking_code LIKE 'DISPATCH%';

ALTER TABLE public.operational_assignments ADD CONSTRAINT fixture_forced_assignment_failure
  CHECK (booking_id <> '81000000-0000-4000-8000-000000000034'::uuid);

DO $$
DECLARE
  op uuid:='81000000-0000-4000-8000-000000000001';
  outsider uuid:='81000000-0000-4000-8000-000000000002';
  d1 uuid:='81000000-0000-4000-8000-000000000013';
  d2 uuid:='81000000-0000-4000-8000-000000000014';
  v1 uuid:='81000000-0000-4000-8000-000000000015';
  v2 uuid:='81000000-0000-4000-8000-000000000016';
  ok uuid:='81000000-0000-4000-8000-000000000031';
  unpaid uuid:='81000000-0000-4000-8000-000000000032';
  overlap uuid:='81000000-0000-4000-8000-000000000033';
  failure uuid:='81000000-0000-4000-8000-000000000034';
  assigned uuid;
BEGIN
  IF public.dispatch_paid_transfer_fleet(ok,op,d1,v1) IS DISTINCT FROM 'disabled'
    OR has_function_privilege('authenticated','public.dispatch_paid_transfer_fleet(uuid,uuid,uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'unsafe default or grant'; END IF;
  INSERT INTO public.system_settings VALUES('transfer_fleet_dispatch_enabled','true');
  IF public.dispatch_paid_transfer_fleet(ok,outsider,d1,v1) IS DISTINCT FROM 'not_eligible'
    OR public.dispatch_paid_transfer_fleet(unpaid,op,d1,v1) IS DISTINCT FROM 'payment_not_approved'
  THEN RAISE EXCEPTION 'ineligible dispatch'; END IF;

  IF public.dispatch_paid_transfer_fleet(ok,op,d1,v1) IS DISTINCT FROM 'dispatched'
    OR public.dispatch_paid_transfer_fleet(ok,op,d1,v1) IS DISTINCT FROM 'already_dispatched'
    OR public.dispatch_paid_transfer_fleet(ok,op,d2,v2) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'normal dispatch or controlled retry failed'; END IF;
  SELECT assignment_id INTO assigned FROM public.transfer_fleet_allocations WHERE booking_id=ok;
  IF assigned IS NULL OR (SELECT count(*) FROM public.operational_assignments WHERE booking_id=ok)<>1
    OR NOT EXISTS (SELECT 1 FROM public.operational_assignments WHERE id=assigned
      AND assigned_driver_user_id='81000000-0000-4000-8000-000000000003' AND real_vehicle_text='ZZZ0A00')
    OR (SELECT status_operational FROM public.bookings WHERE id=ok)<>'assigned'
  THEN RAISE EXCEPTION 'missing or mismatched dispatch evidence'; END IF;

  IF public.dispatch_paid_transfer_fleet(overlap,op,d1,v2) IS DISTINCT FROM 'schedule_conflict'
  THEN RAISE EXCEPTION 'occupied driver allowed'; END IF;
  BEGIN
    PERFORM public.dispatch_paid_transfer_fleet(failure,op,d2,v2);
    RAISE EXCEPTION 'fixture write failure not exercised';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id IN(unpaid,overlap,failure))
    OR EXISTS (SELECT 1 FROM public.operational_assignments WHERE booking_id IN(unpaid,overlap,failure))
  THEN RAISE EXCEPTION 'partial write after failure'; END IF;
  UPDATE public.operational_assignments SET assignment_status='confirmed' WHERE id=assigned;
  IF NOT FOUND THEN RAISE EXCEPTION 'operational progression unexpectedly blocked'; END IF;
  UPDATE public.bookings SET status_commercial='cancelled' WHERE id=ok;
  IF EXISTS (SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=ok AND released_at IS NOT NULL)
  THEN RAISE EXCEPTION 'dispatched slot freed after cancellation'; END IF;
END $$;
ALTER TABLE public.operational_assignments DROP CONSTRAINT fixture_forced_assignment_failure;
